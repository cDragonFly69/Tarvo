import { randomUUID } from 'node:crypto'
import {
  imageApiProfileInput,
  imageApiProfileSchema,
  type ImageApiCredential,
  type ImageApiProfile,
  type ImageApiProfileInput,
  type ImageApiProfileRef
} from '../../../shared/tavro-tools/image-api-contract'
import { getSecretStore } from '../../../shared/secure-storage/secret-store'
import type { ResolvedCcSwitchProvider } from '../../cc-switch/cc-switch-provider'
import type { ToolDatabasePort } from '../tavro-tool-database-protocol'
import { imageApiEndpoint, type ImageApiConfig } from './image-api-transport'

type CcCredential = Extract<ImageApiCredential, { kind: 'cc-switch' }>
type ResolveCredential = (
  credential: CcCredential
) => ResolvedCcSwitchProvider | Promise<ResolvedCcSwitchProvider>

export const IMAGE_API_SCHEMA = `CREATE TABLE IF NOT EXISTS image_api_profiles (
  id TEXT PRIMARY KEY, profile TEXT NOT NULL, sealed_key BLOB, endpoint_identity TEXT
)`

export class ImageApiStore {
  constructor(
    private readonly db: ToolDatabasePort,
    private readonly resolveCredential: ResolveCredential
  ) {}

  async list(): Promise<ImageApiProfile[]> {
    return (await this.db.all('SELECT profile FROM image_api_profiles ORDER BY rowid')).map((row) =>
      imageApiProfileSchema.parse(JSON.parse(String(row.profile)))
    )
  }

  async save(raw: ImageApiProfileInput): Promise<ImageApiProfile> {
    const input = imageApiProfileInput.parse(raw)
    const { id = randomUUID(), revision, key, ...fields } = input
    const prior = await this.db.get('SELECT * FROM image_api_profiles WHERE id = ?', [id])
    const previous = prior && imageApiProfileSchema.parse(JSON.parse(String(prior.profile)))
    if (input.id && (!previous || revision !== previous.revision)) {
      throw new Error('API 配置已变更或删除，请刷新后重试。')
    }
    let baseUrl = fields.baseUrl
    let sealedKey: Uint8Array | null = null
    let endpointIdentity: string | null = null
    let secret: string
    if (fields.credential.kind === 'cc-switch') {
      if (key) {
        throw new Error('引用 CC Switch 时无需另填密钥。')
      }
      const resolved = await this.resolveCredential(fields.credential)
      if (resolved.protocol === 'anthropic') {
        throw new Error('此来源为 Anthropic 接口，不能用于 Images API。')
      }
      baseUrl = resolved.baseURL
      endpointIdentity = resolved.endpointIdentity
      secret = resolved.key
    } else {
      const secrets = getSecretStore()
      if (key) {
        const sealing = secrets.describeSealing?.()
        if (!secrets.isEncryptionAvailable() || !sealing || sealing.kind === 'none') {
          throw new Error('系统密钥存储当前不可用。')
        }
        sealedKey = secrets.encryptString(key)
        secret = key
      } else if (
        previous?.credential.kind === 'manual' &&
        prior?.sealed_key instanceof Uint8Array
      ) {
        sealedKey = prior.sealed_key
        secret = secrets.decryptString(Buffer.from(sealedKey))
        if (previous.baseUrl !== baseUrl) {
          throw new Error('更换 API 地址时需要重新输入密钥。')
        }
      } else {
        throw new Error('新建生图 API 配置需要密钥。')
      }
    }
    imageApiEndpoint(baseUrl)
    if (
      ![fields.name, fields.model, baseUrl].every(
        (value) => value !== secret && !(secret.length >= 8 && value.includes(secret))
      )
    ) {
      throw new Error('请将密钥只填在密钥字段。')
    }
    const profile = imageApiProfileSchema.parse({ ...fields, baseUrl, id, revision: randomUUID() })
    await this.db.write([
      prior
        ? {
            sql: 'UPDATE image_api_profiles SET profile = ?, sealed_key = ?, endpoint_identity = ? WHERE id = ? AND profile = ?',
            parameters: [
              JSON.stringify(profile),
              sealedKey,
              endpointIdentity,
              id,
              String(prior.profile)
            ],
            requireChanges: 1,
            conflict: 'API 配置已变更或删除，请刷新后重试。'
          }
        : {
            sql: 'INSERT INTO image_api_profiles (id, profile, sealed_key, endpoint_identity) VALUES (?, ?, ?, ?) ON CONFLICT(id) DO NOTHING',
            parameters: [id, JSON.stringify(profile), sealedKey, endpointIdentity],
            requireChanges: 1,
            conflict: 'API 配置已变更或删除，请刷新后重试。'
          }
    ])
    return profile
  }

  async remove(ref: ImageApiProfileRef): Promise<void> {
    const { row } = await this.readRow(ref)
    await this.db.write([
      {
        sql: 'DELETE FROM image_api_profiles WHERE id = ? AND profile = ?',
        parameters: [ref.id, String(row.profile)],
        requireChanges: 1,
        conflict: 'API 配置已变更或删除，请刷新后重试。'
      }
    ])
  }

  async resolve(ref: ImageApiProfileRef): Promise<ImageApiConfig> {
    const { row, profile } = await this.readRow(ref)
    let key: string
    if (profile.credential.kind === 'cc-switch') {
      const resolved = await this.resolveCredential(profile.credential)
      if (
        resolved.endpointIdentity !== row.endpoint_identity ||
        resolved.baseURL !== profile.baseUrl
      ) {
        throw new Error('CC Switch 的接口已变更，请重新保存生图 API 配置。')
      }
      key = resolved.key
    } else {
      if (!(row.sealed_key instanceof Uint8Array)) {
        throw new Error('生图 API 密钥缺失。')
      }
      key = getSecretStore().decryptString(Buffer.from(row.sealed_key))
    }
    return {
      name: profile.name,
      model: profile.model,
      format: profile.format,
      baseUrl: profile.baseUrl,
      key
    }
  }

  private async readRow(ref: ImageApiProfileRef) {
    const row = await this.db.get('SELECT * FROM image_api_profiles WHERE id = ?', [ref.id])
    if (!row) {
      throw new Error('所选生图 API 配置已删除。')
    }
    const profile = imageApiProfileSchema.parse(JSON.parse(String(row.profile)))
    if (profile.revision !== ref.revision) {
      throw new Error('生图 API 配置已变更，请重新选择。')
    }
    return { row, profile }
  }
}
