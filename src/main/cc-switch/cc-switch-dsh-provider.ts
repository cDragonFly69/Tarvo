import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import type { CcSwitchProvider, CcSwitchRoute } from '../../shared/cc-switch/cc-switch-types'
import { sameDshModelId } from '../../shared/agent-session/options/dsh-model-id'
import SyncDatabase from '../sqlite/sync-database'
import type { SqliteRow } from '../sqlite/sqlite-statement'
import type { ResolvedCcSwitchProvider } from './cc-switch-provider-types'
import {
  DSH_SOURCE_ID,
  exposesKey,
  parseDshSettings,
  publicName,
  text
} from './cc-switch-dsh-settings'

const MAX_PROVIDERS = 512
const MAX_SETTINGS_BYTES = 2 * 1024 * 1024
const SQLITE_READ_TIMEOUT_MS = 200

function hash(value: string): string {
  return createHash('sha256').update(value).digest('hex')
}

function databasePath(): string {
  return join(homedir(), '.cc-switch', 'cc-switch.db')
}

class CcSwitchSelectionError extends Error {
  override name = 'CcSwitchSelectionError'
}

function readDatabase<T>(path: string, read: (db: SyncDatabase) => T): T {
  if (!existsSync(path)) {
    throw new Error('CC Switch configuration was not found on this computer.')
  }
  let db: SyncDatabase | undefined
  try {
    db = new SyncDatabase(path, {
      readonly: true,
      fileMustExist: true,
      timeout: SQLITE_READ_TIMEOUT_MS
    })
    return read(db)
  } catch (error) {
    if (error instanceof CcSwitchSelectionError) {
      throw error
    }
    throw new Error(
      'CC Switch configuration could not be read. Check that the database is available.'
    )
  } finally {
    db?.close()
  }
}

function routeId(sourceId: string): string {
  return `ccs-${hash(JSON.stringify(['dsh', sourceId]))}`
}

function projectRow(row: SqliteRow): CcSwitchProvider | undefined {
  if (typeof row.id !== 'string' || !DSH_SOURCE_ID.test(row.id)) {
    return undefined
  }
  const id = routeId(row.id)
  const base: CcSwitchProvider = {
    id,
    name: publicName(text(row.name)),
    current: row.is_current === 1,
    authentication: 'api',
    models: []
  }
  if (typeof row.settings_config !== 'string') {
    return { ...base, unavailableReason: 'This provider’s configuration is missing or too large.' }
  }
  const parsed = parseDshSettings(row.id, row.name, row.settings_config)
  if (!parsed.ok) {
    return { ...base, name: parsed.name, unavailableReason: parsed.reason }
  }
  const material = parsed.configuration.builtinEndpoint
    ? `dsh-default:${row.id}`
    : parsed.configuration.baseURL.replace(/\/+$/, '')
  return {
    ...base,
    name: parsed.name,
    models: parsed.models,
    catalogRevision: hash(row.settings_config),
    endpointFingerprint: hash(material)
  }
}

export function listDshCcSwitchProviders(path = databasePath()): CcSwitchProvider[] {
  return readDatabase(path, (db) => {
    const rows = db
      .prepare(
        `
      SELECT id, name, is_current,
             CASE WHEN length(CAST(settings_config AS BLOB)) <= ? THEN settings_config END AS settings_config
      FROM providers
      WHERE app_type = 'dsh'
      ORDER BY is_current DESC, sort_index, created_at, id
      LIMIT ?
    `
      )
      .all(MAX_SETTINGS_BYTES, MAX_PROVIDERS + 1)
    if (rows.length > MAX_PROVIDERS) {
      throw new CcSwitchSelectionError('The number of CC Switch providers exceeds the read limit.')
    }
    return rows.flatMap((row) => {
      const provider = projectRow(row)
      return provider ? [provider] : []
    })
  })
}

export function resolveDshCcSwitchProvider(
  request: Pick<CcSwitchRoute, 'app' | 'providerId' | 'model'>,
  path = databasePath()
): ResolvedCcSwitchProvider {
  return readDatabase(path, (db) => {
    const rows = db
      .prepare(
        `
      SELECT id, name,
             CASE WHEN length(CAST(settings_config AS BLOB)) <= ? THEN settings_config END AS settings_config
      FROM providers
      WHERE app_type = 'dsh'
      LIMIT ?
    `
      )
      .all(MAX_SETTINGS_BYTES, MAX_PROVIDERS + 1)
    if (rows.length > MAX_PROVIDERS) {
      throw new CcSwitchSelectionError('The number of CC Switch providers exceeds the read limit.')
    }
    const row = rows.find(
      (entry) => typeof entry.id === 'string' && routeId(entry.id) === request.providerId
    )
    if (!row || typeof row.id !== 'string' || typeof row.settings_config !== 'string') {
      throw new CcSwitchSelectionError('The selected CC Switch provider is no longer available.')
    }
    const parsed = parseDshSettings(row.id, row.name, row.settings_config)
    if (!parsed.ok) {
      throw new CcSwitchSelectionError(parsed.reason)
    }
    if (exposesKey(request.model, parsed.configuration.key)) {
      throw new CcSwitchSelectionError(
        'The selected model is absent from this provider’s configuration.'
      )
    }
    const matched = parsed.models.find((model) => sameDshModelId(model.id, request.model))
    const material = parsed.configuration.builtinEndpoint
      ? `dsh-default:${row.id}`
      : parsed.configuration.baseURL.replace(/\/+$/, '')
    const { key, bearer, protocol, baseURL, customHeaders, apiKeyEnv, builtinEndpoint } =
      parsed.configuration
    return {
      authentication: 'api',
      app: 'dsh',
      providerId: request.providerId,
      name: parsed.name,
      baseURL,
      model: request.model,
      protocol,
      key,
      bearer,
      ...(customHeaders ? { customHeaders } : {}),
      apiKeyEnv,
      dshSourceId: row.id,
      dshBuiltinEndpoint: builtinEndpoint,
      dshProviderPatchModels: parsed.patchModels,
      identity: hash(
        JSON.stringify(['dsh', request.providerId, row.settings_config, request.model])
      ),
      endpointIdentity: hash(
        JSON.stringify(
          customHeaders
            ? ['dsh', request.providerId, material, protocol, customHeaders]
            : ['dsh', request.providerId, material, protocol]
        )
      ),
      reasoningLevels: matched?.reasoningLevels ?? []
    }
  })
}
