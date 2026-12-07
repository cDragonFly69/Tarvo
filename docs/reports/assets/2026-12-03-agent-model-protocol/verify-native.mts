import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { runProcess } from '@tavro/process-host'
import { setAppEnvironment } from '../../../../src/shared/app-lifecycle/app-environment'
import { listCcSwitchProviders } from '../../../../src/main/cc-switch/cc-switch-provider'
import { bindCcSwitchCliRoute } from '../../../../src/main/cc-switch/cc-switch-session-route'
import { buildCcSwitchCodexLaunch } from '../../../../src/main/cc-switch/cc-switch-codex-launch'
import { resolveClaudeStreamJsonLaunchOptions } from '../../../../src/main/claude/child-process/claude-stream-json-launch-options'
import { fixtureReply, TOOL_MARKER, FINAL_MARKER } from './native-fixture-api.mts'
import { protocolObject } from '../../../../src/main/cc-switch/protocol/model-protocol-types'

const [app, protocol, receiptPath, mode = 'minimal'] = process.argv.slice(2)
assert.ok(app === 'claude' || app === 'codex')
assert.ok(['anthropic', 'responses', 'chat-completions'].includes(protocol!))
assert.ok(
  homedir().includes('tavro-protocol-native-'),
  'This verifier must run with an isolated fixture HOME'
)
const root = homedir()
const cwd = join(root, 'workspace')
const config = join(root, '.claude')
for (const directory of [cwd, config, join(root, '.cc-switch'), join(root, '.codex')]) {
  mkdirSync(directory, { recursive: true })
}
const fixtureFile = join(cwd, 'fixture.txt')
writeFileSync(fixtureFile, TOOL_MARKER)
const shutdown: (() => void)[] = []
setAppEnvironment({
  getPath: () => root,
  getAppPath: () => root,
  getVersion: () => 'fixture',
  isPackaged: () => false,
  onWillQuit: (callback) => shutdown.push(callback),
  exit: () => {},
  getAppMetrics: () => []
})
const receipt: Record<string, unknown> & {
  passed: boolean
  requests: ReturnType<typeof fixtureReply>[]
  error?: string
  serverError?: string
} = {
  app,
  protocol,
  mode,
  syntheticUpstream: true,
  nativeCli: true,
  passed: false,
  requests: []
}
const server = createServer(async (request, response) => {
  try {
    let text = ''
    for await (const chunk of request) {
      text += chunk
    }
    const body = protocolObject(JSON.parse(text))
    const path =
      protocol === 'anthropic'
        ? '/v1/messages'
        : protocol === 'responses'
          ? '/v1/responses'
          : '/v1/chat/completions'
    assert.equal(request.url?.split('?')[0], path)
    assert.equal(body.model, 'deepseek-fixture-model')
    assert.equal(
      request.headers[protocol === 'anthropic' ? 'x-api-key' : 'authorization'],
      protocol === 'anthropic' ? 'synthetic-upstream-key' : 'Bearer synthetic-upstream-key'
    )
    assert.ok(receipt.requests.length < 4, 'Native CLI failed to advance after tool result')
    receipt.requests.push(fixtureReply(body, protocol!, fixtureFile, response))
  } catch (error) {
    receipt.serverError = String(error)
    response.writeHead(500).end(JSON.stringify({ error: { message: String(error) } }))
  }
})
let dispose: (() => void) | undefined
try {
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  assert.ok(address && typeof address !== 'string')
  const base = `http://127.0.0.1:${address.port}`
  const sourceApp = protocol === 'anthropic' ? 'claude' : 'codex'
  const settings =
    sourceApp === 'claude'
      ? {
          env: {
            ANTHROPIC_BASE_URL: base,
            ANTHROPIC_API_KEY: 'synthetic-upstream-key',
            ANTHROPIC_MODEL: 'deepseek-fixture-model'
          }
        }
      : {
          auth: { OPENAI_API_KEY: 'synthetic-upstream-key' },
          config: `model_provider="fixture"\nmodel="deepseek-fixture-model"\n[model_providers.fixture]\nbase_url="${base}/v1"\nwire_api="${protocol === 'responses' ? 'responses' : 'chat'}"`
        }
  const db = new DatabaseSync(join(root, '.cc-switch', 'cc-switch.db'))
  db.exec(
    'CREATE TABLE providers(id TEXT, app_type TEXT, name TEXT, is_current INTEGER, category TEXT, settings_config TEXT, sort_index INTEGER, created_at INTEGER)'
  )
  db.prepare('INSERT INTO providers VALUES (?, ?, ?, 1, ?, ?, 0, 0)').run(
    'synthetic-provider',
    sourceApp,
    'Fixture API',
    'custom',
    JSON.stringify(settings)
  )
  db.close()
  const provider = listCcSwitchProviders(app).find((row) => row.name === 'Fixture API')
  assert.ok(provider && !provider.unavailableReason)
  const binding = bindCcSwitchCliRoute({
    app,
    providerId: provider.id,
    model: 'deepseek-fixture-model',
    effort: 'high'
  })
  const env = {
    PATH: process.env.PATH!,
    HOME: root,
    USERPROFILE: root,
    TMPDIR: root,
    TAVRO_BACKGROUND_LAUNCH: '1',
    CLAUDE_CONFIG_DIR: config,
    CODEX_HOME: join(root, '.codex'),
    CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
    DISABLE_AUTOUPDATER: '1'
  }
  let args: string[]
  let launchEnv: NodeJS.ProcessEnv
  if (app === 'claude') {
    const oldSettings = JSON.stringify({
      env: {
        ANTHROPIC_BASE_URL: 'http://127.0.0.1:1',
        ANTHROPIC_AUTH_TOKEN: 'synthetic-old-auth',
        ANTHROPIC_MODEL: 'wrong-model'
      },
      apiKeyHelper: 'false'
    })
    writeFileSync(join(config, 'settings.json'), oldSettings)
    const resolved = await resolveClaudeStreamJsonLaunchOptions({
      pathToClaudeCodeExecutable: '/opt/homebrew/bin/claude',
      cwd,
      env,
      ccSwitch: binding,
      options: { settings: { permissions: { allow: ['Read'] } } }
    })
    dispose = resolved.dispose
    const settingsPath = resolved.options.settings
    assert.ok(typeof settingsPath === 'string')
    assert.equal(statSync(settingsPath).mode & 0o777, 0o600)
    assert.ok(!readFileSync(settingsPath, 'utf8').includes('synthetic-upstream-key'))
    args = [
      '--print',
      '--output-format',
      'stream-json',
      '--verbose',
      '--model',
      binding.route.model,
      '--settings',
      settingsPath,
      '--setting-sources',
      'user',
      '--strict-mcp-config',
      '--mcp-config',
      '{"mcpServers":{}}',
      ...(mode === 'default' ? [] : ['--tools', 'Read']),
      '--allowedTools',
      'Read',
      '--permission-mode',
      'dontAsk',
      '--no-session-persistence',
      '--system-prompt',
      'Read the requested fixture file, then report the result.',
      `Read ${fixtureFile}.`
    ]
    launchEnv = resolved.env
    receipt.userSettingsUntouched =
      readFileSync(join(config, 'settings.json'), 'utf8') === oldSettings
  } else {
    const launch = await buildCcSwitchCodexLaunch(binding, env, [])
    args = [
      ...launch.args,
      ...(mode === 'default' ? [] : ['-c', 'web_search="disabled"']),
      '-c',
      'features.shell_snapshot=false',
      'exec',
      '--ephemeral',
      '--skip-git-repo-check',
      '--sandbox',
      'read-only',
      '--json',
      `Read ${fixtureFile}.`
    ]
    launchEnv = launch.env
  }
  const result = await runProcess({
    program: `/opt/homebrew/bin/${app}`,
    args,
    cwd,
    env: launchEnv,
    timeoutMs: 45_000,
    maxOutputBytes: 1024 * 1024
  })
  receipt.exitCode = result.code
  receipt.timedOut = result.timedOut
  receipt.stdout = result.stdout
  receipt.stderr = result.stderr
  assert.equal(receipt.serverError, undefined)
  assert.equal(result.code, 0, `${app}: ${result.stderr}\n${result.stdout}`)
  assert.ok(result.stdout.includes(FINAL_MARKER), 'Native CLI did not receive the final response')
  assert.ok(
    receipt.requests.some((row) => row.returnedToolResult),
    'Native CLI did not execute and return the fixture tool result'
  )
  receipt.passed = true
} catch (error) {
  receipt.error = String(error)
  process.exitCode = 1
} finally {
  dispose?.()
  for (const callback of shutdown) {
    callback()
  }
  server.closeAllConnections()
  if (server.listening) {
    await new Promise<void>((resolve) => server.close(() => resolve()))
  }
  receipt.cleanup = true
  writeFileSync(receiptPath!, `${JSON.stringify(receipt, null, 2)}\n`)
  console.log(
    JSON.stringify({
      app,
      protocol,
      passed: receipt.passed,
      requests: receipt.requests,
      error: receipt.error?.slice(0, 1200),
      serverError: receipt.serverError
    })
  )
}
