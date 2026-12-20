import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { performance } from 'node:perf_hooks'
import { spawnProcess } from '@tavro/process-host'

const root = process.cwd()
const runtimePath = process.argv[2] ?? join(root, 'native/tavro-rust/target/release/tavro-rust')
const outputDir =
  process.argv[3] ?? join(root, 'docs/reports/assets/2026-12-09-rust-domain5-workspace-files')
const rounds = Number(process.argv[4] ?? 8)

const { QuickOpenPathRanker } =
  await import('../../../../src/shared/quick-open/quick-open-path-search.ts')
const {
  buildRgArgsForQuickOpen,
  normalizeQuickOpenRgLine,
  shouldExcludeQuickOpenRelPath,
  shouldIncludeQuickOpenPath
} = await import('../../../../src/shared/quick-open/quick-open-filter.ts')
const { getQuickOpenRgOutputMode } =
  await import('../../../../src/shared/quick-open/quick-open-ripgrep-output-mode.ts')
const { RipgrepFilenameDecoder } =
  await import('../../../../src/shared/ripgrep/ripgrep-filename-decoder.ts')
const { QuickOpenSubprocessPathAccumulator } =
  await import('../../../../src/shared/quick-open/quick-open-subprocess-path-accumulator.ts')
const { bundledRipgrepCommand } =
  await import('../../../../src/main/ripgrep/bundled-ripgrep-path.ts')
const { runRustWorkspacePathSearch } =
  await import('../../../../src/main/ipc/filesystem/search/rust-workspace-path-search.ts')

function median(values) {
  const sorted = [...values].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid]
}

function p95(values) {
  const sorted = [...values].sort((a, b) => a - b)
  const idx = Math.min(sorted.length - 1, Math.ceil(sorted.length * 0.95) - 1)
  return sorted[idx]
}

function sha256(value) {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex')
}

async function runLegacyRgSearch(worktreeRoot, query, limit, rgArgs, excludePathPrefixes) {
  const rgProgram = bundledRipgrepCommand({ wsl: false })
  const ranker = new QuickOpenPathRanker(query, limit)
  await new Promise((resolvePromise, rejectPromise) => {
    const decoder = new RipgrepFilenameDecoder(rejectPromise, false)
    const acc = new QuickOpenSubprocessPathAccumulator(0)
    const child = spawnProcess({
      program: rgProgram,
      args: rgArgs,
      cwd: worktreeRoot,
      stdio: ['ignore', 'pipe', 'pipe']
    })
    const processLine = (rawLine) => {
      const relPath = normalizeQuickOpenRgLine(
        rawLine,
        getQuickOpenRgOutputMode(rawLine, rawLine, worktreeRoot)
      )
      if (
        relPath !== null &&
        shouldIncludeQuickOpenPath(relPath) &&
        !shouldExcludeQuickOpenRelPath(relPath, excludePathPrefixes)
      ) {
        ranker.consider(relPath)
      }
    }
    child.stdout.on('data', (chunk) => {
      const decoded = decoder.decode(chunk)
      if (decoded !== null) {
        acc.push(decoded, (path) => {
          processLine(path)
          return true
        })
      }
    })
    child.stderr.resume()
    child.once('error', rejectPromise)
    child.once('close', (code) => {
      decoder.finish()
      const trailing = acc.finish()
      if (trailing) {
        processLine(trailing)
      }
      if (code === 0 || code === 1) {
        resolvePromise()
      } else {
        rejectPromise(new Error(`legacy rg exit ${code}`))
      }
    })
  })
  const result = ranker.result()
  return { ...result, truncated: result.totalCount > limit }
}

async function runLegacyStdinCorpus(paths, query, limit, excludePathPrefixes) {
  const ranker = new QuickOpenPathRanker(query, limit)
  for (const rawLine of paths) {
    const relPath = normalizeQuickOpenRgLine(
      rawLine,
      getQuickOpenRgOutputMode(rawLine, rawLine, '/corpus')
    )
    if (
      relPath !== null &&
      shouldIncludeQuickOpenPath(relPath) &&
      !shouldExcludeQuickOpenRelPath(relPath, excludePathPrefixes)
    ) {
      ranker.consider(relPath)
    }
  }
  const result = ranker.result()
  return { ...result, truncated: result.totalCount > limit }
}

