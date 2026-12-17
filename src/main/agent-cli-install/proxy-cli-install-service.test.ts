import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { ProcessResult, ProcessSpec } from '@tavro/process-host/process-spec'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { GlobalSettings } from '../../shared/settings/global-settings-types'
import type { ProxyCliInstallSnapshot } from '../../shared/network/proxy-cli-install'
import type { OwnAgentCli } from '../agent-cli-update/agent-cli-own-install'
import type { AgentCliUpdateSettings } from '../agent-cli-update/agent-cli-own-install'
import { ProxyCliInstallService } from './proxy-cli-install-service'
import { runInstallerScript } from './proxy-cli-install-process'

type TestSettings = AgentCliUpdateSettings & GlobalSettings

function settingsWithProxy(httpProxyUrl: string, bypass = ''): TestSettings {
  return {
    httpProxyUrl,
    httpProxyBypassRules: bypass,
    agentDefaultEnv: {},
    agentCmdOverrides: {},
    disabledTuiAgents: []
  } as unknown as TestSettings
}

const fakeCli: OwnAgentCli = {
  program: '/home/test/.local/bin/claude',
  realPath: '/home/test/.local/bin/claude',
  env: { PATH: '/home/test/.local/bin:/usr/bin' },
  command: 'claude',
  version: { prefixArgs: [], env: {} }
}

function successResult(): ProcessResult {
  return { code: 0, signal: null, stdout: '', stderr: '', timedOut: false }
}

const tempDirs: string[] = []
afterEach(async () => {
  for (const dir of tempDirs.splice(0)) {
    await rm(dir, { recursive: true, force: true })
  }
})

