import { mkdtemp, mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const syncMock = vi.hoisted(() => vi.fn(async () => ({ copied: [], skipped: [] })))
const withSidecarMock = vi.hoisted(() => vi.fn())
const executeMock = vi.hoisted(() => vi.fn(async () => ''))

vi.mock('../vm/shield-vm-credential-sync', () => ({
  syncShieldVmCredentials: syncMock
}))
vi.mock('../vm/shield-vm-net-sidecar', () => ({
  agentProbe: '',
  withSidecar: withSidecarMock
}))
vi.mock('../vm/shield-vm-runtime-probe', () => ({
  hostEnv: {},
  dockerHost: () => 'unix:///local',
  execute: executeMock,
  image: 'image',
  probeShieldVmRuntime: vi.fn(),
  bootstrapShieldVm: vi.fn()
}))

const { withShieldVm } = await import('../vm/shield-vm-orchestrator')

describe('withShieldVm credential sync wiring', () => {
  beforeEach(() => {
    syncMock.mockClear()
    withSidecarMock.mockReset()
    executeMock.mockClear()
    withSidecarMock.mockImplementation(
      async (
        _host: string,
        _name: string,
        _hostname: string,
        _endpoint: string,
        _args: string[],
        run: () => Promise<unknown>
      ) => run()
    )
  })

  it('syncs the active account credentials into the isolation profile before running', async () => {
    const parent = join(process.cwd(), '.dravion')
    await mkdir(parent, { recursive: true })
    const root = await mkdtemp(join(parent, 'shield-wiring-'))
    const workspace = join(root, 'ws')
    const profile = join(root, 'profile')
    await mkdir(workspace, { recursive: true })
    await mkdir(profile, { recursive: true })
    await writeFile(
      join(profile, 'vm-identity.json'),
      JSON.stringify({ hostname: 'dev-abc123', machineId: 'a'.repeat(32) })
    )
    await writeFile(join(profile, 'machine-id'), `${'a'.repeat(32)}\n`)
    const launch = {
      provider: 'antigravity',
      endpoint: 'http://127.0.0.1:9999',
      timezone: 'UTC',
      credentialHome: '/Users/someone/.claude',
      policy: {
        tier: 'privacy-shield',
        allowedWorkspacePaths: [workspace],
        allowedLoopbackPorts: []
      }
    } as never
    await withShieldVm('unix:///local', profile, launch, async () => 'ok')
    expect(syncMock).toHaveBeenCalledWith('antigravity', profile, {
      sourceHome: '/Users/someone/.claude'
    })
    expect(withSidecarMock).toHaveBeenCalledTimes(1)
  })
})
