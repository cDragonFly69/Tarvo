import { expect, test, vi } from 'vitest'

const state = vi.hoisted(() => ({ endpoints: new Map<string, string>() }))

vi.mock('./network-desktop', () => ({
  captureProxyEndpoint: (channel: string) => state.endpoints.get(channel)
}))

import {
  applyCaptureProxyToLaunch,
  captureProxyEnvironmentForChannel
} from './capture-proxy-environment'

test('capture env replaces every proxy alias while keeping unrelated variables', () => {
  state.endpoints.set('codex', 'http://127.0.0.1:43111')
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
      HTTP_PROXY: 'http://127.0.0.1:43111',
      HTTPS_PROXY: 'http://127.0.0.1:43111',
      ALL_PROXY: 'http://127.0.0.1:43111',
      NO_PROXY: 'localhost,127.0.0.1,::1'
    })
    expect(env).not.toHaveProperty('HtTpS_Proxy')
    expect(env).not.toHaveProperty('old.invalid')
    expect(parent.HTTPS_PROXY).toBe('http://old.invalid:1')
  } finally {
    state.endpoints.clear()
  }
})

test('provider launch env is overlaid with the capture endpoint and cleans inherited aliases', () => {
  state.endpoints.set('deepseek', 'http://127.0.0.1:43112')
  try {
    const launch = applyCaptureProxyToLaunch(
      {
        command: 'dsh',
        args: ['--profile', 'acp'],
        env: {
          DSH_HOME: '/tmp/dsh',
          HTTPS_PROXY: 'http://stale.invalid:1',
          KEEP_ME: 'yes'
        },
        envToDelete: ['HTTP_PROXY', 'CLAUDE_CONFIG_DIR']
      },
      'deepseek',
      { HtTpS_Proxy: 'http://inherited.invalid:2', PATH: '/usr/bin' }
    )
    expect(launch.env).toMatchObject({
      DSH_HOME: '/tmp/dsh',
      KEEP_ME: 'yes',
      HTTP_PROXY: 'http://127.0.0.1:43112',
      HTTPS_PROXY: 'http://127.0.0.1:43112',
      NO_PROXY: 'localhost,127.0.0.1,::1'
    })
    expect(launch.env).not.toHaveProperty('stale.invalid')
    expect(launch.envToDelete).toContain('CLAUDE_CONFIG_DIR')
    expect(launch.envToDelete).toContain('HtTpS_Proxy')
    expect(launch.envToDelete).not.toContain('HTTP_PROXY')
  } finally {
    state.endpoints.clear()
  }
})

test('capture env is untouched when capture channels are unavailable', () => {
  const launch = { command: 'codex', args: [], env: { PATH: '/usr/bin' } }
  expect(applyCaptureProxyToLaunch(launch, 'codex', {})).toBe(launch)
  expect(captureProxyEnvironmentForChannel({ PATH: '/usr/bin' }, 'codex')).toBeUndefined()
})