async function runRustStdinCorpus(rawBuffer, query, limit, excludePathPrefixes) {
  const child = spawnProcess({
    program: runtimePath,
    args: ['workspace-search-paths'],
    stdio: ['pipe', 'pipe', 'pipe']
  })
  const chunks = []
  child.stdout.on('data', (chunk) => chunks.push(chunk))
  const done = new Promise((resolvePromise, rejectPromise) => {
    child.once('error', rejectPromise)
    child.once('close', (code) =>
      code === 0 ? resolvePromise() : rejectPromise(new Error(`rust exit ${code}`))
    )
  })
  child.stdin.write(
    `${JSON.stringify({
      rootPath: '/corpus',
      query,
      limit,
      excludePathPrefixes,
      source: { kind: 'stdin' }
    })}\n`
  )
  child.stdin.write(rawBuffer)
  child.stdin.end()
  await done
  const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'))
  if (parsed.status !== 'ok') {
    throw new Error(`rust error: ${JSON.stringify(parsed)}`)
  }
  return { paths: parsed.paths, totalCount: parsed.totalCount, truncated: parsed.truncated }
}

async function buildSyntheticCorpus(count) {
  const paths = []
  const modules = [
    'filesystem',
    'workspaces',
    'source-control',
    'quick-open',
    'terminal-host',
    'usage-ledger',
    'knowledge-store',
    'remote-relay'
  ]
  const suffixes = [
    'Handler.ts',
    'Service.ts',
    'Controller.ts',
    'Snapshot.ts',
    'index.ts',
    'test.ts',
    'config.json',
    'README.md'
  ]
  for (let i = 0; i < count; i++) {
    const mod = modules[i % modules.length]
    const sub = `pkg-${Math.floor(i / 500)}`
    const suf = suffixes[(i * 7) % suffixes.length]
    const prefix = i % 19 === 0 ? 'node_modules/vendor' : i % 23 === 0 ? 'packages/app' : 'src'
    paths.push(`./${prefix}/${mod}/${sub}/FeatureItem${i}${suf}`)
  }
  return paths
}

