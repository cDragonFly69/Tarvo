import { beforeEach, describe, expect, it, vi } from 'vitest'

const { findOwnAgentCli, latestAgentCliRelease, readAgentCliVersion, runProcess } = vi.hoisted(
  () => ({
    findOwnAgentCli: vi.fn(),
    latestAgentCliRelease: vi.fn(),
    readAgentCliVersion: vi.fn(),
    runProcess: vi.fn()
  })
)

vi.mock('@tavro/process-host', () => ({ runProcess }))
vi.mock('./agent-cli-own-install', () => ({ findOwnAgentCli }))
vi.mock('../agent-launch/preflight/agent-cli-version-probe', () => ({ readAgentCliVersion }))
// The launcher file stays put while the version behind it changes.
vi.mock('../native-chat/agent-model-catalog/agent-model-catalog-input-stamp', () => ({
  agentModelCatalogInputStamp: async () => 'launcher'
}))
vi.mock('../native-chat/agent-model-catalog/agent-model-catalog-store', () => ({
  agentModelCatalogStore: { expireLaunchScopes: () => {} }
}))
vi.mock('./agent-cli-latest-release', () => ({ latestAgentCliRelease }))
vi.mock('./agent-cli-model-requirements', () => ({ readModelsNeedingCliUpdate: async () => [] }))

import { checkAgentCliUpdates, runAgentCliUpdate } from './agent-cli-update-service'

const cliAt = (program: string) => ({
  program,
  realPath: program,
  env: {},
  command: 'claude',
  version: { prefixArgs: [], env: {} }
})

// The CLIs on disk and the one a new chat finds; the updater changes them as a real one would.
let onDisk = new Map<string, string>()
let found = ''
let update = () => {}

beforeEach(() => {
  vi.resetAllMocks()
  findOwnAgentCli.mockImplementation(async () => cliAt(found))
  readAgentCliVersion.mockImplementation(async ({ program }: { program: string }) => ({
    version: onDisk.get(program) ?? null
  }))
  runProcess.mockImplementation(async () => {
    update()
    return { code: 0, stdout: '', stderr: '', timedOut: false }
  })
  latestAgentCliRelease.mockResolvedValue('2.0.0')
})

describe('runAgentCliUpdate', () => {
  it('reads the CLI a new chat finds once the update moved it', async () => {
    onDisk = new Map([['/old/bin/claude', '1.0.0']])
    found = '/old/bin/claude'
    update = () => {
      onDisk.set('/new/bin/claude', '2.0.0')
      found = '/new/bin/claude'
    }

    expect(await runAgentCliUpdate('claude', {})).toMatchObject({
      ok: true,
      installedVersion: '2.0.0',
      latestVersion: '2.0.0'
    })
  })

  it('answers checks asked before and during an update with the updated version', async () => {
    onDisk = new Map([['/slow/bin/claude', '1.0.0']])
    found = '/slow/bin/claude'
    update = () => onDisk.set('/slow/bin/claude', '2.0.0')
    let lookupStarted = () => {}
    const started = new Promise<void>((resolve) => {
      lookupStarted = resolve
    })
    let answerLookup = () => {}
    latestAgentCliRelease.mockImplementationOnce(() => {
      lookupStarted()
      return new Promise((resolve) => {
        answerLookup = () => resolve('2.0.0')
      })
    })

    const before = checkAgentCliUpdates({}, ['claude'])
    await started
    const run = runAgentCliUpdate('claude', {})
    const during = checkAgentCliUpdates({}, ['claude'])
    answerLookup()

    expect(await run).toMatchObject({ ok: true, installedVersion: '2.0.0', latestVersion: '2.0.0' })
    expect(await before).toEqual([])
    expect(await during).toEqual([])
  })

  it('reports success when the update fails but the CLI is already the latest', async () => {
    onDisk = new Map([['/b/bin/opencode', '1.0.0']])
    found = '/b/bin/opencode'
    expect(await checkAgentCliUpdates({}, ['opencode'])).toMatchObject([{ agent: 'opencode' }])
    // The desktop app updated the CLI its wrapper runs; `opencode upgrade` can't detect that install.
    onDisk.set('/b/bin/opencode', '2.0.0')
    runProcess.mockResolvedValue({ code: 1, stdout: '', stderr: 'unsupported', timedOut: false })

    expect(await runAgentCliUpdate('opencode', {})).toMatchObject({
      ok: true,
      installedVersion: '2.0.0',
      latestVersion: '2.0.0'
    })
  })

  it('reports success when a clean update advances the version even if the registry lags behind latest', async () => {
    onDisk = new Map([['/bin/codex', '0.175.0']])
    found = '/bin/codex'
    latestAgentCliRelease.mockResolvedValue('0.177.0')
    update = () => onDisk.set('/bin/codex', '0.176.0')

    expect(await runAgentCliUpdate('codex', {})).toEqual({
      ok: true,
      installedVersion: '0.176.0',
      latestVersion: '0.177.0',
      registryBehindLatest: true
    })
  })

  it('reports success when a clean updater confirms success even if the registry lags behind latest', async () => {
    onDisk = new Map([['/bin/codex', '0.176.0']])
    found = '/bin/codex'
    latestAgentCliRelease.mockResolvedValue('0.177.0')
    runProcess.mockResolvedValue({
      code: 0,
      stdout:
        'Updating Codex via `npm install -g @openai/codex`...\n\nchanged 2 packages in 3s\n\n🎉 Update ran successfully! Please restart Codex.\n',
      stderr: '',
      timedOut: false
    })

    expect(await runAgentCliUpdate('codex', {})).toEqual({
      ok: true,
      installedVersion: '0.176.0',
      latestVersion: '0.177.0',
      registryBehindLatest: true,
      restartRequired: true
    })
  })

  it('redacts credentials with bare @ from updater failure output', async () => {
    onDisk = new Map([['/bin/claude', '1.0.0']])
    found = '/bin/claude'
    runProcess.mockRejectedValue(
      new Error(
        'spawn failed via http://user:p@ss@proxy.local:8080 and http://user:secret@other.local:9000'
      )
    )

    const result = await runAgentCliUpdate('claude', {})
    const output = result.ok ? '' : result.output
    expect(output).toContain('http://***@proxy.local:8080')
    expect(output).toContain('http://***@other.local:9000')
    expect(output).not.toContain('p@ss')
    expect(output).not.toContain('ss@proxy.local')
    expect(output).not.toContain('secret@')
  })

  it('redacts credentials from updater command output', async () => {
    onDisk = new Map([['/bin/claude', '1.0.0']])
    found = '/bin/claude'
    runProcess.mockResolvedValue({
      code: 1,
      stdout: '',
      stderr: 'download failed via http://user:p@ss@proxy.local:8080',
      timedOut: false
    })

    const result = await runAgentCliUpdate('claude', {})
    const output = result.ok ? '' : result.output
    expect(output).toContain('http://***@proxy.local:8080')
    expect(output).not.toContain('p@ss')
    expect(output).not.toContain('ss@proxy.local')
  })

  it('still fails when a clean exit neither upgrades nor confirms success while behind latest', async () => {
    onDisk = new Map([['/bin/codex', '0.175.0']])
    found = '/bin/codex'
    latestAgentCliRelease.mockResolvedValue('0.177.0')
    runProcess.mockResolvedValue({
      code: 0,
      stdout: 'Run `brew upgrade codex` to update.\n',
      stderr: '',
      timedOut: false
    })

    expect(await runAgentCliUpdate('codex', {})).toMatchObject({ ok: false })
  })
})
