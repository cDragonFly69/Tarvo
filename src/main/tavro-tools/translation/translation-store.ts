import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { lazyZodSchema } from '../../../shared/schema/lazy-zod-schema'
import {
  DEFAULT_LOCAL_TRANSLATION_SETTINGS,
  EMPTY_LOCAL_TRANSLATION_STATUS,
  localTranslationSettings,
  translationFlags,
  translationMode,
  translationProfileFields,
  translationSource,
  type LocalTranslationRuntimeStatus,
  type LocalTranslationSettings,
  type LocalTranslationSettingsPatch,
  type TranslationFlags,
  type TranslationMode,
  type TranslationProfile,
  type TranslationProfileInput,
  type TranslationSource,
  type TranslationState
} from '../../../shared/tavro-tools/chat-translation-contract'
import { getSecretStore } from '../../../shared/secure-storage/secret-store'
import type { ToolDatabasePort, ToolDatabaseStatement } from '../tavro-tool-database-protocol'
import { resolveTranslationEndpoint, type TranslationProviderConfig } from './translation-transport'

const storedProfile = lazyZodSchema(() =>
  translationProfileFields.extend({ id: z.string().uuid() })
)
const MAX_CACHED_TRANSLATIONS = 1000

export const TRANSLATION_SCHEMA = `
      CREATE TABLE IF NOT EXISTS translation_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS translation_profiles (id TEXT PRIMARY KEY, profile TEXT NOT NULL, sealed_key BLOB NOT NULL);
      CREATE TABLE IF NOT EXISTS translation_cache (key TEXT PRIMARY KEY, text TEXT NOT NULL, created_at INTEGER NOT NULL);
    `

const CONFIGURATION_CHANGED: ToolDatabaseStatement = {
  sql: `INSERT INTO translation_settings (key,value) VALUES ('configuration-revision','1')
    ON CONFLICT(key) DO UPDATE SET value = CAST(json_extract(value,'$') + 1 AS TEXT)
    WHERE json_type(value)='integer' AND json_extract(value,'$') BETWEEN 0 AND 9007199254740990`,
  requireChanges: 1,
  conflict: 'Invalid translation configuration revision.'
}

