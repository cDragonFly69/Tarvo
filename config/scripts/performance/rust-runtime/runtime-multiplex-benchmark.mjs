import assert from 'node:assert/strict'
import { spawn, execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { cpus, loadavg, tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { build } from 'esbuild'
import { runProcessSync } from '@tavro/process-host'
import { summarizeBenchmarkSamples } from '../measurement/benchmark-sample-summary.mjs'

const root = resolve(process.cwd())
const args = process.argv.slice(2)
const BEFORE_REF = 'f68282fa859207d8a42295577dabb9b5b5026319'

function option(name, fallback) {
  const index = args.indexOf(name)
  return index === -1 ? fallback : args[index + 1]
}

function integer(name, fallback) {
  const value = Number(option(name, fallback))
  assert.ok(Number.isSafeInteger(value) && value > 0, `Invalid ${name}`)
  return value
}

function digest(bytes) {
  return createHash('sha256').update(bytes).digest('hex')
}

function waitForGone(pids, timeoutMs = 2_000) {
  const deadline = Date.now() + timeoutMs
  return new Promise((resolve) => {
    const check = () => {
      const alive = pids.filter((pid) => {
        try {
          process.kill(pid, 0)
          return true
        } catch {
          return false
        }
      })
      if (alive.length === 0 || Date.now() >= deadline) {
        resolve(alive)
        return
      }
      setTimeout(check, 25)
    }
    check()
  })
}

function createLineReader(child) {
  let buffer = ''
  const lines = []
  const waiters = []
  child.stdout.setEncoding('utf8')
  child.stdout.on('data', (chunk) => {
    buffer += chunk
    let newline = buffer.indexOf('\n')
    while (newline !== -1) {
      const line = buffer.slice(0, newline).trim()
      buffer = buffer.slice(newline + 1)
      if (line.length > 0) {
        lines.push(JSON.parse(line))
      }
      newline = buffer.indexOf('\n')
    }
    for (const waiter of waiters.filter((entry) => lines.length >= entry.count)) {
      clearTimeout(waiter.timer)
      waiters.splice(waiters.indexOf(waiter), 1)
      waiter.resolve()
    }
  })
  return {
    lines,
    waitFor(count) {
      if (lines.length >= count) {
        return Promise.resolve()
      }
      return new Promise((resolvePromise, reject) => {
        const waiter = {
          count,
          resolve: resolvePromise,
          timer: setTimeout(() => {
            waiters.splice(waiters.indexOf(waiter), 1)
            reject(new Error('timed out waiting for multiplex response'))
          }, 5_000)
        }
        waiters.push(waiter)
      })
    }
  }
}

async function measureShortSpawn(binary, subcommand, payload, iterations) {
  const timings = []
  for (let index = 0; index < iterations + 3; index++) {
    const child = spawn(binary, [subcommand], { stdio: ['pipe', 'pipe', 'pipe'] })
    const reader = createLineReader(child)
    const started = performance.now()
    child.stdin.write(`${JSON.stringify(payload)}\n`)
    await reader.waitFor(1)
    const exited = new Promise((resolveExit) => child.once('exit', resolveExit))
    child.stdin.end()
    const code = await exited
    assert.equal(code, 0, `${subcommand} spawn failed with code ${code}`)
    if (index >= 3) {
      timings.push(performance.now() - started)
    }
  }
  return timings
}

async function measureResidentMultiplex(binary, service, payload, iterations) {
  const child = spawn(binary, ['serve-multiplex'], { stdio: ['pipe', 'pipe', 'pipe'] })
  const reader = createLineReader(child)
  try {
    const request = (id) => `${JSON.stringify({ id, service, op: 'call', params: payload })}\n`
    for (let index = 0; index < 3; index++) {
      child.stdin.write(request(index))
      await reader.waitFor(index + 1)
    }
    const timings = []
    for (let index = 0; index < iterations; index++) {
      const id = index + 4
      const started = performance.now()
      child.stdin.write(request(id))
      await reader.waitFor(id)
      timings.push(performance.now() - started)
    }
    const children = listServeMultiplexChildren(process.pid)
    const rssMb = children.reduce((sum, entry) => sum + entry.rssMb, 0)
    const pid = child.pid
    child.stdin.end()
    await new Promise((resolveExit) => child.once('exit', resolveExit))
    return { timings, pid, rssMb, childCount: children.length }
  } finally {
    if (child.exitCode === null) {
      child.kill('SIGKILL')
    }
  }
}

function listServeMultiplexChildren(parentPid) {
  const out = execFileSync('/bin/ps', ['-ax', '-o', 'pid=,ppid=,rss=,command='], {
    encoding: 'utf8'
  })
  return out
    .split('\n')
    .map((line) => line.trim().match(/^(\d+)\s+(\d+)\s+(\d+)\s+(.+)$/))
    .filter((match) => match !== null)
    .filter((match) => Number(match[2]) === parentPid && match[4].includes('serve-multiplex'))
    .map((match) => ({ pid: Number(match[1]), rssMb: Number(match[3]) / 1024 }))
}

function writeHarnessEntry(workDir, srcRoot, iterations) {
  const entry = join(workDir, `client-harness-${digest(Buffer.from(srcRoot)).slice(0, 8)}.ts`)
  const imports = [
    ['createRustFileAuthClient', 'src/main/ipc/filesystem/access/rust-file-auth-client.ts'],
    ['createRustFileIoClient', 'src/main/ipc/filesystem/reads/rust-file-io-client.ts'],
    [
      'createRustWorkspaceCatalogClient',
      'src/main/workspaces/catalog/rust-workspace-catalog-client.ts'
    ],
    ['createRustToolsPolicyClient', 'src/main/plugins/artifacts/rust-tools-policy-client.ts'],
    ['createRustBotProjectionClient', 'src/main/bots/rust-bot-projection-client.ts']
  ]
  const source = `import { execFileSync } from 'node:child_process'
${imports
  .map(([name, path]) => `import { ${name} } from ${JSON.stringify(join(srcRoot, path))}`)
  .join('\n')}

function children() {
  const out = execFileSync('/bin/ps', ['-ax', '-o', 'pid=,ppid=,rss=,command='], { encoding: 'utf8' })
  return out
    .split('\\n')
    .map((line) => line.trim().match(/^(\\d+)\\s+(\\d+)\\s+(\\d+)\\s+(.+)$/))
    .filter((match) => match !== null)
    .filter((match) => Number(match[2]) === process.pid && match[4].includes('tavro-rust'))
    .map((match) => ({ pid: Number(match[1]), rssKb: Number(match[3]), command: match[4] }))
}

async function main() {
const auth = createRustFileAuthClient()
const io = createRustFileIoClient()
const catalog = createRustWorkspaceCatalogClient()
const tools = createRustToolsPolicyClient()
const bot = createRustBotProjectionClient()
await auth.isDescendantOrEqual('/tmp/a/b', '/tmp/a')
await io.stat('/tmp')
await catalog.probeWorktreePaths(['/tmp'], 1000)
await tools.matchRelayToolPath('missing')
await bot.normalizeBotWorkRows([])
for (let index = 0; index < 5; index++) await auth.isDescendantOrEqual('/tmp/a/b', '/tmp/a')
const timings = []
for (let index = 0; index < ${iterations}; index++) {
  const started = performance.now()
  await auth.isDescendantOrEqual('/tmp/a/b', '/tmp/a')
  timings.push(performance.now() - started)
}
const processes = children()
process.stdout.write(JSON.stringify({ timings, processes }))
process.exit(0)
}
main().catch((error) => { console.error(error); process.exit(1) })
`
  writeFileSync(entry, source, 'utf8')
  return entry
}

async function runClientHarness(srcRoot, workDir, binary, nodeModulesRoot, iterations) {
  const entry = writeHarnessEntry(workDir, srcRoot, iterations)
  const outfile = `${entry}.cjs`
  await build({
    entryPoints: [entry],
    outfile,
    bundle: true,
    platform: 'node',
    format: 'cjs',
    nodePaths: [nodeModulesRoot],
    external: ['electron', 'better-sqlite3', 'bun:sqlite'],
    logLevel: 'silent'
  })
  const result = runProcessSync({
    program: process.execPath,
    args: [outfile],
    env: { ...process.env, TAVRO_RUST_RUNTIME_PATH: binary },
    maxOutputBytes: 8 * 1024 * 1024
  })
  assert.equal(result.code, 0, `client harness failed: ${result.stderr}`)
  const parsed = JSON.parse(result.stdout)
  const children = parsed.processes
  const pids = children.map((child) => child.pid)
  const remaining = await waitForGone(pids, 2_000)
  for (const pid of remaining) {
    try {
      process.kill(pid, 'SIGKILL')
    } catch {
      /* already gone */
    }
  }
  return {
    timings: parsed.timings,
    childCount: children.length,
    children: children.map((child) => ({
      command: child.command.replace(/^.*\//, ''),
      rssMb: Number((child.rssKb / 1024).toFixed(2))
    })),
    sumRssMb: Number((children.reduce((sum, child) => sum + child.rssKb, 0) / 1024).toFixed(2)),
    remainingAfterExit: remaining.length
  }
}

async function main() {
  const iterations = integer('--iterations', '200')
  const beforeRef = option('--before-ref', BEFORE_REF)
  const outputPath = resolve(option('--output', '/tmp/tavro-runtime-multiplex-benchmark.json'))
  const binary = resolve(
    option('--runtime', join(root, 'native/tavro-rust/.build/darwin-arm64/tavro-rust'))
  )
  const workDir = realpathSync(mkdtempSync(join(tmpdir(), 'tavro-mux-bench-')))
  const loadStart = loadavg()
  try {
    const beforeSrc = join(workDir, 'before-src')
    mkdirSync(beforeSrc, { recursive: true })
    const archive = runProcessSync({
      program: '/bin/sh',
      args: [
        '-c',
        `git archive ${beforeRef} src/main src/shared | tar -x -C ${JSON.stringify(beforeSrc)}`
      ],
      cwd: root,
      maxOutputBytes: 8 * 1024 * 1024
    })
    assert.equal(archive.code, 0, `git archive failed: ${archive.stderr}`)
    const nodeModulesRoot = join(root, 'node_modules')
    const authPayload = {
      op: 'is_descendant_or_equal',
      targetPath: '/tmp/a/b',
      basePath: '/tmp/a'
    }
    const statPayload = { op: 'stat', filePath: '/tmp' }
    const shortAuth = await measureShortSpawn(
      binary,
      'workspace-file-auth',
      authPayload,
      iterations
    )
    const shortStat = await measureShortSpawn(binary, 'workspace-file-io', statPayload, iterations)
    const residentAuth = await measureResidentMultiplex(
      binary,
      'workspace-file-auth',
      authPayload,
      iterations
    )
    const residentStat = await measureResidentMultiplex(
      binary,
      'workspace-file-io',
      statPayload,
      iterations
    )
    const beforeClients = await runClientHarness(
      beforeSrc,
      workDir,
      binary,
      nodeModulesRoot,
      iterations
    )
    const afterClients = await runClientHarness(root, workDir, binary, nodeModulesRoot, iterations)
    const summarize = (timings) => summarizeBenchmarkSamples(timings)
    const timingTotals = (timings) => {
      const totalMs = timings.reduce((sum, value) => sum + value, 0)
      return {
        totalMs: Number(totalMs.toFixed(2)),
        avgMs: Number((totalMs / timings.length).toFixed(4))
      }
    }
    const report = {
      generatedAt: new Date().toISOString(),
      platform: `${process.platform}-${process.arch}`,
      nodeVersion: process.version,
      cpuModel: cpus()[0]?.model ?? 'unknown',
      cpuCores: cpus().length,
      loadavgStart: loadStart,
      loadavgEnd: loadavg(),
      iterations,
      beforeRef,
      runtimePath: binary,
      runtimeSha256: digest(readFileSync(binary)),
      highFrequencyCalls: {
        workspaceFileAuth: {
          shortSpawnMs: summarize(shortAuth),
          residentMultiplexMs: summarize(residentAuth.timings),
          shortSpawnTotals: timingTotals(shortAuth),
          residentMultiplexTotals: timingTotals(residentAuth.timings),
          residentRssMb: Number(residentAuth.rssMb.toFixed(2))
        },
        workspaceFileIoStat: {
          shortSpawnMs: summarize(shortStat),
          residentMultiplexMs: summarize(residentStat.timings),
          shortSpawnTotals: timingTotals(shortStat),
          residentMultiplexTotals: timingTotals(residentStat.timings),
          residentRssMb: Number(residentStat.rssMb.toFixed(2))
        }
      },
      residentClients: {
        before: {
          childCount: beforeClients.childCount,
          sumRssMb: beforeClients.sumRssMb,
          children: beforeClients.children,
          latencyMs: summarize(beforeClients.timings)
        },
        after: {
          childCount: afterClients.childCount,
          sumRssMb: afterClients.sumRssMb,
          children: afterClients.children,
          latencyMs: summarize(afterClients.timings)
        }
      }
    }
    mkdirSync(dirname(outputPath), { recursive: true })
    writeFileSync(outputPath, `${JSON.stringify(report, null, 2)}\n`, 'utf8')
    process.stdout.write(`Saved runtime multiplex benchmark report to ${outputPath}\n`)
  } finally {
    rmSync(workDir, { recursive: true, force: true })
  }
}

main().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
