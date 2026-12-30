import { expect, test, vi } from 'vitest'
import { CAPTURE_PROXY_NO_PROXY } from '../../../shared/network/network-proxy'

const state = vi.hoisted<{
  endpoints: Map<string, string>
  protectedClaude?: string
  protectedExecutor?: () => string | undefined
}>(() => ({
  endpoints: new Map<string, string>()
}))

vi.mock('./network-desktop', () => ({
  captureProxyEndpoint: (channel: string) => state.endpoints.get(channel),
  protectedProxyEndpoint: () => state.protectedExecutor?.(),
  managedClaudeProxy: () =>
    state.protectedClaude ? { endpoint: state.protectedClaude, strict: true } : undefined,
  getManagedNetworkIfConfigured: () => undefined
}))

import { structuredAgentLaunchEnv } from '../../runtime/agent-session/environment/structured-agent-launch-env'
import { createProviderSpawnSpec } from '../../provider-process/provider-process-supervisor'
import {
  applyCaptureProxyToLaunch,
  captureProxyEnvironmentForChannel
} from './capture-proxy-environment'

const CODEX_CAPTURE_URL = 'http://tavro-codex:local-secret@127.0.0.1:43111'

test('capture NO_PROXY bypasses loopback and private LAN ranges', () => {
  for (const range of [
    '127.0.0.1',
    '::1',
    '10.0.0.0/8',
    '172.16.0.0/12',
    '192.168.0.0/16',
    '169.254.0.0/16',
    '*.local'
  ]) {
    expect(CAPTURE_PROXY_NO_PROXY.split(',')).toContain(range)
  }
})

test('capture env replaces every proxy alias while keeping unrelated variables', () => {
  state.endpoints.set('codex', CODEX_CAPTURE_URL)
  try {
    const parent = {
      PATH: '/usr/bin',
      HTTPS_PROXY: 'http://old.invalid:1',
      HtTpS_Proxy: 'http://alias.invalid:2',
      NO_PROXY: '*'
    }
    const env = captureProxyEnvironmentForChannel(parent, 'codex')
    expect(env).toMatchObject({
      PATH: '/usr/bin',
      HTTP_PROXY: CODEX_CAPTURE_URL,
      HTTPS_PROXY: CODEX_CAPTURE_URL,
      ALL_PROXY: CODEX_CAPTURE_URL,
      NO_PROXY: CAPTURE_PROXY_NO_PROXY
    })
    expect(env).not.toHaveProperty('HtTpS_Proxy')
    expect(parent.HTTPS_PROXY).toBe('http://old.invalid:1')
  } finally {
    state.endpoints.clear()
  }
})

test('provider launch env is overlaid with the capture endpoint and cleans inherited aliases', () => {
  state.endpoints.set('deepseek', 'http://tavro-deepseek:local-secret@127.0.0.1:43112')
  try {
    const launch = applyCaptureProxyToLaunch(
      {
        command: 'dsh',
        args: ['--profile', 'acp'],
        env: { DSH_HOME: '/tmp/dsh', KEEP_ME: 'yes' },
        envToDelete: ['HTTP_PROXY', 'CLAUDE_CONFIG_DIR']
      },
      'deepseek',
      { HtTpS_Proxy: 'http://inherited.invalid:2', PATH: '/usr/bin' }
    )
    expect(launch.env).toMatchObject({
      DSH_HOME: '/tmp/dsh',
      KEEP_ME: 'yes',
      HTTP_PROXY: 'http://tavro-deepseek:local-secret@127.0.0.1:43112',
      HTTPS_PROXY: 'http://tavro-deepseek:local-secret@127.0.0.1:43112',
      NO_PROXY: CAPTURE_PROXY_NO_PROXY
    })
    expect(launch.envToDelete).toContain('CLAUDE_CONFIG_DIR')
    expect(launch.envToDelete).toContain('HtTpS_Proxy')
    expect(launch.envToDelete).not.toContain('HTTP_PROXY')
  } finally {
    state.endpoints.clear()
  }
})

test('explicit launch and account proxy overrides are preserved instead of being replaced', () => {
  state.endpoints.set('claude', CODEX_CAPTURE_URL)
  try {
    const explicitLaunch = {
      command: 'claude',
      args: [],
      env: { HTTPS_PROXY: 'http://account-launch.invalid:8080' }
    }
    expect(applyCaptureProxyToLaunch(explicitLaunch, 'claude', {})).toBe(explicitLaunch)
    const env = structuredAgentLaunchEnv(
      'claude',
      {},
      { HTTPS_PROXY: 'http://account-proxy.invalid:8080' }
    )
    expect(env.HTTPS_PROXY).toBe('http://account-proxy.invalid:8080')
    expect(env.ALL_PROXY).toBeUndefined()
    const agentEnv = structuredAgentLaunchEnv(
      'claude',
      { agentDefaultEnv: { claude: { HTTPS_PROXY: 'http://agent-default.invalid:8080' } } },
      {}
    )
    expect(agentEnv.HTTPS_PROXY).toBe('http://agent-default.invalid:8080')
    const captured = structuredAgentLaunchEnv('claude', {}, {})
    expect(captured.HTTPS_PROXY).toBe(CODEX_CAPTURE_URL)
  } finally {
    state.endpoints.clear()
  }
})

test('the SDK child keeps Claude protection even with a generic runtime and inherited proxy aliases', () => {
  const claude = 'http://127.0.0.1:43001'
  const executor = 'http://127.0.0.1:43002'
  state.protectedClaude = claude
  state.protectedExecutor = () => executor
  try {
    const { env } = createProviderSpawnSpec(
      { command: 'node', args: ['cli.js'], captureChannel: 'claude', envToDelete: ['HTTP_PROXY'] },
      { HTTPS_PROXY: claude, https_proxy: executor, HtTpS_PrOxY: executor, NO_PROXY: '*' },
      'win32'
    )
    expect(env).toMatchObject({
      HTTPS_PROXY: claude,
      https_proxy: claude,
      HTTP_PROXY: claude,
      ALL_PROXY: claude
    })
    expect(env.NO_PROXY).not.toContain('*')
    expect(env.HtTpS_PrOxY).toBeUndefined()
  } finally {
    state.protectedClaude = undefined
    state.protectedExecutor = undefined
  }
})

test('capture env is untouched when capture channels are unavailable', () => {
  const launch = { command: 'codex', args: [], env: { PATH: '/usr/bin' } }
  expect(applyCaptureProxyToLaunch(launch, 'codex', {})).toBe(launch)
  expect(captureProxyEnvironmentForChannel({ PATH: '/usr/bin' }, 'codex')).toBeUndefined()
})

test('propagates strict fail-closed error from protectedProxyEndpoint without falling back', () => {
  state.endpoints.set('codex', CODEX_CAPTURE_URL)
  state.protectedExecutor = () => {
    throw new Error('strict proxy endpoint unavailable')
  }
  try {
    expect(() =>
      applyCaptureProxyToLaunch({ command: 'codex', args: [], env: {} }, 'codex', {})
    ).toThrow('strict proxy endpoint unavailable')
  } finally {
    state.protectedExecutor = undefined
    state.endpoints.clear()
  }
})
