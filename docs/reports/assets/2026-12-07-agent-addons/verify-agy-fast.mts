import assert from 'node:assert/strict'
import { access, lstat, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { delimiter, dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { CallToolResultSchema } from '@modelcontextprotocol/sdk/types.js'

// From the repository root, with Node 24 and npx on PATH:
// timeout 90 node node_modules/tsx/dist/cli.mjs docs/reports/assets/2026-12-07-agent-addons/verify-agy-fast.mts
const VERSION = '0.3.4'
const EXPECTED_TOOLS = ['batch_search', 'read_slices', 'apply_edits', 'quick_outline', 'run_checks']
const DEADLINE_MS = 75_000
const REQUEST_TIMEOUT_MS = 15_000
const RESULT_PATH = fileURLToPath(new URL('./verify-agy-fast.json', import.meta.url))
const BEFORE =
  "export const marker = 'TAVRO_AGY_FAST_BEFORE'\nexport function greet(name) {\n  return `Hello, ${name}`\n}\n"
const AFTER = BEFORE.replace('TAVRO_AGY_FAST_BEFORE', 'TAVRO_AGY_FAST_AFTER').replace(
  'Hello,',
  'Welcome,'
)
const GUARD_BEFORE = 'TAVRO_ATOMIC_GUARD_BEFORE\n'
const GUARD_AFTER = 'TAVRO_ATOMIC_GUARD_AFTER\n'
const controller = new AbortController()
const failures: string[] = []
const calls: Record<string, unknown>[] = []
const assertions: string[] = []
const report: Record<string, unknown> = {
  startedAt: new Date().toISOString(),
  package: `agy-fast@${VERSION}`,
  command: ['npx', '-y', `agy-fast@${VERSION}`, 'mcp'],
  node: process.version,
  platform: process.platform,
  arch: process.arch,
  transport: '@modelcontextprotocol/sdk Client + StdioClientTransport',
  reproduction:
    'timeout 90 node node_modules/tsx/dist/cli.mjs docs/reports/assets/2026-12-07-agent-addons/verify-agy-fast.mts',
  scope:
    'Standalone stdio MCP compatibility smoke; no Tavro App, UI or live agent session started.',
  assertions,
  calls,
  failures
}

function abortOnSignal(signal: NodeJS.Signals): void {
  controller.abort(new Error(`Interrupted by ${signal}`))
}

async function isMissing(path: string): Promise<boolean> {
  try {
    await access(path)
    return false
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') {
      return true
    }
    throw error
  }
}

async function assertNonGitWorkspace(workspace: string): Promise<void> {
  for (let path = workspace; ; path = dirname(path)) {
    try {
      await lstat(join(path, '.git'))
      throw new Error(`Temporary workspace is inside a Git checkout: ${path}`)
    } catch (error) {
      if (!(error instanceof Error && 'code' in error && error.code === 'ENOENT')) {
        throw error
      }
    }
    if (dirname(path) === path) {
      return
    }
  }
}

let root: string | undefined
let transport: StdioClientTransport | undefined
let transportClosed = false
let stderr = ''
const client = new Client({ name: 'tavro-agy-fast-smoke', version: '1.0.0' })
client.onclose = () => {
  transportClosed = true
}
process.once('SIGINT', abortOnSignal)
process.once('SIGTERM', abortOnSignal)
const deadline = setTimeout(
  () => controller.abort(new Error('Smoke exceeded 75 seconds')),
  DEADLINE_MS
)

async function call(
  name: string,
  args: Record<string, unknown>,
  expectedError = false
): Promise<string> {
  const result = CallToolResultSchema.parse(
    await client.callTool({ name, arguments: args }, CallToolResultSchema, {
      timeout: REQUEST_TIMEOUT_MS,
      signal: controller.signal
    })
  )
  calls.push({ name, arguments: args, expectedError, result })
  const text = result.content
    .filter((item) => item.type === 'text')
    .map((item) => item.text)
    .join('\n')
  assert.equal(Boolean(result.isError), expectedError, `${name}: ${text}`)
  return text
}

try {
  assert.equal(Number(process.versions.node.split('.')[0]), 24, 'Run with the Node 24 toolchain')
  root = await mkdtemp(join(tmpdir(), 'tavro-agy-fast-smoke-'))
  const workspace = join(root, 'workspace')
  const home = join(root, 'home')
  const cache = join(root, 'npm-cache')
  await mkdir(workspace)
  await mkdir(home)
  await writeFile(join(home, '.npmrc'), '')
  await writeFile(join(home, 'global.npmrc'), '')
  await assertNonGitWorkspace(workspace)
  report.workspace = { path: workspace, nonGit: true, isolatedHomeAndNpmCache: true }
  await writeFile(join(workspace, 'sample.mjs'), BEFORE)
  await writeFile(join(workspace, 'guard.txt'), GUARD_BEFORE)
  await writeFile(
    join(workspace, 'verify-output.mjs'),
    [
      "import assert from 'node:assert/strict'",
      "import { readFileSync } from 'node:fs'",
      "import { marker, greet } from './sample.mjs'",
      "assert.equal(marker, 'TAVRO_AGY_FAST_AFTER')",
      "assert.equal(greet('Tavro'), 'Welcome, Tavro')",
      "assert.equal(readFileSync('guard.txt', 'utf8'), 'TAVRO_ATOMIC_GUARD_AFTER\\n')",
      "console.log('TAVRO_AGY_FAST_CHECK_OK')",
      ''
    ].join('\n')
  )

  transport = new StdioClientTransport({
    command: 'npx',
    args: ['-y', `agy-fast@${VERSION}`, 'mcp'],
    cwd: workspace,
    stderr: 'pipe',
    env: {
      PATH: [dirname(process.execPath), process.env.PATH ?? ''].join(delimiter),
      HOME: home,
      USERPROFILE: home,
      APPDATA: home,
      LOCALAPPDATA: home,
      TMPDIR: root,
      TMP: root,
      TEMP: root,
      npm_config_userconfig: join(home, '.npmrc'),
      npm_config_globalconfig: join(home, 'global.npmrc'),
      npm_config_cache: cache,
      npm_config_registry: 'https://registry.npmjs.org',
      npm_config_ignore_scripts: 'true',
      npm_config_update_notifier: 'false',
      npm_config_fetch_retries: '0',
      npm_config_fetch_timeout: '20000'
    }
  })
  transport.stderr?.on('data', (chunk: Buffer) => {
    stderr += chunk.toString()
  })
  await client.connect(transport, { timeout: 45_000, signal: controller.signal })
  report.transportPid = transport.pid
  const server = client.getServerVersion()
  report.server = server
  assert.equal(server?.name, 'agy-fast')
  assert.equal(server.version, VERSION)
  assertions.push('initialize returned agy-fast 0.3.4')

  const listed = await client.listTools(
    {},
    { timeout: REQUEST_TIMEOUT_MS, signal: controller.signal }
  )
  report.tools = listed.tools.map(({ name, inputSchema }) => ({ name, inputSchema }))
  report.toolNames = listed.tools.map(({ name }) => name)
  assert.deepEqual(listed.tools.map(({ name }) => name).sort(), [...EXPECTED_TOOLS].sort())
  assert.equal(
    listed.nextCursor,
    undefined,
    'Pinned package must expose all five tools on one page'
  )
  const editTool = listed.tools.find(({ name }) => name === 'apply_edits')
  const editsSchema = editTool?.inputSchema.properties?.edits
  assert.ok(editsSchema && 'type' in editsSchema)
  assert.equal(editsSchema.type, 'array')
  assertions.push('tools/list returned all five tools and the actual input schemas')

  const search = await call('batch_search', {
    cwd: workspace,
    queries: [{ type: 'text', pattern: 'TAVRO_AGY_FAST_BEFORE', path: 'sample.mjs' }]
  })
  assert.match(search, /sample\.mjs/)
  assert.match(search, /TAVRO_AGY_FAST_BEFORE/)
  assertions.push('batch_search found the exact marker in the temporary file')

  const slices = await call('read_slices', {
    cwd: workspace,
    slices: [{ path: 'sample.mjs', ranges: [[1, 4]] }]
  })
  assert.match(slices, /TAVRO_AGY_FAST_BEFORE/)
  assert.match(slices, /export function greet\(name\)/)
  assert.match(slices, /Hello,/)
  assert.equal(await readFile(join(workspace, 'sample.mjs'), 'utf8'), BEFORE)
  assertions.push('read_slices returned the requested lines; read-only calls preserved the file')

  const validEdit = {
    path: 'sample.mjs',
    hunks: [
      { target: 'TAVRO_AGY_FAST_BEFORE', replacement: 'TAVRO_AGY_FAST_AFTER' },
      { target: 'Hello,', replacement: 'Welcome,' }
    ]
  }
  await call(
    'apply_edits',
    {
      cwd: workspace,
      bestEffort: false,
      edits: [
        validEdit,
        { path: 'guard.txt', hunks: [{ target: 'MISSING_TARGET', replacement: 'must-not-write' }] }
      ]
    },
    true
  )
  assert.equal(await readFile(join(workspace, 'sample.mjs'), 'utf8'), BEFORE)
  assert.equal(await readFile(join(workspace, 'guard.txt'), 'utf8'), GUARD_BEFORE)
  assertions.push('atomic validation failure left both temporary files byte-for-byte unchanged')

  const edited = await call('apply_edits', {
    cwd: workspace,
    bestEffort: false,
    diff: true,
    edits: [
      validEdit,
      {
        path: 'guard.txt',
        hunks: [{ target: 'TAVRO_ATOMIC_GUARD_BEFORE', replacement: 'TAVRO_ATOMIC_GUARD_AFTER' }]
      }
    ]
  })
  assert.match(edited, /Applied edits to 2 file\(s\)/)
  assert.equal(await readFile(join(workspace, 'sample.mjs'), 'utf8'), AFTER)
  assert.equal(await readFile(join(workspace, 'guard.txt'), 'utf8'), GUARD_AFTER)
  assertions.push('apply_edits actually changed both files, including two hunks in sample.mjs')

  const outline = await call('quick_outline', { cwd: workspace, paths: ['sample.mjs'] })
  assert.match(outline, /sample\.mjs/)
  assert.match(outline, /greet/)
  assertions.push('quick_outline identified the real greet function')

  const checks = await call('run_checks', {
    cwd: workspace,
    commands: [
      { name: 'syntax', command: 'node --check sample.mjs', timeoutSec: 5 },
      { name: 'edited-file-semantics', command: 'node verify-output.mjs', timeoutSec: 5 }
    ],
    concurrency: 2,
    outputMode: 'full'
  })
  assert.match(checks, /Checks: 2\/2 passed/)
  assert.match(checks, /TAVRO_AGY_FAST_CHECK_OK/)
  assertions.push('run_checks passed real Node syntax and edited-module semantic checks (2/2)')
} catch (error) {
  failures.push(error instanceof Error ? (error.stack ?? error.message) : String(error))
} finally {
  try {
    await client.close()
    if (transport) {
      await transport.close()
      assert.equal(transport.pid, null)
      assert.equal(transportClosed, true, 'MCP transport did not report process closure')
    }
  } catch (error) {
    failures.push(`Transport cleanup: ${String(error)}`)
  }
  let temporaryDirectoryRemoved = false
  try {
    if (root) {
      await rm(root, { recursive: true, force: true })
      temporaryDirectoryRemoved = await isMissing(root)
      assert.equal(temporaryDirectoryRemoved, true)
    }
  } catch (error) {
    failures.push(`Temporary directory cleanup: ${String(error)}`)
  }
  clearTimeout(deadline)
  process.removeListener('SIGINT', abortOnSignal)
  process.removeListener('SIGTERM', abortOnSignal)
  report.cleanup = { transportClosed, temporaryDirectoryRemoved }
  report.stderr = stderr
  report.finishedAt = new Date().toISOString()
  report.passed = failures.length === 0
  await writeFile(RESULT_PATH, `${JSON.stringify(report, null, 2)}\n`)
  console.log(
    JSON.stringify(
      { passed: report.passed, server: report.server, assertions, failures, result: RESULT_PATH },
      null,
      2
    )
  )
  process.exitCode = failures.length === 0 ? 0 : 1
}