describe('ProxyCliInstallService', () => {
  it('downloads a script through the configured proxy, injects proxy env, and refreshes status', async () => {
    const script = '#!/bin/sh\necho installing\n'
    const proxyUrl = 'http://alice:secret@proxy.corp.local:8080'
    const capturedProxyEnv: unknown[] = []
    const capturedProcess: ProcessSpec[] = []
    const snapshots: ProxyCliInstallSnapshot[] = []
    let installed = false
    const service = new ProxyCliInstallService({
      getSettings: () => settingsWithProxy(proxyUrl, 'localhost;*.corp.local'),
      platform: 'darwin',
      arch: 'arm64',
      findCli: async (_agent, _settings) => (installed ? fakeCli : null),
      readVersion: async () => '2.1.0',
      invalidateVersion: vi.fn(),
      resolveBaseEnv: async () => ({ PATH: '/usr/bin:/bin', HOME: '/home/test' }),
      networkOptions: {
        nodeFetch: async (_url, _init, proxyEnv) => {
          capturedProxyEnv.push(proxyEnv)
          return new Response(script, { status: 200, headers: { 'content-type': 'text/plain' } })
        }
      },
      runProcess: async (spec) => {
        capturedProcess.push(spec)
        const scriptPath = spec.args?.at(-1) ?? ''
        expect(await readFile(scriptPath, 'utf8')).toBe(script)
        installed = true
        return successResult()
      }
    })
    service.subscribe((snapshot) => snapshots.push(snapshot))
    const initial = await service.getSnapshot()
    expect(initial.entries.find((entry) => entry.agent === 'claude')).toMatchObject({
      supported: true,
      installed: false,
      operation: null
    })

    await service.install('claude')
    const settled = await service.waitForInstall('claude')
    const entry = settled.entries.find((candidate) => candidate.agent === 'claude')!
    expect(entry.installed).toBe(true)
    expect(entry.installedVersion).toBe('2.1.0')
    expect(entry.operation).toMatchObject({
      phase: 'succeeded',
      viaProxy: true,
      proxyLabel: 'http://***:***@proxy.corp.local:8080',
      installedVersion: '2.1.0'
    })
    expect(JSON.stringify(settled)).not.toContain('secret')

    expect(capturedProxyEnv).toEqual([
      {
        HTTP_PROXY: proxyUrl,
        http_proxy: proxyUrl,
        HTTPS_PROXY: proxyUrl,
        https_proxy: proxyUrl,
        NO_PROXY: 'localhost,*.corp.local',
        no_proxy: 'localhost,*.corp.local'
      }
    ])
    expect(capturedProcess).toHaveLength(1)
    const processEnv = capturedProcess[0]!.env as Record<string, string>
    for (const key of [
      'HTTP_PROXY',
      'HTTPS_PROXY',
      'ALL_PROXY',
      'http_proxy',
      'https_proxy',
      'all_proxy',
      'npm_config_proxy',
      'npm_config_https_proxy'
    ]) {
      expect(processEnv[key], key).toBe(proxyUrl)
    }
    expect(processEnv.NO_PROXY).toBe('localhost,*.corp.local')

    const phases = snapshots
      .map(
        (snapshot) =>
          snapshot.entries.find((candidate) => candidate.agent === 'claude')?.operation?.phase
      )
      .filter((phase): phase is NonNullable<typeof phase> => Boolean(phase))
    expect(phases[0]).toBe('preparing')
    expect(phases).toContain('downloading')
    expect(phases).toContain('installing')
    expect(phases).toContain('verifying')
    expect(phases.at(-1)).toBe('succeeded')
  })

  it('uses npm with proxy env and lets the proxy-less path use the default fetcher', async () => {
    const capturedProcess: ProcessSpec[] = []
    let installed = false
    const proxyUrl = 'socks5h://alice:secret@127.0.0.1:1080'
    const service = new ProxyCliInstallService({
      getSettings: () => settingsWithProxy(proxyUrl),
      platform: 'darwin',
      arch: 'arm64',
      findCli: async (agent) =>
        installed && agent === 'aug' ? { ...fakeCli, program: '/usr/local/bin/auggie' } : null,
      readVersion: async () => '1.0.0',
      resolveBaseEnv: async () => ({ PATH: '/usr/bin:/bin', HOME: '/home/test' }),
      networkOptions: {
        nodeFetch: async () => new Response('unused', { status: 200 }),
        defaultFetch: async () => {
          throw new Error('configured proxy must be used')
        }
      },
      runProcess: async (spec) => {
        capturedProcess.push(spec)
        installed = true
        return successResult()
      }
    })
    await service.getSnapshot()
    await service.install('aug')
    const settled = await service.waitForInstall('aug')
    expect(settled.entries.find((entry) => entry.agent === 'aug')?.operation?.phase).toBe(
      'succeeded'
    )
    expect(capturedProcess[0]?.args).toEqual([
      'install',
      '--global',
      '@augmentcode/auggie',
      '--no-audit',
      '--no-fund'
    ])
    expect((capturedProcess[0]!.env as Record<string, string>).npm_config_proxy).toBe(proxyUrl)

    const defaultFetch = vi.fn(async () => new Response('echo ok\n', { status: 200 }))
    const directService = new ProxyCliInstallService({
      getSettings: () => settingsWithProxy(''),
      platform: 'darwin',
      arch: 'arm64',
      findCli: async (_agent) => ({ ...fakeCli }),
      readVersion: async () => '1.0.0',
      resolveBaseEnv: async () => ({ PATH: '/usr/bin:/bin', HOME: '/home/test' }),
      networkOptions: { defaultFetch },
      runProcess: async () => successResult()
    })
    await directService.getSnapshot()
    await directService.install('claude')
    await directService.waitForInstall('claude')
    expect(defaultFetch).toHaveBeenCalledWith(
      'https://claude.ai/install.sh',
      expect.objectContaining({ redirect: 'follow' })
    )
  })

  it('reports redacted proxy validation failures and install failures, then retries cleanly', async () => {
    const invalidService = new ProxyCliInstallService({
      getSettings: () => settingsWithProxy('socks4://alice:secret@proxy.corp.local:1080'),
      platform: 'darwin',
      arch: 'arm64',
      findCli: async () => null,
      readVersion: async () => null,
      resolveBaseEnv: async () => ({ PATH: '/usr/bin:/bin', HOME: '/home/test' })
    })
    await invalidService.getSnapshot()
    await invalidService.install('claude')
    const invalid = await invalidService.waitForInstall('claude')
    expect(invalid.entries.find((entry) => entry.agent === 'claude')?.operation).toMatchObject({
      phase: 'failed',
      errorCode: 'invalidProxy'
    })
    expect(JSON.stringify(invalid)).not.toContain('secret')

    let shouldFail = true
    let installed = false
    const proxyUrl = 'http://alice:secret@proxy.corp.local:8080'
    const flakyService = new ProxyCliInstallService({
      getSettings: () => settingsWithProxy(proxyUrl),
      platform: 'darwin',
      arch: 'arm64',
      findCli: async () => (installed ? fakeCli : null),
      readVersion: async () => '3.0.0',
      resolveBaseEnv: async () => ({ PATH: '/usr/bin:/bin', HOME: '/home/test' }),
      networkOptions: {
        nodeFetch: async () => {
          if (shouldFail) {
            throw new Error(`connect failed via ${proxyUrl} with secret`)
          }
          return new Response('#!/bin/sh\nexit 0\n', { status: 200 })
        }
      },
      runProcess: async () => {
        installed = true
        return successResult()
      }
    })
    await flakyService.getSnapshot()
    await flakyService.install('claude')
    const failed = await flakyService.waitForInstall('claude')
    const failedOp = failed.entries.find((entry) => entry.agent === 'claude')?.operation
    expect(failedOp).toMatchObject({ phase: 'failed', errorCode: 'downloadFailed' })
    expect(failedOp?.error ?? '').not.toContain('secret')
    expect(failedOp?.error ?? '').not.toContain('alice')
    const firstId = failedOp?.id

    shouldFail = false
    await flakyService.install('claude')
    const retried = await flakyService.waitForInstall('claude')
    const retriedEntry = retried.entries.find((entry) => entry.agent === 'claude')!
    expect(retriedEntry.operation?.phase).toBe('succeeded')
    expect(retriedEntry.operation?.id).not.toBe(firstId)
    expect(retriedEntry.installedVersion).toBe('3.0.0')
  })

  it('marks platform-unsupported recipes without downloading anything', async () => {
    const service = new ProxyCliInstallService({
      getSettings: () => settingsWithProxy('http://proxy.local:8080'),
      platform: 'win32',
      arch: 'x64',
      findCli: async () => null,
      readVersion: async () => null,
      resolveBaseEnv: async () => ({ PATH: 'C:\\Windows', HOME: 'C:\\Users\\test' })
    })
    const snapshot = await service.getSnapshot()
    expect(snapshot.entries.find((entry) => entry.agent === 'opencode')).toMatchObject({
      supported: false,
      unavailableReason: 'unsupportedPlatform'
    })
    await service.install('opencode')
    const settled = await service.waitForInstall('opencode')
    expect(settled.entries.find((entry) => entry.agent === 'opencode')?.operation).toMatchObject({
      phase: 'failed',
      errorCode: 'unsupportedPlatform'
    })
  })
})

