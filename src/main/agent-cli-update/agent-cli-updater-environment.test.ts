import { describe, expect, it } from 'vitest'
import { sanitizeAgentCliUpdaterEnvironment } from './agent-cli-updater-environment'

describe('sanitizeAgentCliUpdaterEnvironment', () => {
  it('keeps proxy aliases and strips relay credentials and update-disable switches', () => {
    const env = sanitizeAgentCliUpdaterEnvironment({
      PATH: '/usr/bin',
      HTTP_PROXY: 'http://proxy.local:8080',
      https_proxy: 'http://lower.local:8081',
      ALL_PROXY: 'http://all.local:8082',
      NO_PROXY: 'registry.npmjs.org',
      no_proxy: 'registry.npmjs.org',
      ANTHROPIC_BASE_URL: 'https://relay.invalid',
      ANTHROPIC_AUTH_TOKEN: 'secret',
      ANTHROPIC_MODEL: 'relay-model',
      CLAUDE_CODE_USE_BEDROCK: '1',
      CLAUDE_CODE_OAUTH_TOKEN: 'secret',
      CLAUDE_CODE_HTTPS_PROXY: 'http://stale.invalid:9',
      CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
      DISABLE_AUTOUPDATER: '1',
      DISABLE_UPDATES: '1',
      DISABLE_UPGRADE_COMMAND: '1',
      OPENCODE_DISABLE_AUTOUPDATE: 'true',
      AGY_CLI_DISABLE_AUTO_UPDATE: 'true',
      GROK_DISABLE_AUTOUPDATER: '1',
      PI_SKIP_VERSION_CHECK: '1',
      KIMI_CODE_NO_AUTO_UPDATE: '1',
      KIMI_CLI_NO_AUTO_UPDATE: '1',
      OPENAI_BASE_URL: 'https://relay.invalid/v1',
      OPENAI_API_KEY: 'secret',
      TAVRO_CC_SWITCH_API_KEY: 'secret',
      CLAUDE_CONFIG_DIR: '/tmp/claude-config'
    })

    expect(env).toEqual({
      PATH: '/usr/bin',
      HTTP_PROXY: 'http://proxy.local:8080',
      https_proxy: 'http://lower.local:8081',
      ALL_PROXY: 'http://all.local:8082',
      NO_PROXY: 'registry.npmjs.org',
      no_proxy: 'registry.npmjs.org',
      CLAUDE_CODE_HTTPS_PROXY: 'http://stale.invalid:9',
      CLAUDE_CONFIG_DIR: '/tmp/claude-config'
    })
  })

  it('replaces every proxy spelling with the managed endpoint when one is given', () => {
    const env = sanitizeAgentCliUpdaterEnvironment(
      {
        PATH: '/usr/bin',
        HTTP_PROXY: 'http://old.invalid:1',
        hTtPs_PrOxY: 'http://alias.invalid:2',
        ALL_PROXY: 'socks5://stale.invalid:3',
        NO_PROXY: '*',
        ANTHROPIC_BASE_URL: 'https://relay.invalid',
        DISABLE_AUTOUPDATER: '1',
        CLAUDE_CODE_HTTPS_PROXY: 'http://stale.invalid:9',
        KEEP_ME: 'yes'
      },
      'http://127.0.0.1:59999'
    )

    expect(env).toEqual({
      PATH: '/usr/bin',
      KEEP_ME: 'yes',
      HTTP_PROXY: 'http://127.0.0.1:59999',
      HTTPS_PROXY: 'http://127.0.0.1:59999',
      ALL_PROXY: 'http://127.0.0.1:59999',
      http_proxy: 'http://127.0.0.1:59999',
      https_proxy: 'http://127.0.0.1:59999',
      all_proxy: 'http://127.0.0.1:59999',
      NO_PROXY: 'localhost,127.0.0.1,::1',
      no_proxy: 'localhost,127.0.0.1,::1',
      CLAUDE_CODE_HTTPS_PROXY: 'http://127.0.0.1:59999'
    })
  })
})
