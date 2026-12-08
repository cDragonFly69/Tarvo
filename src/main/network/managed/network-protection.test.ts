import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test, vi } from 'vitest'
import { resolveProviderChildEnv } from '../../provider-process/provider-process-launch'
import { assertClaudeSettingsUseProtectedProxy } from './claude-network-environment'
import { NetworkService } from './network-service'
import { hostMatches, privateLanHost, validateNetworkSettings } from './network-policy'
import { managedProxyEnvironment } from './proxy-environment'
import { managedExecutorLaunch } from './managed-executor-launch'

test('protected executor launch seals inherited aliases after launch overrides and deletions', () => {
  vi.stubEnv('hTtPs_PrOxY', 'http://inherited.invalid:1000')
  try {
    const launch = {
      command: 'codex',
      args: ['app-server'],
      env: { HTTPS_PROXY: 'http://overlay.invalid:2000', no_proxy: '*', OPENAI_API_KEY: 'fixture' },
      envToDelete: ['HTTPS_PROXY', 'OPENAI_API_KEY']
    }
    const protectedLaunch = managedExecutorLaunch(launch, 'http://127.0.0.1:7300')
    const environment = resolveProviderChildEnv(protectedLaunch, process.env)
    expect(environment.HTTPS_PROXY).toBe('http://127.0.0.1:7300')
    expect(environment.no_proxy).toBe('localhost,127.0.0.1,::1')
    expect(environment).not.toHaveProperty('hTtPs_PrOxY')
    expect(environment).not.toHaveProperty('OPENAI_API_KEY')
    expect(launch.env.no_proxy).toBe('*')
  } finally {
    vi.unstubAllEnvs()
  }
})

test('blocked IPv6 destinations cannot bypass policy with an equivalent address spelling', () => {
  const settings = validateNetworkSettings({
    strictProxy: false,
    proxyUrl: '',
    blockedHosts: ['2001:0DB8:0000:0000:0000:0000:0000:0001', '192.0.2.1'],
    claudeProxy: { mode: 'inherit', url: '' }
  })
  expect(settings.blockedHosts).toEqual(['2001:db8::1', '192.0.2.1'])
  expect(hostMatches('[2001:db8:0:0::1]', settings.blockedHosts)).toBe(true)
  expect(hostMatches('::ffff:192.0.2.1', settings.blockedHosts)).toBe(true)
  expect(hostMatches('2001:db8::2', settings.blockedHosts)).toBe(false)
})

test('strict protection persists only explicit IP routes and takes effect after reopening', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'tavro-managed-network-'))
  const path = join(directory, 'network.json')
  const network = new NetworkService(path)
  try {
    const defaults = network.settingsSnapshot()
    const settings = {
      ...defaults.settings,
      strictProxy: true,
      proxyUrl: 'http://127.0.0.1:7100',
      claudeProxy: { mode: 'proxy' as const, url: 'http://[::1]:7200' }
    }
    await expect(
      network.saveSettings({
        revision: 0,
        settings: { ...settings, proxyUrl: 'http://proxy.invalid' }
      })
    ).rejects.toThrow('numeric proxy IP address')
    await expect(
      network.saveSettings({
        revision: 0,
        settings: { ...settings, claudeProxy: { mode: 'direct', url: '' } }
      })
    ).rejects.toThrow('requires an enabled Claude proxy')
    const saved = await network.saveSettings({ revision: 0, settings })
    expect(saved.protectionActive).toBe(false)
    await expect(network.saveSettings({ revision: 0, settings })).rejects.toThrow('Reload')
    const reopened = new NetworkService(path)
    expect(reopened.settingsSnapshot()).toEqual({ settings, revision: 1, protectionActive: true })
    await reopened.close()
  } finally {
    await network.close()
    await rm(directory, { recursive: true, force: true })
  }
})

test('Claude launch drops inherited proxy aliases and rejects account or project proxy overrides', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'tavro-managed-claude-'))
  try {
    const home = join(directory, 'home')
    const cwd = join(directory, 'project')
    const config = join(home, '.claude')
    await Promise.all([
      mkdir(config, { recursive: true }),
      mkdir(join(cwd, '.claude'), { recursive: true })
    ])
    const parent = {
      HOME: home,
      CLAUDE_CONFIG_DIR: config,
      hTtPs_ProXy: 'http://old.invalid',
      no_proxy: '*'
    }
    const managed = managedProxyEnvironment(parent, 'http://127.0.0.1:7833')
    expect(managed).toMatchObject({
      HTTP_PROXY: 'http://127.0.0.1:7833',
      https_proxy: 'http://127.0.0.1:7833',
      no_proxy: 'localhost,127.0.0.1,::1',
      CLAUDE_CONFIG_DIR: config
    })
    expect(managed).not.toHaveProperty('hTtPs_ProXy')
    expect(parent.no_proxy).toBe('*')
    const projectSettings = join(cwd, '.claude', 'settings.local.json')
    await writeFile(projectSettings, '{"env":{"No_PrOxY":"*"}}')
    await expect(assertClaudeSettingsUseProtectedProxy(managed, { cwd })).rejects.toThrow(
      'proxy override'
    )
    await rm(projectSettings)
    await writeFile(join(config, 'settings.json'), '{"env":{"ANTHROPIC_MODEL":"claude"}}')
    await expect(assertClaudeSettingsUseProtectedProxy(managed, { cwd })).resolves.toBeUndefined()
    await expect(
      assertClaudeSettingsUseProtectedProxy(managed, {
        cwd,
        args: ['--settings={"env":{"https_proxy":"http://override.invalid"}}']
      })
    ).rejects.toThrow('proxy override')
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})

test('auto Claude leak protection allows blank override, bypasses private LAN, and fails closed without upstream proxy', async () => {
  expect(privateLanHost('192.168.0.103')).toBe(true)
  expect(privateLanHost('10.0.0.5')).toBe(true)
  expect(privateLanHost('172.16.1.2')).toBe(true)
  expect(privateLanHost('18.176.127.152')).toBe(false)
  expect(privateLanHost('api.anthropic.com')).toBe(false)

  const validated = validateNetworkSettings({
    strictProxy: false,
    proxyUrl: '',
    blockedHosts: [],
    claudeProxy: { mode: 'auto', url: '' }
  })
  expect(validated.claudeProxy).toEqual({ mode: 'auto', url: '' })

  const directory = await mkdtemp(join(tmpdir(), 'tavro-managed-auto-'))
  const network = new NetworkService(join(directory, 'network.json'))
  try {
    await network.start()
    expect(network.proxyFor('claude', '192.168.0.103')).toBeUndefined()
    expect(network.proxyFor('claude', '127.0.0.1')).toBeUndefined()
  } finally {
    await network.close()
    await rm(directory, { recursive: true, force: true })
  }
})