function optionWrite(key: string, value: unknown): ToolDatabaseStatement {
  return {
    sql: `INSERT INTO translation_settings (key, value) VALUES (?, ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
    parameters: [key, JSON.stringify(value)]
  }
}

export class TranslationStore {
  constructor(private readonly db: ToolDatabasePort) {}

  async flags(): Promise<TranslationFlags> {
    const value = await this.option('flags')
    return value ? translationFlags.parse(value) : { outgoing: false, incoming: false }
  }

  async setFlags(flags: TranslationFlags): Promise<void> {
    await this.db.write([optionWrite('flags', flags)])
  }

  async source(): Promise<TranslationSource | null> {
    const source = await this.option('source')
    return source ? translationSource.parse(source) : null
  }

  async setSource(source: TranslationSource | null): Promise<void> {
    await this.db.write([optionWrite('source', source), CONFIGURATION_CHANGED])
  }

  async setMode(mode: TranslationMode): Promise<void> {
    await this.db.write([optionWrite('mode', mode), CONFIGURATION_CHANGED])
  }

  async localSettings(): Promise<LocalTranslationSettings> {
    const raw = await this.option('local')
    return raw ? localTranslationSettings.parse(raw) : DEFAULT_LOCAL_TRANSLATION_SETTINGS
  }

  async setLocalSettings(patch: LocalTranslationSettingsPatch): Promise<LocalTranslationSettings> {
    const current = await this.localSettings()
    const next = localTranslationSettings.parse({ ...current, ...patch })
    await this.db.write([optionWrite('local', next), CONFIGURATION_CHANGED])
    return next
  }

  async state(
    localStatus: LocalTranslationRuntimeStatus = EMPTY_LOCAL_TRANSLATION_STATUS
  ): Promise<TranslationState> {
    const rows = await this.db
      .all(`SELECT 'setting' AS kind, key, value, 0 AS position FROM translation_settings
      UNION ALL SELECT 'profile',id,profile,rowid FROM translation_profiles ORDER BY position`)
    const options = new Map(
      rows
        .filter((row) => row.kind === 'setting')
        .map((row) => [row.key, JSON.parse(String(row.value))])
    )
    const profiles = rows
      .filter((row) => row.kind === 'profile')
      .map((row) => storedProfile.parse(JSON.parse(String(row.value))))
    const source = translationSource.nullable().parse(options.get('source') ?? null)
    const rawMode = options.get('mode')
    const mode: TranslationMode =
      rawMode !== undefined
        ? translationMode.parse(rawMode)
        : source !== null || profiles.length > 0
          ? 'api'
          : 'local'
    const rawLocal = options.get('local')
    const local = rawLocal
      ? localTranslationSettings.parse(rawLocal)
      : DEFAULT_LOCAL_TRANSLATION_SETTINGS
    return {
      ...translationFlags.parse(options.get('flags') ?? { outgoing: false, incoming: false }),
      mode,
      local,
      localStatus,
      source,
      revision: z
        .number()
        .int()
        .nonnegative()
        .parse(options.get('configuration-revision') ?? 0),
      profiles
    }
  }

  async saveProfile(input: TranslationProfileInput): Promise<TranslationProfile> {
    resolveTranslationEndpoint(input.baseUrl, input.protocol)
    const { id: existingId, key, activate, ...fields } = input
    const id = existingId ?? randomUUID()
    const prior = await this.db.get(
      'SELECT profile, sealed_key FROM translation_profiles WHERE id = ?',
      [id]
    )
    if (existingId && !prior) {
      throw new Error('翻译 API 配置已删除，请重新创建。')
    }
    if (!key && !prior) {
      throw new Error('新建翻译 API 配置需要密钥。')
    }
    const secrets = getSecretStore()
    if (key && (!secrets.isEncryptionAvailable() || secrets.describeSealing?.().kind === 'none')) {
      throw new Error('系统密钥存储当前不可用。')
    }
    const sealedKey = key ? secrets.encryptString(key) : prior?.sealed_key
    if (!(sealedKey instanceof Uint8Array)) {
      throw new Error('无法读取配置密钥，请重新输入。')
    }
    const profile = { ...fields, id }
    await this.db.write([
      prior
        ? {
            sql: 'UPDATE translation_profiles SET profile = ?, sealed_key = ? WHERE id = ? AND profile = ? AND sealed_key = ?',
            parameters: [
              JSON.stringify(profile),
              sealedKey,
              id,
              String(prior.profile),
              prior.sealed_key
            ],
            requireChanges: 1,
            conflict: '翻译 API 配置已变更或删除，请刷新后重试。'
          }
        : {
            sql: 'INSERT INTO translation_profiles (id, profile, sealed_key) VALUES (?, ?, ?) ON CONFLICT(id) DO NOTHING',
            parameters: [id, JSON.stringify(profile), sealedKey],
            requireChanges: 1
          },
      {
        sql: `INSERT INTO translation_settings (key,value) VALUES ('source',?)
          ON CONFLICT(key) DO UPDATE SET value=excluded.value WHERE ? OR value='null'`,
        parameters: [JSON.stringify({ kind: 'profile', id }), activate ? 1 : 0]
      },
      CONFIGURATION_CHANGED
    ])
    return profile
  }

  async readProfile(id: string): Promise<TranslationProviderConfig> {
    const row = await this.db.get(
      'SELECT profile, sealed_key FROM translation_profiles WHERE id = ?',
      [id]
    )
    if (!(row?.sealed_key instanceof Uint8Array)) {
      throw new Error('所选翻译 API 配置已删除。')
    }
    const profile = storedProfile.parse(JSON.parse(String(row.profile)))
    return { ...profile, key: getSecretStore().decryptString(Buffer.from(row.sealed_key)) }
  }

  async getCached(key: string): Promise<string | undefined> {
    const row = await this.db.get('SELECT text FROM translation_cache WHERE key = ?', [key])
    return typeof row?.text === 'string' ? row.text : undefined
  }

  async cache(key: string, text: string): Promise<void> {
    await this.db.write([
      {
        sql: `INSERT INTO translation_cache (key, text, created_at) VALUES (?, ?, ?)
        ON CONFLICT(key) DO UPDATE SET text = excluded.text, created_at = excluded.created_at`,
        parameters: [key, text, Date.now()]
      },
      {
        sql: 'DELETE FROM translation_cache WHERE key IN (SELECT key FROM translation_cache ORDER BY created_at DESC, rowid DESC LIMIT -1 OFFSET ?)',
        parameters: [MAX_CACHED_TRANSLATIONS]
      }
    ])
  }

  private async option(key: string): Promise<unknown> {
    const row = await this.db.get('SELECT value FROM translation_settings WHERE key = ?', [key])
    return typeof row?.value === 'string' ? JSON.parse(row.value) : null
  }
}
