import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from 'vitest'
import SyncDatabase from '../sqlite/sync-database'
import { listCcSwitchProviders, resolveCcSwitchProvider } from './cc-switch-provider'

const SECRET = 'fixture-dsh-secret-value'
const OFFICIAL_SECRET = 'fixture-official-deepseek-key'

test('reads DeepSeek Harness providers without leaking keys into the renderer list', async () => {
  const root = await mkdtemp(join(tmpdir(), 'tavro-cc-switch-dsh-'))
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
      'nb-ds',
      'dsh',
      'nb-ds',
      1,
      1,
      2,
      JSON.stringify({
        api: 'openai-completions',
        displayName: 'NBapi',
        baseURL: 'https://nbapi.moyuhut.top/v1',
        apiKeyEnv: 'CC_SWITCH_DSH_NB_DS',
        name: 'NBapi',
        options: {
          baseURL: 'https://nbapi.moyuhut.top/v1',
          apiKey: SECRET,
          headers: {}
        },
        models: {
          'deepseek-flash': {
            id: 'deepseek-flash',
            name: 'deepseek-flash',
            reasoningEfforts: { off: null, low: 'low', medium: 'medium', high: 'high' }
          }
        }
      }),
      'custom'
    )
    insert.run(
      'deepseek',
      'dsh',
      'deepseek',
      0,
      2,
      1,
      JSON.stringify({
        name: 'deepseek',
        apiKeyEnv: 'DEEPSEEK_API_KEY',
        options: { baseURL: null, apiKey: OFFICIAL_SECRET },
        models: {
          'deepseek-flash': { id: 'deepseek-flash', name: 'DeepSeek V4.1 Flash' },
          'deepseek-v4-pro': { id: 'deepseek-v4-pro', name: 'deepseek-v4-pro' }
        }
      }),
      null
    )
    insert.run(
      'same',
      'claude',
      'Claude API',
      1,
      1,
      1,
      JSON.stringify({
        env: {
          ANTHROPIC_BASE_URL: 'https://claude.synthetic.invalid/',
          ANTHROPIC_AUTH_TOKEN: 'fixture-claude-credential'
        }
      }),
      null
    )
    database.close()

    const listed = listCcSwitchProviders('dsh', path)
    const rendered = JSON.stringify(listed)
    expect(rendered).not.toContain(SECRET)
    expect(rendered).not.toContain(OFFICIAL_SECRET)
    expect(rendered).not.toContain('apiKey')
    expect(rendered).not.toContain('CC_SWITCH_DSH_NB_DS')
    const nb = listed.find((provider) => provider.name === 'NBapi')
    const official = listed.find((provider) => provider.name === 'deepseek')
    expect(nb?.models.map((model) => model.id)).toEqual(['nb-ds/deepseek-flash'])
    expect(nb?.models[0]?.reasoningLevels).toEqual(['low', 'medium', 'high'])
    expect(nb?.models[0]?.reasoningConfigured).toBe(true)
    expect(official?.models.map((model) => model.id)).toEqual([
      'deepseek/deepseek-flash',
      'deepseek/deepseek-v4-pro'
    ])
    expect(official?.models[0]?.label).toBe('DeepSeek V4.1 Flash')
    expect(
      listCcSwitchProviders('claude', path).some((provider) => provider.name === 'NBapi')
    ).toBe(false)

    const resolved = resolveCcSwitchProvider(
      { app: 'dsh', providerId: nb!.id, model: 'nb-ds/deepseek-flash' },
      path
    )
    expect(resolved.key).toBe(SECRET)
    expect(resolved.apiKeyEnv).toBe('CC_SWITCH_DSH_NB_DS')
    expect(resolved.baseURL).toBe('https://nbapi.moyuhut.top/v1')
    expect(resolved.protocol).toBe('chat-completions')
    expect(resolved.reasoningLevels).toEqual(['low', 'medium', 'high'])
    const builtin = resolveCcSwitchProvider(
      { app: 'dsh', providerId: official!.id, model: 'deepseek/deepseek-flash' },
      path
    )
    expect(builtin.key).toBe(OFFICIAL_SECRET)
    expect(builtin.apiKeyEnv).toBe('DEEPSEEK_API_KEY')
    expect(builtin.baseURL).toBe('https://api.deepseek.com')
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('recognizes DeepSeek Harness anthropic-messages LAN providers and flags truly unknown APIs', async () => {
  const root = await mkdtemp(join(tmpdir(), 'tavro-cc-switch-dsh-anthropic-'))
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
      'kernex',
      'dsh',
      'kernex',
      0,
      1,
      1,
      JSON.stringify({
        api: 'anthropic-messages',
        displayName: 'kernex',
        baseURL: 'http://192.168.0.103:9001',
        apiKeyEnv: 'CC_SWITCH_DSH_KERNEX',
        name: 'kernex',
        options: {
          baseURL: 'http://192.168.0.103:9001',
          apiKey: SECRET,
          headers: {}
        },
        models: {
          'deepseek-flash': { id: 'deepseek-flash', name: 'deepseek-flash', limit: {} }
        }
      }),
      'custom'
    )
    insert.run(
      'unknown-proto',
      'dsh',
      'BrokenProto',
      0,
      2,
      2,
      JSON.stringify({
        api: 'custom-wire-v9',
        baseURL: 'https://example.invalid/v1',
        apiKeyEnv: 'CC_SWITCH_DSH_BROKEN',
        options: { apiKey: SECRET },
        models: { 'deepseek-flash': { id: 'deepseek-flash', name: 'deepseek-flash' } }
      }),
      'custom'
    )
    database.close()

    const listed = listCcSwitchProviders('dsh', path)
    const kernex = listed.find((provider) => provider.name === 'kernex')
    const broken = listed.find((provider) => provider.name === 'BrokenProto')

    expect(kernex?.unavailableReason).toBeUndefined()
    expect(kernex?.models.map((model) => model.id)).toEqual(['kernex/deepseek-flash'])
    expect(broken?.unavailableReason).toBe('This provider uses an unsupported API.')

    const resolved = resolveCcSwitchProvider(
      { app: 'dsh', providerId: kernex!.id, model: 'kernex/deepseek-flash' },
      path
    )
    expect(resolved.protocol).toBe('anthropic')
    expect(resolved.bearer).toBe(false)
    expect(resolved.baseURL).toBe('http://192.168.0.103:9001')
    expect(resolved.apiKeyEnv).toBe('CC_SWITCH_DSH_KERNEX')
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