async function main() {
  const scenarios = []

  // Scenario 1: Real repository filesystem scan via bundled rg (repo root itself).
  const repoRoot = resolve(root)
  const excludePathPrefixes = ['docs/reports/assets']
  const { primary: repoRgArgs } = buildRgArgsForQuickOpen({
    searchRoot: '.',
    excludePathPrefixes,
    forceSlashSeparator: false
  })
  const repoQueries = [
    { name: 'repo-real-rg-camel', query: 'quick-open-filter', limit: 50 },
    { name: 'repo-real-rg-multi-term', query: 'workspace path search', limit: 50 }
  ]

  for (const spec of repoQueries) {
    const legacySamples = []
    const rustSamples = []
    let expectedHash = null
    for (let r = 0; r < rounds; r++) {
      const order = r % 2 === 0 ? ['legacy', 'rust'] : ['rust', 'legacy']
      for (const variant of order) {
        const rssBefore = process.memoryUsage().rss
        const t0 = performance.now()
        const out =
          variant === 'legacy'
            ? await runLegacyRgSearch(
                repoRoot,
                spec.query,
                spec.limit,
                repoRgArgs,
                excludePathPrefixes
              )
            : await runRustWorkspacePathSearch({
                rgArgs: repoRgArgs,
                authorizedRootPath: repoRoot,
                query: spec.query,
                limit: spec.limit,
                excludePathPrefixes,
                executable: runtimePath
              })
        const elapsedMs = performance.now() - t0
        const rssAfter = process.memoryUsage().rss
        const hash = sha256(out)
        if (expectedHash === null) {
          expectedHash = hash
        } else if (hash !== expectedHash) {
          throw new Error(`Hash mismatch in ${spec.name} (${variant} round ${r})`)
        }
        const sample = {
          round: r + 1,
          ms: Number(elapsedMs.toFixed(3)),
          nodeRssBytes: rssAfter,
          nodeRssDeltaBytes: rssAfter - rssBefore,
          totalCount: out.totalCount,
          returned: out.paths.length,
          hash
        }
        if (variant === 'legacy') {
          legacySamples.push(sample)
        } else {
          rustSamples.push(sample)
        }
      }
    }
    const legacyMedian = median(legacySamples.map((s) => s.ms))
    const rustMedian = median(rustSamples.map((s) => s.ms))
    scenarios.push({
      name: spec.name,
      mode: 'real-rg-repo-scan',
      query: spec.query,
      limit: spec.limit,
      rounds,
      hashConsistent: true,
      outputHash: expectedHash,
      legacyMedianMs: Number(legacyMedian.toFixed(3)),
      legacyP95Ms: Number(p95(legacySamples.map((s) => s.ms)).toFixed(3)),
      rustMedianMs: Number(rustMedian.toFixed(3)),
      rustP95Ms: Number(p95(rustSamples.map((s) => s.ms)).toFixed(3)),
      deltaPct: Number((((rustMedian - legacyMedian) / legacyMedian) * 100).toFixed(2)),
      legacySamples,
      rustSamples
    })
  }

  // Scenario 2: Synthetic 50,000-path ranking corpus (in-memory JS vs Rust stdin stream).
  const corpusPaths = await buildSyntheticCorpus(50_000)
  const corpusBuffer = Buffer.from(`${corpusPaths.join('\0')}\0`)
  const corpusExcludes = ['packages/app']
  const corpusLegacy = []
  const corpusRust = []
  let corpusHash = null
  for (let r = 0; r < rounds; r++) {
    const order = r % 2 === 0 ? ['legacy', 'rust'] : ['rust', 'legacy']
    for (const variant of order) {
      const t0 = performance.now()
      const out =
        variant === 'legacy'
          ? await runLegacyStdinCorpus(corpusPaths, 'feature-item handler', 50, corpusExcludes)
          : await runRustStdinCorpus(corpusBuffer, 'feature-item handler', 50, corpusExcludes)
      const elapsedMs = performance.now() - t0
      const hash = sha256(out)
      if (corpusHash === null) {
        corpusHash = hash
      } else if (hash !== corpusHash) {
        throw new Error(`Hash mismatch in synthetic-50k (${variant} round ${r})`)
      }
      const sample = {
        round: r + 1,
        ms: Number(elapsedMs.toFixed(3)),
        nodeRssBytes: process.memoryUsage().rss,
        totalCount: out.totalCount,
        returned: out.paths.length,
        hash
      }
      if (variant === 'legacy') {
        corpusLegacy.push(sample)
      } else {
        corpusRust.push(sample)
      }
    }
  }
  const cLegacyMed = median(corpusLegacy.map((s) => s.ms))
  const cRustMed = median(corpusRust.map((s) => s.ms))
  scenarios.push({
    name: 'synthetic-50k-ranker-stream',
    mode: 'stdin-50k-paths',
    query: 'feature-item handler',
    limit: 50,
    rounds,
    hashConsistent: true,
    outputHash: corpusHash,
    legacyMedianMs: Number(cLegacyMed.toFixed(3)),
    legacyP95Ms: Number(p95(corpusLegacy.map((s) => s.ms)).toFixed(3)),
    rustMedianMs: Number(cRustMed.toFixed(3)),
    rustP95Ms: Number(p95(corpusRust.map((s) => s.ms)).toFixed(3)),
    deltaPct: Number((((cRustMed - cLegacyMed) / cLegacyMed) * 100).toFixed(2)),
    legacySamples: corpusLegacy,
    rustSamples: corpusRust
  })

  // Scenario 3: Temp filesystem with 2,000 files (exact cold-like real rg end-to-end parity).
  const tempRoot = await mkdtemp(join(tmpdir(), 'tavro-ws-bench-'))
  try {
    for (let d = 0; d < 20; d++) {
      const dir = join(tempRoot, `pkg-${d}`)
      await mkdir(dir, { recursive: true })
      await Promise.all(
        Array.from({ length: 100 }, (_, f) => writeFile(join(dir, `WorkspaceFile${d}_${f}.ts`), ''))
      )
    }
    const { primary: tempRgArgs } = buildRgArgsForQuickOpen({
      searchRoot: '.',
      excludePathPrefixes: [],
      forceSlashSeparator: false
    })
    const tLegacy = []
    const tRust = []
    let tHash = null
    for (let r = 0; r < rounds; r++) {
      const order = r % 2 === 0 ? ['legacy', 'rust'] : ['rust', 'legacy']
      for (const variant of order) {
        const t0 = performance.now()
        const out =
          variant === 'legacy'
            ? await runLegacyRgSearch(tempRoot, 'workspace-file 12', 50, tempRgArgs, [])
            : await runRustWorkspacePathSearch({
                rgArgs: tempRgArgs,
                authorizedRootPath: tempRoot,
                query: 'workspace-file 12',
                limit: 50,
                excludePathPrefixes: [],
                executable: runtimePath
              })
        const elapsedMs = performance.now() - t0
        const hash = sha256(out)
        if (tHash === null) {
          tHash = hash
        } else if (hash !== tHash) {
          throw new Error(`Hash mismatch in temp-2k-rg (${variant} round ${r})`)
        }
        const sample = {
          round: r + 1,
          ms: Number(elapsedMs.toFixed(3)),
          nodeRssBytes: process.memoryUsage().rss,
          totalCount: out.totalCount,
          returned: out.paths.length,
          hash
        }
        if (variant === 'legacy') {
          tLegacy.push(sample)
        } else {
          tRust.push(sample)
        }
      }
    }
    const tLegacyMed = median(tLegacy.map((s) => s.ms))
    const tRustMed = median(tRust.map((s) => s.ms))
    scenarios.push({
      name: 'temp-2k-files-real-rg',
      mode: 'real-rg-temp-2k',
      query: 'workspace-file 12',
      limit: 50,
      rounds,
      hashConsistent: true,
      outputHash: tHash,
      legacyMedianMs: Number(tLegacyMed.toFixed(3)),
      legacyP95Ms: Number(p95(tLegacy.map((s) => s.ms)).toFixed(3)),
      rustMedianMs: Number(tRustMed.toFixed(3)),
      rustP95Ms: Number(p95(tRust.map((s) => s.ms)).toFixed(3)),
      deltaPct: Number((((tRustMed - tLegacyMed) / tLegacyMed) * 100).toFixed(2)),
      legacySamples: tLegacy,
      rustSamples: tRust
    })
  } finally {
    await rm(tempRoot, { recursive: true, force: true })
  }

  await mkdir(outputDir, { recursive: true })
  const report = {
    date: '2026-12-09',
    platform: `${process.platform}-${process.arch}`,
    nodeVersion: process.version,
    runtimePath,
    rounds,
    rssLimitation:
      'Measurements record Node parent process RSS only; Rust child process peak RSS and full desktop application RSS are not measured here.',
    scenarios
  }
  const outPath = join(outputDir, 'benchmark.json')
  await writeFile(outPath, `${JSON.stringify(report, null, 2)}\n`)
  for (const s of scenarios) {
    console.log(
      `${s.name}: legacy=${s.legacyMedianMs}ms (p95 ${s.legacyP95Ms}ms) -> rust=${s.rustMedianMs}ms (p95 ${s.rustP95Ms}ms) [${s.deltaPct > 0 ? '+' : ''}${s.deltaPct}%] hash=${s.outputHash.slice(0, 12)}`
    )
  }
}

await main()
