import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import type {
  CcSwitchApp,
  CcSwitchProvider,
  CcSwitchRoute
} from '../../shared/cc-switch/cc-switch-types'
import { isCcSwitchApp, isCcSwitchRoute } from '../../shared/cc-switch/cc-switch-types'
import SyncDatabase from '../sqlite/sync-database'
import type { SqliteRow } from '../sqlite/sqlite-statement'
import { parseCcSwitchSettings, type CcSwitchSourceApp } from './cc-switch-settings'
import type {
  ResolvedCcSwitchCliProvider,
  ResolvedCcSwitchOfficialProvider,
  ResolvedCcSwitchProvider
} from './cc-switch-provider-types'
import { subscriptionAccountId } from '../../shared/cc-switch/cc-switch-subscriptions'
import { listDshCcSwitchProviders, resolveDshCcSwitchProvider } from './cc-switch-dsh-provider'

export type {
  ResolvedCcSwitchCliProvider,
  ResolvedCcSwitchOfficialProvider,
  ResolvedCcSwitchProvider
}

const MAX_PROVIDERS = 512
const MAX_SETTINGS_BYTES = 2 * 1024 * 1024
const SQLITE_READ_TIMEOUT_MS = 200

function hash(value: string): string {
  return createHash('sha256').update(value).digest('hex')
}

function isCcSwitchSourceApp(value: unknown): value is CcSwitchSourceApp {
  return value === 'claude' || value === 'codex' || value === 'gemini'
}

function routeId(app: CcSwitchSourceApp, id: string): string {
  return `ccs-${hash(JSON.stringify([app, id]))}`
}

function configurationIdentity(app: CcSwitchApp, id: string, settings: string, model: string) {
  return hash(JSON.stringify([app, id, settings, model]))
}

