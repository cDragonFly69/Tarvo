import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from 'vitest'
import SyncDatabase from '../sqlite/sync-database'
import {
  listCcSwitchProviders,
  resolveCcSwitchProvider,
  resolveCcSwitchCliProvider
} from './cc-switch-provider'
import { bindCcSwitchCliRoute, resolveBoundCcSwitchCliRoute } from './cc-switch-session-route'

test('CC Switch shares APIs across clients while preserving source identity, credentials and database bytes', async () => {
  const root = await mkdtemp(join(tmpdir(), 'tavro-cc-switch-'))
  const path = join(root, 'cc-switch.db')
  try {
    const database = new SyncDatabase(path)
    database.exec(`CREATE TABLE providers (
      id TEXT, app_type TEXT, name TEXT, is_current INTEGER, sort_index INTEGER,
      created_at INTEGER, settings_config TEXT, category TEXT, PRIMARY KEY(id, app_type)
    )`)
    const insert = database.prepare(
      'INSERT INTO providers(id, app_type, name, is_current, sort_index, created_at, settings_config) VALUES(?,?,?,?,?,?,?)'
    )
    insert.run(
      'same',
      'claude',
      'Claude API',
      0,
      2,
      2,
      JSON.stringify({
        env: {
          ANTHROPIC_BASE_URL: 'https://claude.synthetic.invalid/',
          ANTHROPIC_AUTH_TOKEN: 'fixture-claude-credential',
          ANTHROPIC_MODEL: 'fixture-claude-model'
        }
      })
    )
    insert.run(
      'same',
      'codex',
      'Codex API',
      1,
      1,
      1,
      JSON.stringify({
        auth: { OPENAI_API_KEY: 'fixture-codex-credential' },
        config:
          'model = "fixture-codex-model"\nmodel_provider = "synthetic-provider"\n[model_providers."synthetic-provider"] # route\nbase_url = "https://codex.synthetic.invalid/v1"\nwire_api = "responses"',
        modelCatalog: {
          models: [
            { id: 'fixture-codex-model', displayName: 'Fixture model', reasoningLevels: ['high'] },
            { model: 'gpt-5.5', displayName: 'Mapped official ID', reasoningLevels: ['high'] }
          ]
        }
      })
    )
    insert.run(
      'other',
      'codex',
      'Other API',
      0,
      2,
      3,
      JSON.stringify({
        auth: { OPENAI_API_KEY: 'other-credential' },
        config:
          'model = "other-model"\nbase_url = "https://another.synthetic.invalid"\nwire_api = "chat"'
      })
    )
    database.close()
    const original = await readFile(path)
    const claudeProviders = listCcSwitchProviders('claude', path)
    const codexProviders = listCcSwitchProviders('codex', path)
    const [claude] = claudeProviders
    const [codex, other] = codexProviders
    expect(claude?.id).toBe('ccs-55473fb248fe5ec05e352213ad97571efc2e78a555e427e59f263fb7d5d2e002')
    expect(codex?.id).toBe('ccs-961d3db5ceb4046cef3b7248106dde1f388bbc2b4924ac4c4564959ea017bc19')
    expect(claudeProviders.map(({ id }) => id)).toEqual([claude!.id, codex!.id, other!.id])
    expect(codexProviders.map(({ id }) => id)).toEqual([codex!.id, other!.id, claude!.id])
    expect(listCcSwitchProviders('claude', path, 'client').map(({ id }) => id)).toEqual([
      claude!.id
    ])
    expect(listCcSwitchProviders('codex', path, 'client').map(({ id }) => id)).toEqual([
      codex!.id,
      other!.id
    ])
    expect(claudeProviders.every(({ current }) => !current)).toBe(true)
    expect(codex).toMatchObject({ name: 'Codex API', current: true })
    expect(codex?.models).toContainEqual({
      id: 'fixture-codex-model',
      label: 'Fixture model',
      reasoningLevels: ['high'],
      reasoningConfigured: true,
      configured: true
    })
    expect(codex?.models.filter((model) => model.configured)).toEqual([
      {
        id: 'gpt-5.5',
        label: 'Mapped official ID',
        reasoningLevels: ['high'],
        reasoningConfigured: true,
        configured: true
      },
      {
        id: 'fixture-codex-model',
        label: 'Fixture model',
        reasoningLevels: ['high'],
        reasoningConfigured: true,
        configured: true
      }
    ])
    expect(other?.models.filter((model) => model.configured).map((model) => model.id)).toEqual([
      'other-model'
    ])
    expect(JSON.stringify([claudeProviders, codexProviders])).not.toMatch(
      /credential|synthetic\.invalid/
    )
    expect(
      resolveCcSwitchProvider(
        {
          app: 'codex',
          providerId: codex!.id,
          model: 'fixture-codex-model'
        },
        path
      )
    ).toMatchObject({
      key: 'fixture-codex-credential',
      model: 'fixture-codex-model',
      protocol: 'responses',
      baseURL: 'https://codex.synthetic.invalid/v1'
    })
    expect(
      resolveCcSwitchProvider(
        {
          app: 'codex',
          providerId: claude!.id,
          model: 'fixture-claude-model'
        },
        path
      )
    ).toMatchObject({
      app: 'codex',
      providerId: claude!.id,
      key: 'fixture-claude-credential',
      model: 'fixture-claude-model',
      protocol: 'anthropic',
      baseURL: 'https://claude.synthetic.invalid'
    })
    const crossClientRoute = {
      app: 'codex' as const,
      providerId: claude!.id,
      model: 'fixture-claude-model'
    }
    const crossClientBinding = bindCcSwitchCliRoute(crossClientRoute, path)
    expect(crossClientBinding.route).toEqual(crossClientRoute)
    expect(resolveBoundCcSwitchCliRoute(crossClientBinding, path)).toMatchObject({
      app: 'codex',
      providerId: claude!.id,
      model: 'fixture-claude-model',
      authentication: 'api',
      protocol: 'anthropic'
    })
    expect(
      resolveCcSwitchProvider(
        { app: 'claude', providerId: codex!.id, model: 'fixture-codex-model' },
        path
      )
    ).toMatchObject({
      app: 'claude',
      providerId: codex!.id,
      key: 'fixture-codex-credential',
      model: 'fixture-codex-model',
      protocol: 'responses',
      baseURL: 'https://codex.synthetic.invalid/v1'
    })
    for (const app of ['claude', 'codex'] as const) {
      expect(
        resolveCcSwitchProvider({ app, providerId: other!.id, model: 'other-model' }, path)
      ).toMatchObject({
        app,
        providerId: other!.id,
        key: 'other-credential',
        model: 'other-model',
        protocol: 'chat-completions',
        baseURL: 'https://another.synthetic.invalid'
      })
    }
    expect(
      resolveCcSwitchProvider(
        {
          app: 'codex',
          providerId: codex!.id,
          model: 'other-model'
        },
        path
      )
    ).toMatchObject({
      model: 'other-model',
      key: 'fixture-codex-credential',
      baseURL: 'https://codex.synthetic.invalid/v1'
    })
    expect(await readFile(path)).toEqual(original)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('official logins stay selectable without becoming API credentials and custom Claude models retain their names', async () => {
  const root = await mkdtemp(join(tmpdir(), 'tavro-cc-switch-official-'))
  const path = join(root, 'cc-switch.db')
  try {
    const database = new SyncDatabase(path)
    database.exec(`CREATE TABLE providers (
      id TEXT, app_type TEXT, name TEXT, is_current INTEGER, sort_index INTEGER,
      created_at INTEGER, settings_config TEXT, category TEXT, PRIMARY KEY(id, app_type)
    )`)
    const insert = database.prepare('INSERT INTO providers VALUES(?,?,?,?,?,?,?,?)')
    insert.run('official', 'claude', 'Claude Official', 1, 0, 1, '{"env":{}}', 'official')
    insert.run(
      'official',
      'codex',
      'OpenAI Official',
      0,
      0,
      1,
      '{"auth":{},"config":""}',
      'official'
    )
    insert.run(
      'custom',
      'claude',
      'Custom API',
      0,
      1,
      2,
      JSON.stringify({
        env: {
          ANTHROPIC_BASE_URL: 'https://models.synthetic.invalid',
          ANTHROPIC_AUTH_TOKEN: 'fixture-private-credential',
          ANTHROPIC_MODEL: 'custom-fable',
          ANTHROPIC_DEFAULT_FABLE_MODEL: 'custom-fable',
          ANTHROPIC_DEFAULT_FABLE_MODEL_NAME: 'Custom Fable',
          ANTHROPIC_REASONING_MODEL: 'custom-thinking'
        }
      }),
      null
    )
    insert.run('invalid', 'claude', 'Incomplete API', 0, 2, 3, '{"env":{}}', null)
    database.close()
    const before = await readFile(path)
    for (const app of ['claude', 'codex'] as const) {
      const officials = listCcSwitchProviders(app, path).filter(
        (provider) => provider.authentication === 'official'
      )
      expect(officials).toHaveLength(1)
      const official = officials[0]!
      expect(official.name).toBe(app === 'claude' ? 'Claude Official' : 'OpenAI Official')
      expect(official.unavailableReason).toBeUndefined()
      if (app === 'codex') {
        expect(official.models.length).toBeGreaterThan(0)
      } else {
        // Official Claude omits unversioned CLI aliases so the picker lists concrete versioned models.
        expect(official.models).toEqual([])
      }
      expect(official.models.some((model) => model.configured)).toBe(false)
      const request = { app, providerId: official.id, model: app === 'claude' ? 'opus' : 'gpt-5.5' }
      const resolved = resolveCcSwitchCliProvider(request, path)
      expect(resolved.authentication).toBe('official')
      expect(resolved).not.toHaveProperty('key')
      expect(resolved).not.toHaveProperty('baseURL')
      expect(() => resolveCcSwitchProvider(request, path)).toThrow('must use their CLI login')
      const otherApp = app === 'claude' ? 'codex' : 'claude'
      expect(listCcSwitchProviders(otherApp, path).some(({ id }) => id === official.id)).toBe(false)
      expect(() => resolveCcSwitchCliProvider({ ...request, app: otherApp }, path)).toThrow(
        'must use their original CLI client'
      )
    }
    const providers = listCcSwitchProviders('claude', path)
    expect(providers).toHaveLength(3)
    expect(providers[1]!.models).toContainEqual({
      id: 'custom-fable',
      label: 'Custom Fable',
      reasoningLevels: [],
      configured: true
    })
    expect(providers[1]!.models).toContainEqual({
      id: 'custom-thinking',
      label: 'custom-thinking',
      reasoningLevels: [],
      configured: true
    })
    expect(
      resolveCcSwitchCliProvider(
        { app: 'claude', providerId: providers[1]!.id, model: 'custom-fable' },
        path
      ).claudeModelEnvironment
    ).toEqual({
      ANTHROPIC_MODEL: 'custom-fable',
      ANTHROPIC_DEFAULT_FABLE_MODEL: 'custom-fable',
      ANTHROPIC_REASONING_MODEL: 'custom-thinking'
    })
    expect(providers[2]!.unavailableReason).toContain('HTTPS API address')
    expect(JSON.stringify(providers)).not.toMatch(/fixture-private-credential|synthetic\.invalid/)
    expect(await readFile(path)).toEqual(before)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('Antigravity lists and resolves only Gemini API providers from CC Switch', async () => {
  const root = await mkdtemp(join(tmpdir(), 'tavro-cc-switch-agy-'))
  const path = join(root, 'cc-switch.db')
  try {
    const database = new SyncDatabase(path)
    database.exec(`CREATE TABLE providers (
      id TEXT, app_type TEXT, name TEXT, is_current INTEGER, sort_index INTEGER,
      created_at INTEGER, settings_config TEXT, category TEXT, PRIMARY KEY(id, app_type)
    )`)
    const insert = database.prepare(
      'INSERT INTO providers(id, app_type, name, is_current, sort_index, created_at, settings_config, category) VALUES(?,?,?,?,?,?,?,?)'
    )
    insert.run(
      'cc-gemini-neon',
      'gemini',
      'gemini-4-neon',
      1,
      0,
      1,
      JSON.stringify({
        env: {
          GOOGLE_GEMINI_BASE_URL: 'https://gemini.synthetic.invalid',
          GEMINI_API_KEY: 'fixture-gemini-key',
          GEMINI_MODEL: 'gemini-4-neon',
          GEMINI_CLI_CUSTOM_HEADERS: 'originator: gemini_cli'
        }
      }),
      'third_party'
    )
    insert.run(
      'codex-api',
      'codex',
      'Codex API',
      0,
      1,
      2,
      JSON.stringify({
        auth: { OPENAI_API_KEY: 'fixture-codex-key' },
        config:
          'model = "gpt-5.4"\n[model_providers.custom]\nbase_url = "https://codex.synthetic.invalid/v1"\nwire_api = "responses"\n'
      }),
      'third_party'
    )
    database.close()

    const providers = listCcSwitchProviders('antigravity', path)
    expect(providers).toHaveLength(1)
    expect(providers[0]?.name).toBe('gemini-4-neon')
    expect(providers[0]?.authentication).toBe('api')
    expect(providers[0]?.current).toBe(true)

    const resolved = resolveCcSwitchProvider(
      { app: 'antigravity', providerId: providers[0]!.id, model: 'gemini-4-neon' },
      path
    )
    expect(resolved.protocol).toBe('gemini')
    expect(resolved.customHeaders).toEqual({ originator: 'gemini_cli' })
    expect(resolved.baseURL).toBe('https://gemini.synthetic.invalid')

    expect(() =>
      resolveCcSwitchCliProvider(
        { app: 'antigravity', providerId: 'account:system', model: 'gemini-4-neon' },
        path
      )
    ).toThrow('native Antigravity accounts')
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
