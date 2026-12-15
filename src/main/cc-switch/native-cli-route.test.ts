import { createHash } from 'node:crypto'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { claudeNativeRoute, readNativeCliRoute } from './native-cli-route'

describe('native worker CLI metadata', () => {
  const providers = [
    { id: 'account:system', name: 'Claude', current: true, models: [] },
    {
      id: 'ccs-api',
      name: 'Kernex',
      current: false,
      models: [],
      endpointFingerprint: createHash('sha256').update('https://example.test/v1').digest('hex')
    }
  ]
  it('resolves the launch alias at the configured endpoint, ahead of an unrelated subscription', () => {
    const options = { model: 'sonnet', effort: 'high' }
    const route = claudeNativeRoute(
      options,
      {
        env: {
          ANTHROPIC_BASE_URL: 'https://example.test/v1/',
          ANTHROPIC_DEFAULT_SONNET_MODEL: 'deepseek-v4-flash',
          ANTHROPIC_AUTH_TOKEN: 'private-value',
          CLAUDE_CODE_EFFORT_LEVEL: 'low'
        }
      },
      providers,
      {}
    )
    expect(route).toEqual({
      modelId: 'deepseek-v4-flash',
      providerLabel: 'Kernex',
      providerId: 'ccs-api',
      effort: 'high',
      source: 'native_api'
    })
    expect(options.model).toBe('sonnet')
  })
  it('keeps an unknown API off the official account and drops user info, path and query', () => {
    expect(
      claudeNativeRoute({ model: 'custom' }, {}, providers, {
        ANTHROPIC_BASE_URL: 'https://user:pass@native.test/private?secret=value'
      })
    ).toEqual({
      source: 'native_api',
      providerLabel: 'native.test',
      modelId: 'custom'
    })
    expect(claudeNativeRoute({ model: 'opus' }, {}, providers, {})).toBeUndefined()
  })
  it('does not guess a credential from the selected row when endpoints are shared', () => {
    const route = claudeNativeRoute(
      { model: 'sonnet' },
      {},
      [...providers, { ...providers[1]!, name: 'Other', id: 'other', current: true }],
      { ANTHROPIC_BASE_URL: 'https://example.test/v1' }
    )
    expect(route?.providerId).toBeUndefined()
    expect(route?.providerLabel).toBe('example.test')
  })
  it('reads the launched Codex account instead of its founding home and keeps explicit options', async () => {
    const path = await mkdtemp(join(tmpdir(), 'worker-codex-'))
    try {
      await writeFile(
        join(path, 'config.toml'),
        [
          'model_provider = "xsj-1000"',
          'model = "old"',
          'model_reasoning_effort = "low"',
          '[model_providers.xsj-1000]',
          'base_url = "https://api.example.test/v1"'
        ].join('\n')
      )
      const record = {
        provider: 'codex' as const,
        accountHome: { variable: 'CODEX_HOME', path: join(path, 'old-home') },
        launchedAccount: { fence: 2, accountHome: { variable: 'CODEX_HOME', path } },
        options: { model: 'gpt-6.3-astra', effort: 'max' }
      }
      expect(await readNativeCliRoute(record, providers)).toEqual({
        source: 'native_api',
        providerLabel: 'xsj-1000',
        modelId: 'gpt-6.3-astra',
        effort: 'max'
      })
      expect(await readNativeCliRoute({ ...record, options: undefined }, providers)).toMatchObject({
        modelId: 'old',
        effort: 'low'
      })
    } finally {
      await rm(path, { recursive: true, force: true })
    }
  })
})