function databasePath(): string {
  return join(homedir(), '.cc-switch', 'cc-switch.db')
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

class CcSwitchSelectionError extends Error {}

function exposesKey(text: string, key: string): boolean {
  return text === key || (key.length >= 12 && text.includes(key))
}

function providerName(value: SqliteRow['name'], key?: string): string {
  const name = typeof value === 'string' ? value.trim() : ''
  if (!name || name.length > 256 || /\p{Cc}/u.test(name) || (key && exposesKey(name, key))) {
    return 'CC Switch provider'
  }
  return name
}

function providerProjection(app: CcSwitchApp, row: SqliteRow): CcSwitchProvider | undefined {
  const sourceApp = row.app_type
  if (
    !isCcSwitchSourceApp(sourceApp) ||
    typeof row.id !== 'string' ||
    !row.id ||
    row.id.length > 512
  ) {
    throw new CcSwitchSelectionError('CC Switch contains an invalid provider ID.')
  }
  const safe: CcSwitchProvider = {
    id: routeId(sourceApp, row.id),
    name: providerName(row.name),
    current:
      (app === 'antigravity' ? sourceApp === 'gemini' : sourceApp === app) && row.is_current === 1,
    models: []
  }
  try {
    if (typeof row.settings_config !== 'string') {
      throw new Error('This provider’s configuration is missing or too large.')
    }
    const parsed = parseCcSwitchSettings(sourceApp, row.settings_config, row.category)
    if (parsed.authentication === 'official') {
      if (app === 'antigravity') {
        return undefined
      }
      return sourceApp === app
        ? { ...safe, authentication: 'official', models: parsed.models }
        : undefined
    }
    const configured = parsed.configuration()
    if (app === 'antigravity' && configured.protocol !== 'gemini') {
      return undefined
    }
    safe.authentication = 'api'
    safe.catalogRevision = configurationIdentity(app, safe.id, row.settings_config, 'catalog')
    safe.endpointFingerprint = hash(configured.baseURL.replace(/\/+$/, ''))
    if (app === 'codex' && configured.protocol !== 'responses') {
      safe.builtinWebSearchUnavailable = true
    }
    safe.name = providerName(row.name, configured.key)
    safe.models = parsed.models.filter(
      ({ id, label }) => !exposesKey(id, configured.key) && !exposesKey(label, configured.key)
    )
    return safe
  } catch (error) {
    if (app === 'antigravity' && sourceApp !== 'gemini') {
      return undefined
    }
    return {
      ...safe,
      unavailableReason:
        error instanceof Error ? error.message : 'Provider configuration is unavailable.'
    }
  }
}

export function listCcSwitchProviders(
  app: CcSwitchApp,
  path = databasePath(),
  scope: 'client' | 'shared' = 'shared'
): CcSwitchProvider[] {
  if (!isCcSwitchApp(app)) {
    throw new Error('Unknown CC Switch client.')
  }
  if (app === 'dsh') {
    return listDshCcSwitchProviders(path)
  }
  return readDatabase(path, (db) => {
    const output: CcSwitchProvider[] = []
    const queryApp = app === 'antigravity' ? 'gemini' : app
    const queryScope = app === 'antigravity' ? 'client' : scope
    const rows = db
      .prepare(`
      SELECT id, app_type, name, is_current, category,
             CASE WHEN length(CAST(settings_config AS BLOB)) <= ? THEN settings_config END AS settings_config
      FROM providers
      WHERE app_type IN ('claude', 'codex', 'gemini')
        AND (? = 'shared' OR app_type = ?)
      ORDER BY (app_type = ?) DESC, is_current DESC, sort_index, created_at, id
      LIMIT ?
    `)
      .iterate(MAX_SETTINGS_BYTES, queryScope, queryApp, queryApp, MAX_PROVIDERS + 1)
    let count = 0
    for (const row of rows) {
      if (count === MAX_PROVIDERS) {
        throw new CcSwitchSelectionError(
          'The number of CC Switch providers exceeds the read limit.'
        )
      }
      count++
      const provider = providerProjection(app, row)
      if (provider) {
        output.push(provider)
      }
    }
    return output
  })
}

/** Credentials stay on the execution host, including when another host service consumes this reader. */
export function resolveCcSwitchProvider(
  request: Pick<CcSwitchRoute, 'app' | 'providerId' | 'model'>,
  path = databasePath()
): ResolvedCcSwitchProvider {
  const provider = resolveCcSwitchCliProvider(request, path)
  if (provider.authentication !== 'api') {
    throw new Error('Official subscriptions must use their CLI login, not an API key.')
  }
  return provider
}

export function resolveCcSwitchCliProvider(
  request: Pick<CcSwitchRoute, 'app' | 'providerId' | 'model'>,
  path = databasePath()
): ResolvedCcSwitchCliProvider {
  if (!isCcSwitchRoute(request)) {
    throw new Error('Invalid CC Switch provider or model selection.')
  }
  const { app, providerId, model } = request
  if (subscriptionAccountId(providerId) !== undefined) {
    if (app === 'antigravity') {
      throw new CcSwitchSelectionError('Antigravity subscriptions use native Antigravity accounts.')
    }
    return {
      app,
      providerId,
      model,
      authentication: 'official',
      name: 'Subscription',
      identity: hash(JSON.stringify([app, providerId, model])),
      endpointIdentity: hash(JSON.stringify([app, providerId, 'official'])),
      reasoningLevels: []
    }
  }
  if (app === 'dsh') {
    return resolveDshCcSwitchProvider(request, path)
  }
  return readDatabase(path, (db) => {
    const identities = db
      .prepare(
        "SELECT id, app_type FROM providers WHERE app_type IN ('claude', 'codex', 'gemini') LIMIT ?"
      )
      .all(MAX_PROVIDERS + 1)
    if (identities.length > MAX_PROVIDERS) {
      throw new CcSwitchSelectionError('The number of CC Switch providers exceeds the read limit.')
    }
    const source = identities.find(
      ({ id, app_type }) =>
        typeof id === 'string' &&
        isCcSwitchSourceApp(app_type) &&
        routeId(app_type, id) === providerId
    )
    if (!source || typeof source.id !== 'string' || !isCcSwitchSourceApp(source.app_type)) {
      throw new CcSwitchSelectionError('The selected CC Switch provider is no longer available.')
    }
    const row = db
      .prepare(`
      SELECT name, category, CASE WHEN length(CAST(settings_config AS BLOB)) <= ? THEN settings_config END AS settings_config
      FROM providers WHERE app_type = ? AND id = ?
    `)
      .get(MAX_SETTINGS_BYTES, source.app_type, source.id)
    if (typeof row?.settings_config !== 'string') {
      throw new CcSwitchSelectionError(
        'The selected provider’s configuration is missing or too large.'
      )
    }
    try {
      const parsed = parseCcSwitchSettings(source.app_type, row.settings_config, row.category)
      const configuredModel = parsed.models.find((entry) => entry.id === model)
      const common = {
        app,
        providerId,
        model,
        identity: configurationIdentity(app, providerId, row.settings_config, model),
        reasoningLevels: configuredModel?.reasoningLevels ?? [],
        ...(parsed.claudeModelEnvironment
          ? { claudeModelEnvironment: parsed.claudeModelEnvironment }
          : {})
      }
      if (parsed.authentication === 'official') {
        if (source.app_type !== app) {
          throw new Error('Official subscriptions must use their original CLI client.')
        }
        return {
          ...common,
          authentication: 'official',
          name: providerName(row.name),
          endpointIdentity: hash(JSON.stringify([app, providerId, 'official']))
        }
      }
      const configuration = parsed.configuration()
      if (app === 'antigravity' && configuration.protocol !== 'gemini') {
        throw new Error('Antigravity only supports Gemini API providers from CC Switch.')
      }
      if (exposesKey(model, configuration.key)) {
        throw new Error('The selected model is absent from this provider’s configuration.')
      }
      return {
        ...common,
        authentication: 'api',
        name: providerName(row.name, configuration.key),
        ...configuration,
        endpointIdentity: hash(
          JSON.stringify(
            configuration.customHeaders
              ? [
                  app,
                  providerId,
                  configuration.baseURL,
                  configuration.protocol,
                  configuration.customHeaders
                ]
              : [app, providerId, configuration.baseURL, configuration.protocol]
          )
        )
      }
    } catch (error) {
      throw new CcSwitchSelectionError(
        error instanceof Error ? error.message : 'Provider configuration is unavailable.'
      )
    }
  })
}
