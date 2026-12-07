import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { lazyZodSchema } from '../../../shared/schema/lazy-zod-schema'
import {
  translationFlags,
  translationProfileFields,
  translationSource,
  type TranslationFlags,
  type TranslationProfile,
  type TranslationProfileInput,
  type TranslationSource,
  type TranslationState
} from '../../../shared/dravion-tools/chat-translation-contract'
import { getSecretStore } from '../../../shared/secure-storage/secret-store'
import type SyncDatabase from '../../sqlite/sync-database'
import { withProfileStateWriteTransaction } from '../../persistence/profile-state/database/profile-state-write-transaction'
import { resolveTranslationEndpoint, type TranslationProviderConfig } from './translation-transport'

const storedProfile = lazyZodSchema(() =>
  translationProfileFields.extend({ id: z.string().uuid() })
)
const MAX_CACHED_TRANSLATIONS = 1000

export class TranslationStore {
  constructor(private readonly db: SyncDatabase) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS translation_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS translation_profiles (id TEXT PRIMARY KEY, profile TEXT NOT NULL, sealed_key BLOB NOT NULL);
      CREATE TABLE IF NOT EXISTS translation_cache (key TEXT PRIMARY KEY, text TEXT NOT NULL, created_at INTEGER NOT NULL);
    `)
  }

  flags(): TranslationFlags {
    const value = this.option('flags')
    return value ? translationFlags.parse(value) : { outgoing: false, incoming: false }
  }

  setFlags(flags: TranslationFlags): void {
    this.setOption('flags', flags)
  }

  source(): TranslationSource | null {
    const source = this.option('source')
    return source ? translationSource.parse(source) : null
  }

  setSource(source: TranslationSource | null): void {
    this.setOption('source', source)
    this.configurationChanged()
  }

  state(): TranslationState {
    return {
      ...this.flags(),
      source: this.source(),
      revision: this.configurationRevision(),
      profiles: this.db
        .prepare('SELECT profile FROM translation_profiles ORDER BY rowid')
        .all()
        .map((row) => storedProfile.parse(JSON.parse(String(row.profile))))
    }
  }

  saveProfile(input: TranslationProfileInput): TranslationProfile {
    resolveTranslationEndpoint(input.baseUrl, input.protocol)
    const { id: existingId, key, activate, ...fields } = input
    const id = existingId ?? randomUUID()
    const prior = this.db
      .prepare('SELECT sealed_key FROM translation_profiles WHERE id = ?')
      .get(id)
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
    withProfileStateWriteTransaction(this.db, () => {
      this.db
        .prepare(`INSERT INTO translation_profiles (id, profile, sealed_key) VALUES (?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET profile = excluded.profile, sealed_key = excluded.sealed_key`)
        .run(id, JSON.stringify(profile), sealedKey)
      if (activate || !this.source()) {
        this.setOption('source', { kind: 'profile', id })
      }
      this.configurationChanged()
    })
    return profile
  }

  readProfile(id: string): TranslationProviderConfig {
    const row = this.db
      .prepare('SELECT profile, sealed_key FROM translation_profiles WHERE id = ?')
      .get(id)
    if (!(row?.sealed_key instanceof Uint8Array)) {
      throw new Error('所选翻译 API 配置已删除。')
    }
    const profile = storedProfile.parse(JSON.parse(String(row.profile)))
    return { ...profile, key: getSecretStore().decryptString(Buffer.from(row.sealed_key)) }
  }

  getCached(key: string): string | undefined {
    const row = this.db.prepare('SELECT text FROM translation_cache WHERE key = ?').get(key)
    return typeof row?.text === 'string' ? row.text : undefined
  }

  cache(key: string, text: string): void {
    this.db
      .prepare(`INSERT INTO translation_cache (key, text, created_at) VALUES (?, ?, ?)
      ON CONFLICT(key) DO UPDATE SET text = excluded.text, created_at = excluded.created_at`)
      .run(key, text, Date.now())
    this.db
      .prepare(
        'DELETE FROM translation_cache WHERE key IN (SELECT key FROM translation_cache ORDER BY created_at DESC, rowid DESC LIMIT -1 OFFSET ?)'
      )
      .run(MAX_CACHED_TRANSLATIONS)
  }

  private option(key: string): unknown {
    const row = this.db.prepare('SELECT value FROM translation_settings WHERE key = ?').get(key)
    return typeof row?.value === 'string' ? JSON.parse(row.value) : null
  }

  private configurationRevision(): number {
    return z
      .number()
      .int()
      .nonnegative()
      .parse(this.option('configuration-revision') ?? 0)
  }

  private configurationChanged(): void {
    this.setOption('configuration-revision', this.configurationRevision() + 1)
  }

  private setOption(key: string, value: unknown): void {
    this.db
      .prepare(`INSERT INTO translation_settings (key, value) VALUES (?, ?)
      ON CONFLICT(key) DO UPDATE SET value = excluded.value`)
      .run(key, JSON.stringify(value))
  }
}
