import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  autoConfigureShieldProxy,
  COMMON_LOCAL_PROXY_PORTS,
  detectLocalProxyCandidates,
  launchLocalVmApp,
  parseEnvProxyCandidates,
  parseScutilProxyOutput
} from '../shield-auto-detect'
import { ShieldSettingsStore } from '../shield-settings-store'

const tempDirs: string[] = []

async function createTempStore(): Promise<ShieldSettingsStore> {
  const dir = await mkdtemp(join(tmpdir(), 'tavro-shield-auto-detect-'))
  tempDirs.push(dir)
  return new ShieldSettingsStore(dir)
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })))
  vi.restoreAllMocks()
})

describe('shield-auto-detect', () => {
  it('parses enabled SOCKS/HTTP/HTTPS entries from macOS scutil --proxy output', () => {
    const sample = `<dictionary> {
      HTTPEnable : 1
      HTTPPort : 7890
      HTTPProxy : 127.0.0.1
      HTTPSEnable : 1
      HTTPSPort : 7890
      HTTPSProxy : 127.0.0.1
      SOCKSEnable : 1
      SOCKSPort : 7891
      SOCKSProxy : 127.0.0.1
      ExceptionsList : <array> {
        0 : 127.0.0.1
      }
    }`
    expect(parseScutilProxyOutput(sample)).toEqual([
      { protocol: 'socks5', host: '127.0.0.1', port: 7891, source: 'scutil' },
      { protocol: 'http', host: '127.0.0.1', port: 7890, source: 'scutil' },
      { protocol: 'http', host: '127.0.0.1', port: 7890, source: 'scutil' }
    ])
  })

  it('ignores disabled scutil entries and invalid ports', () => {
    const sample = `<dictionary> {
      HTTPEnable : 0
      HTTPPort : 7890
      HTTPProxy : 127.0.0.1
      SOCKSEnable : 1
      SOCKSPort : 99999
      SOCKSProxy : 127.0.0.1
    }`
    expect(parseScutilProxyOutput(sample)).toEqual([])
  })

  it('parses ALL_PROXY, HTTPS_PROXY and HTTP_PROXY env vars', () => {
    const parsed = parseEnvProxyCandidates({
      ALL_PROXY: 'socks5h://127.0.0.1:7897',
      HTTPS_PROXY: 'https://127.0.0.1:8443',
      HTTP_PROXY: 'http://localhost:6152',
      IGNORE_ME: 'not-a-proxy'
    })
    expect(parsed).toEqual([
      { protocol: 'socks5', host: '127.0.0.1', port: 7897, source: 'env' },
      { protocol: 'https', host: '127.0.0.1', port: 8443, source: 'env' },
      { protocol: 'http', host: 'localhost', port: 6152, source: 'env' }
    ])
  })

  it('deduplicates candidates and prioritizes scutil > env > port-scan and socks5 > http', async () => {
    const candidates = await detectLocalProxyCandidates({
      platform: 'darwin',
      readScutilProxy: async () => `
        HTTPEnable : 1
        HTTPPort : 7890
        HTTPProxy : 127.0.0.1
        SOCKSEnable : 1
        SOCKSPort : 7890
        SOCKSProxy : 127.0.0.1
      `,
      env: {
        ALL_PROXY: 'socks5://localhost:10808',
        HTTP_PROXY: 'http://127.0.0.1:7890'
      },
      probePort: async (_host, port) => port === 7890 || port === 10808 || port === 6152
    })

    expect(candidates).toEqual([
      { protocol: 'socks5', host: '127.0.0.1', port: 7890, source: 'scutil' },
      { protocol: 'socks5', host: '127.0.0.1', port: 10808, source: 'env' },
      { protocol: 'http', host: '127.0.0.1', port: 6152, source: 'port-scan' }
    ])
  })

  it('includes Shadowrocket default HTTP port 1082 and prioritizes reachable managedNetworkProxyUrl', async () => {
    expect(COMMON_LOCAL_PROXY_PORTS).toContainEqual({ port: 1082, protocol: 'http' })

    const candidates = await detectLocalProxyCandidates({
      platform: 'darwin',
      managedNetworkProxyUrl: 'http://127.0.0.1:1082',
      readScutilProxy: async () => `
        SOCKSEnable : 1
        SOCKSPort : 7890
        SOCKSProxy : 127.0.0.1
      `,
      env: {
        ALL_PROXY: 'socks5://127.0.0.1:10808'
      },
      probePort: async (_host, port) => port === 1082 || port === 7890 || port === 10808
    })

    expect(candidates[0]).toEqual({
      protocol: 'http',
      host: '127.0.0.1',
      port: 1082,
      source: 'managed-network'
    })

    const fallbackCandidates = await detectLocalProxyCandidates({
      platform: 'darwin',
      managedNetworkProxyUrl: 'http://127.0.0.1:1082',
      readScutilProxy: async () => `
        SOCKSEnable : 1
        SOCKSPort : 7890
        SOCKSProxy : 127.0.0.1
      `,
      env: {},
      probePort: async (_host, port) => port === 7890
    })

    expect(fallbackCandidates).toEqual([
      { protocol: 'socks5', host: '127.0.0.1', port: 7890, source: 'scutil' }
    ])
  })

  it('autoConfigureShieldProxy saves a friendly node, binds account, probes health, and reuses existing node without duplicating', async () => {
    const store = await createTempStore()
    vi.spyOn(store, 'probeHealth').mockResolvedValue({
      vmRuntime: {
        available: false,
        backend: 'none',
        version: null,
        vmName: null,
        state: 'missing',
        installHint: ''
      },
      probedAt: Date.now(),
      staleAfterMs: 30 * 60 * 1000,
      exitIp: '198.51.100.2',
      country: 'JP',
      dnsLeak: false,
      ipv6Leak: false,
      seatbeltAvailable: true,
      killSwitchReady: true,
      driftDetected: false
    })

    const deps = {
      platform: 'darwin' as const,
      readScutilProxy: async () => '',
      env: {},
      probePort: async (_host: string, port: number) => port === 7890
    }

    const first = await autoConfigureShieldProxy(
      store,
      { agent: 'claude', accountKey: 'work@example.com' },
      deps
    )
    expect(first.ok).toBe(true)
    expect(first.detectedNode).toMatchObject({
      name: '本机代理 (127.0.0.1:7890)',
      protocol: 'socks5',
      host: '127.0.0.1',
      port: 7890
    })
    expect(first.snapshot.settings.enabled).toBe(true)
    expect(first.snapshot.settings.isolationTier).toBe('seatbelt-standard')
    expect(first.snapshot.settings.nodes).toHaveLength(1)
    expect(first.snapshot.settings.bindings).toEqual([
      {
        agent: 'claude',
        accountKey: 'work@example.com',
        nodeId: first.detectedNode!.id
      }
    ])

    // Second run with the same host:port reuses existing node instead of creating a duplicate
    const second = await autoConfigureShieldProxy(
      store,
      { agent: 'claude', accountKey: 'work@example.com' },
      deps
    )
    expect(second.ok).toBe(true)
    expect(second.detectedNode?.id).toBe(first.detectedNode?.id)
    expect(second.snapshot.settings.nodes).toHaveLength(1)
  })

  it('autoConfigureShieldProxy returns plain-language message when no local proxy is running', async () => {
    const store = await createTempStore()
    const result = await autoConfigureShieldProxy(
      store,
      { agent: 'codex' },
      {
        platform: 'darwin',
        readScutilProxy: async () => '',
        env: {},
        probePort: async () => false
      }
    )

    expect(result.ok).toBe(false)
    expect(result.message).toContain('未检测到运行中的本机代理软件')
    expect(result.snapshot.settings.nodes).toHaveLength(0)
  })

  it('launchLocalVmApp prefers OrbStack when installed and invokes open -a safely', async () => {
    const runOpenApp = vi.fn(async () => {})
    const probeVmRuntime = vi.fn(async () => ({
      available: false,
      backend: 'orbstack' as const,
      version: '1.0',
      vmName: 'orbstack',
      state: 'running' as const,
      installHint: '',
      installedAppName: 'OrbStack' as const
    }))

    const result = await launchLocalVmApp({
      platform: 'darwin',
      checkFileAccess: async (path) => {
        if (path !== '/Applications/OrbStack.app') {
          throw new Error('ENOENT')
        }
      },
      runOpenApp,
      probeVmRuntime,
      sleep: async () => {}
    })

    expect(result.ok).toBe(true)
    expect(result.appName).toBe('OrbStack')
    expect(runOpenApp).toHaveBeenCalledWith('/Applications/OrbStack.app')
  })

  it('launchLocalVmApp falls back to Docker.app and handles missing apps gracefully', async () => {
    const runOpenApp = vi.fn(async () => {})
    const probeVmRuntime = vi.fn(async () => ({
      available: false,
      backend: 'container' as const,
      version: null,
      vmName: null,
      state: 'stopped' as const,
      installHint: '启动 Docker Desktop',
      installedAppName: 'Docker' as const
    }))

    const dockerResult = await launchLocalVmApp({
      platform: 'darwin',
      checkFileAccess: async (path) => {
        if (path !== '/Applications/Docker.app') {
          throw new Error('ENOENT')
        }
      },
      runOpenApp,
      probeVmRuntime,
      sleep: async () => {}
    })

    expect(dockerResult.ok).toBe(true)
    expect(dockerResult.appName).toBe('Docker')
    expect(runOpenApp).toHaveBeenCalledWith('/Applications/Docker.app')

    const missingResult = await launchLocalVmApp({
      platform: 'darwin',
      checkFileAccess: async () => {
        throw new Error('ENOENT')
      },
      runOpenApp,
      probeVmRuntime,
      sleep: async () => {}
    })

    expect(missingResult.ok).toBe(false)
    expect(missingResult.message).toContain('未在本机找到 OrbStack 或 Docker')
  })
})
