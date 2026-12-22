import { image, shieldDockerfile } from '../vm/shield-vm-runtime-probe'
import { expect, it, vi, afterEach } from 'vitest'
import { shieldPty } from '../shield-context'
import { withShieldLaunch, type ShieldRequest } from '../shield-launch'
import { TavroShieldBlockedError } from '../shield-types'
import * as vm from '../vm/shield-vm-orchestrator'
import * as exit from '../shield-exit-probe'
import * as guard from '../shield-kill-switch'

const node = {
  id: 'a',
  host: '127.0.0.1',
  port: 8080,
  protocol: 'http' as const,
  username: '',
  password: ''
}
const request: ShieldRequest = {
  provider: 'codex',
  policy: {
    tier: 'privacy-shield',
    isolationTier: 'vm-isolation',
    vmProfile: '/account',
    allowedWorkspacePaths: ['/project'],
    allowedLoopbackPorts: [],
    driftGuardEnabled: false,
    killSwitchEnabled: false
  },
  route: {
    accountId: 'a',
    accounts: [{ id: 'a' }],
    config: {
      version: 1,
      defaultServer: node,
      nodes: [node],
      overrides: {},
      proxyDnsViaSocks: false
    }
  }
}
const payload = '; touch /tmp/never $(id)'
const start = (path = '/project') =>
  withShieldLaunch(
    request,
    (_, run) => run('http://127.0.0.1:9999'),
    async () => shieldPty('/bin/codex', [payload, path], { SECRET: 'hidden' })
  )
afterEach(() => {
  vi.restoreAllMocks()
})
it('fails closed before launch when unavailable', async () => {
  vi.spyOn(vm, 'ensureShieldVmReady').mockRejectedValue(
    new TavroShieldBlockedError('SHIELD_VM_UNAVAILABLE')
  )
  await expect(start()).rejects.toMatchObject({
    name: 'TavroShieldBlockedError',
    code: 'SHIELD_VM_UNAVAILABLE'
  })
})
it('forces kill switch, drift guard, and parameterized exec', async () => {
  vi.spyOn(vm, 'ensureShieldVmReady').mockResolvedValue('unix:///local')
  vi.spyOn(guard, 'assertProxyReadyForLaunch')
    .mockRejectedValueOnce(new TavroShieldBlockedError('SHIELD_PROXY_UNREACHABLE'))
    .mockResolvedValue(undefined)
  await expect(start()).rejects.toMatchObject({ code: 'SHIELD_PROXY_UNREACHABLE' })
  const current = { timezone: 'UTC', country: 'US', ip: '192.0.2.1', asn: 'AS1234', org: 'test' }
  const health = {
    dns: { id: 'dns', status: 'ok', summary: 'DNS' },
    ipv6: { id: 'ipv6', status: 'ok', summary: 'IPv6' }
  } as const
  vi.spyOn(exit, 'probeShieldExit')
    .mockResolvedValueOnce({
      ...health,
      ...exit.checkExitDrift({ ...current, country: 'JP' }, current)
    })
    .mockResolvedValue({ ...health, ...exit.checkExitDrift(undefined, current) })
  await expect(start()).rejects.toMatchObject({ code: 'SHIELD_EXIT_DRIFT' })
  const name = 'tavro-12345678-1234-1234-1234-123456789abc'
  vi.spyOn(vm, 'withShieldVm').mockImplementation(async (host, profile, launch, run) =>
    run({ ...launch, vm: { host, profile, name, workspace: '/project' } })
  )
  const cmd = await start()
  expect(cmd.file).toBe('docker')
  expect(cmd.args).toEqual([
    '--host',
    'unix:///local',
    'exec',
    '-it',
    '--',
    name,
    'codex',
    payload,
    '/workspace'
  ])
  expect(cmd.env.SECRET).toBeUndefined()
  for (const path of [
    '/project-evil',
    '/project/../outside',
    '--cwd=/project-evil',
    '/Users/private/secret'
  ]) {
    await expect(start(path)).rejects.toBeInstanceOf(TavroShieldBlockedError)
  }
  expect((await start('--cwd=/project/src')).args.at(-1)).toBe('--cwd=/workspace/src')
})

it('checks the trusted IP when a binding has no measured ASN', () => {
  const pinned = { ip: '192.0.2.1', country: 'JP', asn: 'AS0', org: '' }
  const measured = { ...pinned, asn: 'AS123' }
  expect(exit.checkExitDrift(pinned, measured).ok).toBe(true)
  expect(exit.checkExitDrift(pinned, { ...measured, ip: '192.0.2.2' }).ok).toBe(false)
})

it('pins the VM toolchain', () => {
  expect(image).toBe('tavro-shield:3.5.0')
  expect(shieldDockerfile).toContain('FROM node:24.14.0-bookworm')
  expect(shieldDockerfile).toContain('sing-box:v1.12.12')
  expect(shieldDockerfile).toContain('@openai/codex@0.110.0 @anthropic-ai/claude-code@2.1.63')
  expect(shieldDockerfile).not.toContain('latest')
})