describe('runInstallerScript env passthrough', () => {
  it.skipIf(process.platform === 'win32')(
    'passes proxy variables to a real installer child process',
    async () => {
      const dir = await mkdtemp(join(tmpdir(), 'tavro-cli-install-test-'))
      tempDirs.push(dir)
      const logFile = join(dir, 'env.txt')
      const scriptPath = join(dir, 'install.sh')
      await writeFile(
        scriptPath,
        '#!/bin/sh\nprintf "%s|%s|%s|%s|%s|%s|%s|%s" "$HTTP_PROXY" "$HTTPS_PROXY" "$ALL_PROXY" "$http_proxy" "$https_proxy" "$all_proxy" "$npm_config_proxy" "$npm_config_https_proxy" > "$CLI_INSTALL_ENV_LOG"\n'
      )
      const proxy = 'http://127.0.0.1:7890'
      await runInstallerScript({
        scriptPath,
        shell: 'posix',
        env: {
          PATH: process.env.PATH ?? '/usr/bin:/bin',
          CLI_INSTALL_ENV_LOG: logFile,
          HTTP_PROXY: proxy,
          HTTPS_PROXY: proxy,
          ALL_PROXY: proxy,
          http_proxy: proxy,
          https_proxy: proxy,
          all_proxy: proxy,
          npm_config_proxy: proxy,
          npm_config_https_proxy: proxy
        }
      })
      expect(await readFile(logFile, 'utf8')).toBe(Array(8).fill(proxy).join('|'))
    }
  )
})
