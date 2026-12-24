import { image, imageRecipe, shieldDockerfile } from '../vm/shield-vm-runtime-probe'
import { expect, it, vi, afterEach } from 'vitest'
import { shieldPty } from '../shield-context'
import { withShieldLaunch, type ShieldRequest } from '../shield-launch'
import { TavroShieldBlockedError } from '../shield-types'
import * as vm from '../vm/shield-vm-orchestrator'
import * as exit from '../shield-exit-probe'
import * as guard from '../shield-kill-switch'
import {
  getShieldVmSetupProgress,
  resetShieldVmSetupStateForTests
} from '../vm/shield-vm-app-launch'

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
  resetShieldVmSetupStateForTests()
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
it('does not gate vm-isolation launch on the host resolver or host IPv6', async () => {
  const current = { timezone: 'UTC', country: 'US', ip: '192.0.2.1', asn: 'AS1234', org: 'test' }
  vi.spyOn(vm, 'ensureShieldVmReady').mockResolvedValue('unix:///local')
  vi.spyOn(guard, 'assertProxyReadyForLaunch').mockResolvedValue(undefined)
  vi.spyOn(exit, 'probeShieldExit').mockResolvedValue({
    ...exit.checkExitDrift(undefined, current),
    dns: { id: 'dns', status: 'warn', summary: '系统 DNS 仍指向路由器或运营商' },
    ipv6: { id: 'ipv6', status: 'warn', summary: '检测到 3 个公网 IPv6 地址' }
  })
  const name = 'tavro-12345678-1234-1234-1234-123456789abc'
  vi.spyOn(vm, 'withShieldVm').mockImplementation(async (host, profile, launch, run) =>
    run({ ...launch, vm: { host, profile, name, workspace: '/project' } })
  )
  await expect(start()).resolves.toMatchObject({ file: 'docker' })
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

it('wires send-triggered auto rebuild progress into the panel setup status', async () => {
  resetShieldVmSetupStateForTests()
  vi.spyOn(vm, 'ensureShieldVmReady').mockImplementation(async (deps) => {
    deps?.onProgress?.('检测到隔离运行环境需要更新，正在自动更新，请稍候…')
    expect(getShieldVmSetupProgress()).toMatchObject({
      active: true,
      step: 'configuring-isolation',
      stepIndex: 3,
      message: '正在自动更新隔离运行环境，请稍候…'
    })
    deps?.onSettled?.()
    expect(getShieldVmSetupProgress()).toMatchObject({ active: false, runId: 'idle' })
    return 'unix:///local'
  })
  vi.spyOn(guard, 'assertProxyReadyForLaunch').mockResolvedValue(undefined)
  await expect(start()).rejects.toBeInstanceOf(TavroShieldBlockedError)
  expect(getShieldVmSetupProgress().active).toBe(false)
})

it('settles a failed send-triggered rebuild with a plain-language status, never stuck active', async () => {
  resetShieldVmSetupStateForTests()
  vi.spyOn(vm, 'ensureShieldVmReady').mockImplementation(async (deps) => {
    deps?.onProgress?.('检测到隔离运行环境需要更新，正在自动更新，请稍候…')
    deps?.onSettled?.('自动更新隔离运行环境超时，请检查网络连接后点击重试。')
    throw new TavroShieldBlockedError('SHIELD_VM_UNAVAILABLE')
  })
  await expect(start()).rejects.toMatchObject({ code: 'SHIELD_VM_UNAVAILABLE' })
  const failed = getShieldVmSetupProgress()
  expect(failed).toMatchObject({ active: false, step: 'failed' })
  expect(failed.error).toBe('自动更新隔离运行环境失败，请稍候点击重试。')
  expect(failed.error).not.toMatch(/timeout|docker|trace/i)
})

it('stamps the recipe and installs the Linux Antigravity and Grok CLIs', () => {
  expect(shieldDockerfile).toContain(`LABEL tavro.shield.recipe="${imageRecipe}"`)
  expect(shieldDockerfile).toContain('AGY_ARCH=linux-arm; AGY_FILE=cli_linux_arm64.tar.gz')
  expect(shieldDockerfile).toContain('AGY_ARCH=linux-x64; AGY_FILE=cli_linux_x64.tar.gz')
  expect(shieldDockerfile).toContain('sha512sum -c -')
  expect(shieldDockerfile).toContain('/usr/local/bin/agy')
  expect(shieldDockerfile).toContain('@xai-official/grok-linux-')
  expect(shieldDockerfile).toContain('/usr/local/bin/grok')
})

it('maps host workspace and profile paths into container /workspace and /shield-profile', () => {
  const vmTarget = {
    workspace: '/Users/dragonfly/.tavro/bots/rust',
    profile:
      '/Users/dragonfly/Library/Application Support/Tavro/shield-profiles/antigravity/default'
  }
  expect(vm.mapHostPathToShieldContainer('/Users/dragonfly/.tavro/bots/rust', vmTarget)).toBe(
    '/workspace'
  )
  expect(vm.mapHostPathToShieldContainer('/Users/dragonfly/.tavro/bots/rust/src', vmTarget)).toBe(
    '/workspace/src'
  )
  expect(
    vm.mapHostPathToShieldContainer(
      '/Users/dragonfly/Library/Application Support/Tavro/shield-profiles/antigravity/default/cfg',
      vmTarget
    )
  ).toBe('/shield-profile/cfg')
  expect(vm.mapHostPathToShieldContainer('/unrelated/path', vmTarget)).toBe('/unrelated/path')
})

it('rewrites --gemini-dir to /shield-profile/.gemini and strips host-only --plugin-dir in VM exec', () => {
  const launch = {
    provider: 'grok' as const,
    endpoint: 'http://127.0.0.1:7890',
    timezone: 'UTC',
    policy: {
      isolationTier: 'vm-isolation' as const,
      tier: 'privacy-shield' as const,
      killSwitchEnabled: true,
      driftGuardEnabled: true,
      allowedWorkspacePaths: ['/Users/dragonfly/.tavro/bots/rust'],
      allowedLoopbackPorts: []
    },
    vm: {
      host: 'unix:///orbstack',
      name: 'tavro-11111111-1111-1111-1111-111111111111',
      workspace: '/Users/dragonfly/.tavro/bots/rust',
      profile: '/Users/dragonfly/Library/Application Support/Tavro/shield-profiles/grok/default'
    }
  }
  const grokCmd = vm.buildVmExecCommand(
    '/usr/local/bin/grok',
    [
      'agent',
      '--plugin-dir',
      '/Users/dragonfly/Library/Application Support/Tavro/visuals',
      '--plugin-dir',
      '/Users/dragonfly/.tavro/bots/rust/skills',
      'stdio'
    ],
    launch
  )
  expect(grokCmd.args).not.toContain('/Users/dragonfly/Library/Application Support/Tavro/visuals')
  expect(grokCmd.args).toContain('/workspace/skills')
  expect(grokCmd.args).toContain('stdio')

  const agyCmd = vm.buildVmExecCommand(
    '/usr/local/bin/agy',
    [
      '--gemini-dir',
      '/Users/dragonfly/Library/Application Support/Tavro/antigravity-agy-chat',
      '--app-data-dir',
      'antigravity-cli',
      'acp'
    ],
    { ...launch, provider: 'antigravity' }
  )
  const idx = agyCmd.args.indexOf('--gemini-dir')
  expect(idx).toBeGreaterThan(-1)
  expect(agyCmd.args[idx + 1]).toBe('/shield-profile/.gemini')
})
