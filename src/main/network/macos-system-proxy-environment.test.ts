import { describe, expect, it } from 'vitest'
import { withAgentSystemProxyEnvironment } from './agent-system-proxy-environment'
import { parseMacosSystemProxyEnvironment } from './macos-system-proxy-environment'

function systemProxy(extra = ''): string {
  return `<dictionary> {
  HTTPEnable : 1
  HTTPProxy : 127.0.0.1
  HTTPPort : 8123
  HTTPSEnable : 1
  HTTPSProxy : 127.0.0.1
  HTTPSPort : 8123
  ${extra}
}`
}

describe('macOS CLI proxy policy', () => {
  it('maps fixed proxies without widening exact bypass rules or flattening PAC and scopes', () => {
    expect(
      parseMacosSystemProxyEnvironment(
        systemProxy(`ExceptionsList : <array> {
    0 : localhost
    1 : 192.168.1.2
    2 : *.local
  }`)
      )
    ).toEqual({
      kind: 'environment',
      omittedBypassRules: 0,
      env: {
        HTTP_PROXY: 'http://127.0.0.1:8123',
        http_proxy: 'http://127.0.0.1:8123',
        HTTPS_PROXY: 'http://127.0.0.1:8123',
        https_proxy: 'http://127.0.0.1:8123',
        NO_PROXY: '192.168.1.2,.local',
        no_proxy: '192.168.1.2,.local'
      }
    })
    for (const entry of ['api.example.com', '*example.com', '10.*']) {
      expect(
        parseMacosSystemProxyEnvironment(
          systemProxy(`ExceptionsList : <array> {
    0 : ${entry}
  }`)
        )
      ).toEqual({
        kind: 'environment',
        omittedBypassRules: 1,
        env: {
          HTTP_PROXY: 'http://127.0.0.1:8123',
          http_proxy: 'http://127.0.0.1:8123',
          HTTPS_PROXY: 'http://127.0.0.1:8123',
          https_proxy: 'http://127.0.0.1:8123',
          NO_PROXY: '',
          no_proxy: ''
        }
      })
    }
    expect(parseMacosSystemProxyEnvironment(systemProxy('ProxyAutoConfigEnable : 1'))).toEqual({
      kind: 'unsupported',
      reason: 'pac'
    })
    expect(
      parseMacosSystemProxyEnvironment(systemProxy('__SCOPED__ : <dictionary> {\n  }'))
    ).toEqual({
      kind: 'unsupported',
      reason: 'scoped'
    })
    expect(
      parseMacosSystemProxyEnvironment(systemProxy('ExcludeSimpleHostnames : 1'))
    ).toMatchObject({
      kind: 'environment',
      omittedBypassRules: 1
    })
  })

  it('discovers a pure SOCKS5 system proxy without HTTP or HTTPS proxy settings', () => {
    const socksOnly = `<dictionary> {
  SOCKSEnable : 1
  SOCKSProxy : 127.0.0.1
  SOCKSPort : 7890
}`
    expect(parseMacosSystemProxyEnvironment(socksOnly)).toEqual({
      kind: 'environment',
      omittedBypassRules: 0,
      env: {
        ALL_PROXY: 'socks5://127.0.0.1:7890',
        all_proxy: 'socks5://127.0.0.1:7890',
        NO_PROXY: '',
        no_proxy: ''
      }
    })
    expect(
      parseMacosSystemProxyEnvironment(`<dictionary> {
  SOCKSEnable : 1
  SOCKSProxy : 127.0.0.1
}`)
    ).toEqual({ kind: 'unsupported', reason: 'invalid' })
  })

  it('preserves every explicit proxy spelling and empty override before reading system policy', async () => {
    const unexpectedRead = async (): Promise<never> => {
      throw new Error('System policy must not be read')
    }
    for (const name of ['HTTPS_PROXY', 'https_proxy', 'Http_Proxy', 'ALL_PROXY']) {
      for (const value of ['', 'http://explicit.example:8888']) {
        const env = { PATH: '/bin', [name]: value }
        expect(
          await withAgentSystemProxyEnvironment('antigravity', env, {
            platform: 'darwin',
            inheritedEnv: {},
            read: unexpectedRead
          })
        ).toEqual(env)
        expect(
          await withAgentSystemProxyEnvironment(
            'antigravity',
            { PATH: '/bin' },
            {
              platform: 'darwin',
              inheritedEnv: { [name]: value },
              read: unexpectedRead
            }
          )
        ).toEqual({ PATH: '/bin' })
      }
    }
    for (const platform of ['win32', 'linux'] as const) {
      expect(
        await withAgentSystemProxyEnvironment(
          'antigravity',
          {},
          {
            platform,
            inheritedEnv: {},
            read: unexpectedRead
          }
        )
      ).toEqual({})
    }
  })

  it('inherits fixed proxy URLs without replacing explicit bypass-only variables', async () => {
    const original = { PATH: '/bin', NO_PROXY: 'corp.internal' }
    const read = async () => parseMacosSystemProxyEnvironment(systemProxy())
    expect(
      await withAgentSystemProxyEnvironment('antigravity', original, {
        platform: 'darwin',
        inheritedEnv: {},
        read
      })
    ).toEqual({
      PATH: '/bin',
      HTTP_PROXY: 'http://127.0.0.1:8123',
      http_proxy: 'http://127.0.0.1:8123',
      HTTPS_PROXY: 'http://127.0.0.1:8123',
      https_proxy: 'http://127.0.0.1:8123',
      NO_PROXY: 'corp.internal',
      no_proxy: 'corp.internal'
    })
    expect(
      await withAgentSystemProxyEnvironment(
        'antigravity',
        { PATH: '/bin', no_proxy: '' },
        { platform: 'darwin', inheritedEnv: { NO_PROXY: 'old.internal' }, read }
      )
    ).toEqual({
      PATH: '/bin',
      HTTP_PROXY: 'http://127.0.0.1:8123',
      http_proxy: 'http://127.0.0.1:8123',
      HTTPS_PROXY: 'http://127.0.0.1:8123',
      https_proxy: 'http://127.0.0.1:8123',
      NO_PROXY: '',
      no_proxy: ''
    })
    expect(original).toEqual({ PATH: '/bin', NO_PROXY: 'corp.internal' })
  })

  it('applies host policy to an agy terminal login without passing it to other commands', async () => {
    const read = async () => parseMacosSystemProxyEnvironment(systemProxy())
    const options = { platform: 'darwin', inheritedEnv: { no_proxy: 'localhost' }, read } as const
    const command = '"/Applications/Command Line Tools/agy" acp --login'
    expect(
      await withAgentSystemProxyEnvironment(undefined, {}, { ...options, command })
    ).toMatchObject({
      HTTPS_PROXY: 'http://127.0.0.1:8123',
      NO_PROXY: 'localhost',
      no_proxy: 'localhost'
    })
    expect(await withAgentSystemProxyEnvironment('codex', {}, { ...options, command })).toEqual({})
    expect(
      await withAgentSystemProxyEnvironment(undefined, {}, { ...options, command: 'echo agy' })
    ).toEqual({})
  })

  it('uses fixed system proxies with a count-only explanation for omitted bypass rules', async () => {
    const warnings: string[] = []
    const env = await withAgentSystemProxyEnvironment(
      'antigravity',
      { PATH: '/bin' },
      {
        platform: 'darwin',
        inheritedEnv: {},
        read: async () =>
          parseMacosSystemProxyEnvironment(
            systemProxy(`ExceptionsList : <array> {
    0 : secret.internal.example
  }`)
          ),
        warn: (message) => warnings.push(message)
      }
    )
    expect(env).toEqual({
      PATH: '/bin',
      HTTP_PROXY: 'http://127.0.0.1:8123',
      http_proxy: 'http://127.0.0.1:8123',
      HTTPS_PROXY: 'http://127.0.0.1:8123',
      https_proxy: 'http://127.0.0.1:8123',
      NO_PROXY: '',
      no_proxy: ''
    })
    expect(warnings).toEqual([
      '[antigravity] System fixed proxy applied; 1 bypass rules cannot be represented exactly by CLI NO_PROXY and were omitted. Those targets use the proxy.'
    ])
  })
})
