import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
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
  it('ignores blank credentials, endpoints and model mappings', () => {
    expect(
      claudeNativeRoute(
        { model: 'sonnet', effort: 'high' },
        {
          env: {
            ANTHROPIC_BASE_URL: '   ',
            ANTHROPIC_API_KEY: '\t',
            ANTHROPIC_AUTH_TOKEN: ' ',
            ANTHROPIC_DEFAULT_SONNET_MODEL: '   '
          },
          apiKeyHelper: '  '
        },
        providers,
        { ANTHROPIC_AUTH_TOKEN: '  ' }
      )
    ).toBeUndefined()
  })
  it('does not treat an invalid non-empty model mapping as a configured API route', () => {
    expect(
      claudeNativeRoute(
        { model: 'sonnet' },
        { env: { ANTHROPIC_DEFAULT_SONNET_MODEL: 'bad://x' } },
        providers,
        {}
      )
    ).toBeUndefined()
  })
  it('ignores a blank Codex endpoint and falls back to the configured base URL', async () => {
    const path = await mkdtemp(join(tmpdir(), 'worker-codex-blank-'))
    try {
      const record = {
        provider: 'codex' as const,
        accountHome: { variable: 'CODEX_HOME', path },
        options: { model: 'gpt-6.3-astra' }
      }
      expect(
        await readNativeCliRoute(record, providers, { OPENAI_BASE_URL: '   ' })
      ).toBeUndefined()
      await writeFile(join(path, 'config.toml'), 'base_url = "https://api.example.test/v1"')
      expect(await readNativeCliRoute(record, providers, { OPENAI_BASE_URL: '   ' })).toMatchObject(
        {
          source: 'native_api',
          providerLabel: 'api.example.test',
          modelId: 'gpt-6.3-astra'
        }
      )
    } finally {
      await rm(path, { recursive: true, force: true })
    }
  })
  it('degrades to no route when the CLI configuration is corrupt or unreadable', async () => {
    const claudePath = await mkdtemp(join(tmpdir(), 'worker-claude-bad-'))
    const codexPath = await mkdtemp(join(tmpdir(), 'worker-codex-bad-'))
    try {
      const claude = {
        provider: 'claude' as const,
        accountHome: { variable: 'CLAUDE_CONFIG_DIR', path: claudePath },
        options: { model: 'sonnet' }
      }
      await writeFile(join(claudePath, 'settings.json'), '{not json')
      await expect(readNativeCliRoute(claude, providers)).resolves.toBeUndefined()
      await rm(join(claudePath, 'settings.json'))
      await mkdir(join(claudePath, 'settings.json'))
      await expect(readNativeCliRoute(claude, providers)).resolves.toBeUndefined()

      const codex = {
        provider: 'codex' as const,
        accountHome: { variable: 'CODEX_HOME', path: codexPath },
        options: { model: 'gpt-6.3-astra' }
      }
      await writeFile(join(codexPath, 'config.toml'), 'model = "one"\nmodel = "two"')
      await expect(readNativeCliRoute(codex, providers)).resolves.toBeUndefined()
    } finally {
      await rm(claudePath, { recursive: true, force: true })
      await rm(codexPath, { recursive: true, force: true })
    }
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
