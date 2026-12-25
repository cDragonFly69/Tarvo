import { describe, it, expect } from 'vitest'
import { TAVRO_DSH_CC_SWITCH_API_KEY_ENV } from '../../../dsh/dsh-cc-switch-launch-env'
import { scrubShieldEnvironment, normalizeShieldTimezone } from '../shield-environment-scrubber'

describe('shield-environment-scrubber', () => {
  it('retains whitelisted keys, strips sensitive personal env vars, and sets clean locale', () => {
    const clean = scrubShieldEnvironment(
      {
        PATH: '/usr/bin:/bin',
        HOME: '/Users/alice',
        CLAUDE_CONFIG_DIR: '/tmp/claude-profile',
        TAVRO_SPAWN_TOKEN: 'seal-token',
        AWS_SECRET_ACCESS_KEY: 'super-secret',
        GITHUB_TOKEN: 'ghp_secret',
        SSH_AUTH_SOCK: '/tmp/ssh.sock',
        HISTFILE: '/Users/alice/.zsh_history',
        LANG: 'zh_CN.UTF-8',
        LC_ALL: 'C'
      },
      {
        provider: 'claude',
        endpoint: 'http://127.0.0.1:43123',
        timezone: 'America/Los_Angeles'
      }
    )

    expect(clean.PATH).toBe('/usr/bin:/bin')
    expect(clean.HOME).toBe('/Users/alice')
    expect(clean.CLAUDE_CONFIG_DIR).toBe('/tmp/claude-profile')
    expect(clean.TAVRO_SPAWN_TOKEN).toBe('seal-token')
    expect(clean.AWS_SECRET_ACCESS_KEY).toBeUndefined()
    expect(clean.GITHUB_TOKEN).toBeUndefined()
    expect(clean.SSH_AUTH_SOCK).toBeUndefined()
    expect(clean.HISTFILE).toBeUndefined()
    expect(clean.LANG).toBe('en_US.UTF-8')
    expect(clean.LC_ALL).toBe('en_US.UTF-8')
    expect(clean.TZ).toBe('America/Los_Angeles')
    expect(clean.HTTP_PROXY).toBe('http://127.0.0.1:43123')
    expect(clean.HTTPS_PROXY).toBe('http://127.0.0.1:43123')
    expect(clean.NO_PROXY).toBe('127.0.0.1,localhost,::1')
  })

  it('supports DeepSeek (dsh), Codex, and Antigravity provider keys and valid timezones', () => {
    const dsh = scrubShieldEnvironment(
      { PATH: '/usr/bin', DEEPSEEK_API_KEY: 'ds-key', DSH_HOME: '/tmp/dsh', UNRELATED: '1' },
      { provider: 'dsh', timezone: 'Asia/Tokyo' }
    )
    expect(dsh.DEEPSEEK_API_KEY).toBe('ds-key')
    expect(dsh.DSH_HOME).toBe('/tmp/dsh')
    expect(dsh.UNRELATED).toBeUndefined()
    expect(dsh.CC_SWITCH_DSH_NB_DS).toBeUndefined()
    const switched = scrubShieldEnvironment(
      {
        CC_SWITCH_DSH_NB_DS: 'fixture-dsh-secret-value',
        [TAVRO_DSH_CC_SWITCH_API_KEY_ENV]: 'fixture-dsh-internal-key',
        TAVRO_USER_API_KEY: 'must-be-stripped',
        OTHER_SECRET: 'nope'
      },
      { provider: 'dsh' }
    )
    expect(switched.CC_SWITCH_DSH_NB_DS).toBe('fixture-dsh-secret-value')
    expect(switched[TAVRO_DSH_CC_SWITCH_API_KEY_ENV]).toBe('fixture-dsh-internal-key')
    expect(switched.TAVRO_USER_API_KEY).toBeUndefined()
    expect(switched.OTHER_SECRET).toBeUndefined()
    const custom = scrubShieldEnvironment(
      { NBAPI_API_KEY: 'nb-key', PATH: '/usr/bin' },
      { provider: 'dsh' }
    )
    expect(custom.NBAPI_API_KEY).toBeUndefined()
    const allowed = scrubShieldEnvironment(
      { NBAPI_API_KEY: 'nb-key', PATH: '/usr/bin', NODE_OPTIONS: '--require /tmp/x.js' },
      { provider: 'dsh', extraAllowedEnvKeys: ['NBAPI_API_KEY'] }
    )
    expect(allowed.NBAPI_API_KEY).toBe('nb-key')
    expect(allowed.NODE_OPTIONS).toBeUndefined()
    const claude = scrubShieldEnvironment(
      {
        CC_SWITCH_DSH_NB_DS: 'fixture-dsh-secret-value',
        [TAVRO_DSH_CC_SWITCH_API_KEY_ENV]: 'fixture-dsh-internal-key'
      },
      { provider: 'claude' }
    )
    expect(claude.CC_SWITCH_DSH_NB_DS).toBeUndefined()
    expect(claude[TAVRO_DSH_CC_SWITCH_API_KEY_ENV]).toBeUndefined()
    expect(dsh.TZ).toBe('Asia/Tokyo')

    const codex = scrubShieldEnvironment(
      { PATH: '/usr/bin', CODEX_HOME: '/tmp/codex', OPENAI_API_KEY: 'oa-key' },
      { provider: 'codex', timezone: 'America/Monterrey' }
    )
    expect(codex.CODEX_HOME).toBe('/tmp/codex')
    expect(codex.OPENAI_API_KEY).toBe('oa-key')
    expect(codex.TZ).toBe('America/Monterrey')

    expect(normalizeShieldTimezone('invalid tz; rm -rf /')).toBeUndefined()
  })

  it('preserves custom vars when scrubEnvironment is false while aligning TZ and proxy', () => {
    const env = scrubShieldEnvironment(
      { PATH: '/usr/bin', CUSTOM_VAR: 'keep-me' },
      { scrubEnvironment: false, timezone: 'Europe/London', endpoint: 'http://127.0.0.1:9999' }
    )
    expect(env.CUSTOM_VAR).toBe('keep-me')
    expect(env.TZ).toBe('Europe/London')
    expect(env.HTTPS_PROXY).toBe('http://127.0.0.1:9999')
  })
})
