import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, it, vi } from 'vitest'
import {
  DEFAULT_SHIELD_SETTINGS,
  type ShieldSettings
} from '../../../../shared/security/shield-types'

const mocks = vi.hoisted(() => ({
  probeShieldVmRuntime: vi.fn(),
  probeTcpProxyEndpoint: vi.fn(),
  probeShieldExit: vi.fn(),
  checkSystemDns: vi.fn(),
  checkGlobalIpv6: vi.fn(),
  probeSandboxEgress: vi.fn(),
  withProbeProxyListener: vi.fn(),
  network: { start: vi.fn() }
}))

vi.mock('../vm/shield-vm-runtime-probe', () => ({
  probeShieldVmRuntime: mocks.probeShieldVmRuntime,
  dockerHost: () => 'unix:///local'
}))
vi.mock('../../../network/managed/tcp-proxy-probe', () => ({
  probeTcpProxyEndpoint: mocks.probeTcpProxyEndpoint
}))
vi.mock('../shield-exit-probe', () => ({ probeShieldExit: mocks.probeShieldExit }))
vi.mock('../../../network/managed/claude-leak-health', () => ({
  checkSystemDns: mocks.checkSystemDns,
  checkGlobalIpv6: mocks.checkGlobalIpv6
}))
vi.mock('../vm/shield-vm-net-sidecar', () => ({
  probeSandboxEgress: mocks.probeSandboxEgress
}))
vi.mock('../vm/shield-vm-egress-probe', () => ({
  withProbeProxyListener: mocks.withProbeProxyListener
}))
vi.mock('../../../network/managed/network-desktop', () => ({
  getManagedNetworkIfConfigured: () => mocks.network
}))

const { runShieldHealthProbe } = await import('../shield-health-probe')
const { ensureShieldAccountProfileDir } = await import('../shield-account-isolation')

const node = {
  id: 'n1',
  name: 'node',
  protocol: 'http' as const,
  host: '127.0.0.1',
  port: 7890
}
const settings: ShieldSettings = {
  ...DEFAULT_SHIELD_SETTINGS,
  enabled: true,
  isolationTier: 'vm-isolation',
  nodes: [node]
}

const exitInfo = {
  current: { ip: '192.0.2.1', country: 'US', asn: 'AS1', org: 'o' },
  ok: true,
  dns: { id: 'dns', status: 'ok', summary: '' },
  ipv6: { id: 'ipv6', status: 'ok', summary: '' }
}

afterEach(() => {
  vi.clearAllMocks()
})

async function seedProfile(userDataDir: string) {
  const dir = await ensureShieldAccountProfileDir(userDataDir, 'claude', 'default')
  await mkdir(dir, { recursive: true })
  await writeFile(
    join(dir, 'vm-identity.json'),
    JSON.stringify({ hostname: 'dev-abc123', machineId: 'a'.repeat(32) })
  )
}

it('keeps the vm kill switch green only when the sandbox can resolve and reach AI inside', async () => {
  const userDataDir = await mkdtemp(join(tmpdir(), 'shield-health-'))
  try {
    await seedProfile(userDataDir)
    mocks.probeShieldVmRuntime.mockResolvedValue({
      available: true,
      backend: 'orbstack',
      vmName: 'orbstack',
      version: '1',
      state: 'running',
      installHint: ''
    })
    mocks.probeTcpProxyEndpoint.mockResolvedValue({ reachable: true, latencyMs: 1 })
    mocks.probeShieldExit.mockResolvedValue(exitInfo)
    mocks.checkSystemDns.mockResolvedValue({ id: 'dns', status: 'ok', summary: '' })
    mocks.checkGlobalIpv6.mockReturnValue({ id: 'ipv6', status: 'ok', summary: '' })
    mocks.network.start.mockResolvedValue(undefined)
    mocks.withProbeProxyListener.mockImplementation(
      async (_upstream: unknown, run: (endpoint: string) => Promise<unknown>) =>
        run('http://tavro-executor:secret@127.0.0.1:43123')
    )
    mocks.probeSandboxEgress.mockResolvedValue({ ok: true })

    const ok = await runShieldHealthProbe(userDataDir, {
      settings,
      agent: 'claude',
      accountKey: 'default',
      forceRefresh: true
    })
    expect(ok.killSwitchReady).toBe(true)
    expect(ok.lastBlockedReason).toBeUndefined()

    mocks.probeSandboxEgress.mockResolvedValue({ ok: false, reason: 'DNS 查询超时' })
    const broken = await runShieldHealthProbe(userDataDir, {
      settings,
      agent: 'claude',
      accountKey: 'default',
      forceRefresh: true
    })
    expect(broken.killSwitchReady).toBe(false)
    expect(broken.lastBlockedReason).toBe('DNS 查询超时')
  } finally {
    await rm(userDataDir, { recursive: true, force: true })
  }
})

it('fails closed when the managed proxy is unavailable during the sandbox egress check', async () => {
  const userDataDir = await mkdtemp(join(tmpdir(), 'shield-health-'))
  try {
    await seedProfile(userDataDir)
    mocks.probeShieldVmRuntime.mockResolvedValue({
      available: true,
      backend: 'orbstack',
      vmName: 'orbstack',
      version: '1',
      state: 'running',
      installHint: ''
    })
    mocks.probeTcpProxyEndpoint.mockResolvedValue({ reachable: true, latencyMs: 1 })
    mocks.probeShieldExit.mockResolvedValue(exitInfo)
    mocks.checkSystemDns.mockResolvedValue({ id: 'dns', status: 'ok', summary: '' })
    mocks.checkGlobalIpv6.mockReturnValue({ id: 'ipv6', status: 'ok', summary: '' })
    mocks.network.start.mockRejectedValue(new Error('proxy unavailable'))
    mocks.withProbeProxyListener.mockImplementation(
      async (_upstream: unknown, run: (endpoint: string) => Promise<unknown>) =>
        run('http://tavro-executor:secret@127.0.0.1:43123')
    )

    const snapshot = await runShieldHealthProbe(userDataDir, {
      settings,
      agent: 'claude',
      accountKey: 'default',
      forceRefresh: true
    })
    expect(snapshot.killSwitchReady).toBe(false)
    expect(snapshot.lastBlockedReason).toBe('proxy unavailable')
  } finally {
    await rm(userDataDir, { recursive: true, force: true })
  }
})
