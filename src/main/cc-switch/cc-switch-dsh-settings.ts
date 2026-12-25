import type { CcSwitchModel } from '../../shared/cc-switch/cc-switch-types'
import { isCcSwitchEffort, isCcSwitchModelId } from '../../shared/cc-switch/cc-switch-types'
import { endpoint, type CcSwitchProtocol } from './cc-switch-settings'
import { isSafeDshApiKeyEnv } from './cc-switch-dsh-api-key-env'

const MAX_MODELS = 256
export const DSH_SOURCE_ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/
const BUILTIN_BASE_URL = 'https://api.deepseek.com'

export type DshConfiguration = {
  baseURL: string
  protocol: CcSwitchProtocol
  key: string
  bearer: boolean
  customHeaders?: Record<string, string>
  apiKeyEnv: string
  builtinEndpoint: boolean
}

export type ParsedDsh =
  | { ok: true; name: string; models: CcSwitchModel[]; configuration: DshConfiguration }
  | { ok: false; name: string; reason: string }

function object(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {}
}

export function text(value: unknown): string | undefined {
  return typeof value === 'string' ? value.trim() || undefined : undefined
}

export function exposesKey(value: string, key: string): boolean {
  return value === key || (key.length >= 12 && value.includes(key))
}

export function publicName(value: string | undefined, key?: string): string {
  if (!value || value.length > 256 || /\p{Cc}/u.test(value) || (key && exposesKey(value, key))) {
    return 'DeepSeek provider'
  }
  return value
}

function protocolOf(api: unknown): CcSwitchProtocol | undefined {
  if (api === undefined || api === null) {
    return 'chat-completions'
  }
  if (typeof api !== 'string') {
    return undefined
  }
  const normalized = api.trim().toLowerCase()
  if (
    normalized === '' ||
    normalized === 'openai-completions' ||
    normalized === 'chat-completions' ||
    normalized === 'openai'
  ) {
    return 'chat-completions'
  }
  if (normalized === 'anthropic' || normalized === 'anthropic-messages') {
    return 'anthropic'
  }
  if (normalized === 'responses' || normalized === 'openai-responses') {
    return 'responses'
  }
  if (normalized === 'gemini' || normalized === 'google-gemini') {
    return 'gemini'
  }
  return undefined
}

function headersOf(value: unknown, key: string): Record<string, string> | undefined {
  const raw = object(value)
  const headers: Record<string, string> = {}
  for (const [name, entry] of Object.entries(raw)) {
    if (typeof entry !== 'string' || !entry.trim() || exposesKey(entry, key)) {
      continue
    }
    headers[name.trim()] = entry.trim()
  }
  return Object.keys(headers).length > 0 ? headers : undefined
}

function modelsOf(
  sourceId: string,
  settings: Record<string, unknown>,
  key: string
): CcSwitchModel[] {
  const models = object(settings.models)
  const entries = Object.entries(models)
  if (entries.length > MAX_MODELS) {
    throw new Error('This provider has an invalid model catalog.')
  }
  const output: CcSwitchModel[] = []
  for (const [keyName, value] of entries) {
    const entry = object(value)
    const bare = text(entry.id) ?? text(keyName)
    if (!bare || !isCcSwitchModelId(bare) || bare.includes('/')) {
      throw new Error('This provider has an invalid model ID.')
    }
    const id = `${sourceId}/${bare}`
    const label = publicName(
      text(entry.name) ?? text(entry.displayName) ?? text(entry.label) ?? bare,
      key
    )
    if (!isCcSwitchModelId(id) || exposesKey(id, key) || exposesKey(label, key)) {
      continue
    }
    const efforts = entry.reasoningEfforts
    if (efforts === undefined) {
      output.push({ id, label, reasoningLevels: [], configured: true })
      continue
    }
    const levels: string[] = []
    for (const level of Object.values(object(efforts))) {
      if (level === null || level === undefined) {
        continue
      }
      if (!isCcSwitchEffort(level) || levels.includes(level)) {
        continue
      }
      levels.push(level)
    }
    output.push({
      id,
      label,
      reasoningLevels: levels,
      reasoningConfigured: true,
      ...(levels.length === 0 ? { reasoningUnavailable: true as const } : {}),
      configured: true
    })
  }
  return output
}

export function parseDshSettings(
  sourceId: string,
  rowName: unknown,
  settingsText: string
): ParsedDsh {
  let parsed: unknown
  try {
    parsed = JSON.parse(settingsText)
  } catch {
    return {
      ok: false,
      name: publicName(text(rowName)),
      reason: 'This provider’s configuration is missing or too large.'
    }
  }
  const settings = object(parsed)
  const options = object(settings.options)
  const key = text(options.apiKey)
  const name = publicName(text(settings.displayName) ?? text(settings.name) ?? text(rowName), key)
  if (!key || key.length > 4096 || /\p{Cc}/u.test(key)) {
    return { ok: false, name, reason: 'This provider does not have a usable API key.' }
  }
  const apiKeyEnv = text(settings.apiKeyEnv)
  if (!isSafeDshApiKeyEnv(apiKeyEnv)) {
    return { ok: false, name, reason: 'This provider does not name a usable key variable.' }
  }
  const protocol = protocolOf(settings.api)
  if (!protocol) {
    return { ok: false, name, reason: 'This provider uses an unsupported API.' }
  }
  const declared = settings.baseURL !== undefined ? settings.baseURL : options.baseURL
  const builtinEndpoint = declared === null || declared === undefined
  let baseURL = BUILTIN_BASE_URL
  try {
    if (!builtinEndpoint) {
      baseURL = endpoint(declared, protocol)
    }
  } catch (error) {
    return {
      ok: false,
      name,
      reason: error instanceof Error ? error.message : 'This provider needs an HTTPS API address.'
    }
  }
  let models: CcSwitchModel[]
  try {
    models = modelsOf(sourceId, settings, key)
  } catch (error) {
    return {
      ok: false,
      name,
      reason: error instanceof Error ? error.message : 'This provider has an invalid model catalog.'
    }
  }
  const customHeaders = headersOf(options.headers, key)
  return {
    ok: true,
    name,
    models,
    configuration: {
      baseURL,
      protocol,
      key,
      bearer: protocol !== 'anthropic',
      ...(customHeaders ? { customHeaders } : {}),
      apiKeyEnv,
      builtinEndpoint
    }
  }
}
