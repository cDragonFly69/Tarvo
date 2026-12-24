import type { CcSwitchApp, CcSwitchModel } from '../../shared/cc-switch/cc-switch-types'
import { isCcSwitchEffort, isCcSwitchModelId } from '../../shared/cc-switch/cc-switch-types'
import { loopbackHost, privateLanHost } from '../network/managed/network-policy'
import { readCcSwitchCodexConfig } from './cc-switch-codex-config'
import { parseCcSwitchCustomHeaders } from './cc-switch-custom-headers'
import { getAgentSessionOptionLaunchCatalog } from '../../shared/agent-session/options/agent-session-option-catalog'

export type CcSwitchProtocol = 'anthropic' | 'responses' | 'chat-completions' | 'gemini'
export type CcSwitchSourceApp = CcSwitchApp | 'gemini'

type ApiConfiguration = {
  baseURL: string
  protocol: CcSwitchProtocol
  key: string
  bearer: boolean
  customHeaders?: Record<string, string>
}

export const CC_SWITCH_CLAUDE_MODEL_ENV = [
  'ANTHROPIC_MODEL',
  'ANTHROPIC_DEFAULT_OPUS_MODEL',
  'ANTHROPIC_DEFAULT_SONNET_MODEL',
  'ANTHROPIC_DEFAULT_HAIKU_MODEL',
  'ANTHROPIC_DEFAULT_FABLE_MODEL',
  'ANTHROPIC_REASONING_MODEL',
  'CLAUDE_CODE_SUBAGENT_MODEL'
] as const
const MAX_CATALOG_MODELS = 2048
const MAX_REASONING_LEVELS = 32

function isConfigurationObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function object(value: unknown): Record<string, unknown> {
  return isConfigurationObject(value) ? value : {}
}

function nonempty(value: unknown): string | undefined {
  return typeof value === 'string' ? value.trim() || undefined : undefined
}

export function endpoint(value: unknown, protocol: CcSwitchProtocol): string {
  const address = nonempty(value)
  let url: URL | undefined
  try {
    if (address && address.length <= 2048) {
      url = new URL(address)
    }
  } catch {
    // Return one safe error for an invalid route; the input may contain credentials.
  }
  if (
    !url ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    /\/(?:chat\/completions|responses|messages)\/?$/.test(url.pathname) ||
    /:(?:stream)?generateContent\/?$/.test(url.pathname) ||
    (url.protocol !== 'https:' &&
      !(url.protocol === 'http:' && (loopbackHost(url.hostname) || privateLanHost(url.hostname))))
  ) {
    throw new Error('This provider needs an HTTPS API address or a local/private HTTP endpoint.')
  }
  // Claude appends /v1 itself; CCS may store the versioned API address.
  if (protocol === 'anthropic') {
    url.pathname = url.pathname.replace(/\/v1\/?$/, '')
  }
  return url.href.replace(/\/$/, '')
}

function secret(value: unknown): string {
  const key = nonempty(value)
  if (!key || key.length > 4096 || /\p{Cc}/u.test(key)) {
    throw new Error('This provider does not have a usable API key.')
  }
  return key
}

function modelsFrom(
  app: CcSwitchSourceApp,
  settings: Record<string, unknown>,
  configured: unknown[]
): CcSwitchModel[] {
  const models = new Map<string, CcSwitchModel>()
  // Claude's launch catalog only has unversioned CLI aliases (opus/sonnet/haiku/fable); seeding them would hide concrete official/provider models.
  for (const model of app === 'gemini' || app === 'claude'
    ? []
    : (getAgentSessionOptionLaunchCatalog(app)?.models ?? [])) {
    const effort = model.options.find((option) => option.id === 'effort')
    models.set(model.id, {
      id: model.id,
      label: model.label,
      reasoningLevels:
        effort?.kind.type === 'select' ? effort.kind.choices.map((choice) => choice.value) : []
    })
  }
  for (const value of configured) {
    const id = nonempty(value)
    if (id === undefined) {
      continue
    }
    if (!isCcSwitchModelId(id)) {
      throw new Error('This provider has an invalid model ID.')
    }
    models.set(id, {
      ...(models.get(id) ?? { id, label: id, reasoningLevels: [] }),
      configured: true
    })
  }
  if (settings.modelCatalog === undefined) {
    return [...models.values()]
  }
  const catalog = object(settings.modelCatalog).models
  if (!Array.isArray(catalog) || catalog.length > MAX_CATALOG_MODELS) {
    throw new Error('This provider has an invalid model catalog.')
  }
  for (const entry of catalog) {
    const model = object(entry)
    const id = nonempty(model.model) ?? nonempty(model.id)
    if (!isCcSwitchModelId(id)) {
      throw new Error('This provider has an invalid model ID.')
    }
    const levels = model.reasoningLevels ?? []
    if (
      !Array.isArray(levels) ||
      levels.length > MAX_REASONING_LEVELS ||
      !levels.every(isCcSwitchEffort)
    ) {
      throw new Error('This provider has invalid reasoning levels.')
    }
    const label = nonempty(model.displayName)
    models.set(id, {
      id,
      label: label && label.length <= 512 && !/\p{Cc}/u.test(label) ? label : id,
      reasoningLevels: [...new Set(levels)],
      ...(Array.isArray(model.reasoningLevels) ? { reasoningConfigured: true as const } : {}),
      ...(Array.isArray(model.reasoningLevels) && levels.length === 0
        ? { reasoningUnavailable: true }
        : {}),
      configured: true
    })
  }
  return [...models.values()]
}

/** Adapt the Dravion RelayCCSwitchConfiguration reader to Tavro's TOML parser. */
export function parseCcSwitchSettings(
  app: CcSwitchSourceApp,
  json: string,
  category?: unknown
): {
  models: CcSwitchModel[]
  authentication: 'api' | 'official'
  claudeModelEnvironment?: Record<string, string>
  configuration: () => ApiConfiguration
} {
  let settings: Record<string, unknown>
  try {
    const parsed: unknown = JSON.parse(json)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error('Expected a CC Switch configuration object.')
    }
    settings = object(parsed)
  } catch {
    throw new Error('This provider has an invalid CC Switch configuration.')
  }
  const env = object(settings.env)
  if (app === 'claude') {
    const official =
      category === 'official' &&
      !nonempty(env.ANTHROPIC_BASE_URL) &&
      !nonempty(env.ANTHROPIC_AUTH_TOKEN) &&
      !nonempty(env.ANTHROPIC_API_KEY)
    const models = modelsFrom(app, settings, [
      settings.model,
      ...CC_SWITCH_CLAUDE_MODEL_ENV.map((key) => env[key])
    ])
    return {
      authentication: official ? 'official' : 'api',
      claudeModelEnvironment: Object.fromEntries(
        CC_SWITCH_CLAUDE_MODEL_ENV.flatMap((key) => {
          const value = nonempty(env[key])
          return value ? [[key, value]] : []
        })
      ),
      models: models.map((model) => {
        const field = CC_SWITCH_CLAUDE_MODEL_ENV.find(
          (key) => nonempty(env[key]) === model.id && nonempty(env[`${key}_NAME`])
        )
        const label = field && nonempty(env[`${field}_NAME`])
        return label && label.length <= 512 && !/\p{Cc}/u.test(label) ? { ...model, label } : model
      }),
      configuration() {
        const bearer = Boolean(nonempty(env.ANTHROPIC_AUTH_TOKEN))
        return {
          baseURL: endpoint(
            env.ANTHROPIC_BASE_URL ??
              (category === 'official' ? 'https://api.anthropic.com' : undefined),
            'anthropic'
          ),
          protocol: 'anthropic',
          key: secret(bearer ? env.ANTHROPIC_AUTH_TOKEN : env.ANTHROPIC_API_KEY),
          bearer
        }
      }
    }
  }
  if (app === 'gemini') {
    const official =
      category === 'official' &&
      !nonempty(env.GOOGLE_GEMINI_BASE_URL) &&
      !nonempty(env.GEMINI_API_KEY)
    const models = modelsFrom(app, settings, [
      env.GEMINI_MODEL,
      object(object(settings.config).model).name,
      settings.model
    ])
    const customHeaders = parseCcSwitchCustomHeaders(env.GEMINI_CLI_CUSTOM_HEADERS)
    return {
      authentication: official ? 'official' : 'api',
      models,
      configuration() {
        return {
          baseURL: endpoint(
            env.GOOGLE_GEMINI_BASE_URL ??
              (category === 'official' ? 'https://generativelanguage.googleapis.com' : undefined),
            'gemini'
          ),
          protocol: 'gemini',
          key: secret(env.GEMINI_API_KEY),
          bearer: false,
          ...(customHeaders ? { customHeaders } : {})
        }
      }
    }
  }
  const config = readCcSwitchCodexConfig(settings.config)
  const official =
    category === 'official' &&
    !config.baseURL &&
    !nonempty(object(settings.auth).OPENAI_API_KEY) &&
    !config.bearerToken
  return {
    authentication: official ? 'official' : 'api',
    models: modelsFrom(app, settings, [config.model, settings.model]),
    configuration() {
      const wire = config.wire ?? 'responses'
      if (wire !== 'responses' && wire !== 'chat' && wire !== 'chat_completions') {
        throw new Error('This provider uses an unsupported Codex API protocol.')
      }
      const protocol = wire === 'responses' ? 'responses' : 'chat-completions'
      return {
        baseURL: endpoint(
          config.baseURL ?? (category === 'official' ? 'https://api.openai.com/v1' : undefined),
          protocol
        ),
        protocol,
        key: secret(nonempty(object(settings.auth).OPENAI_API_KEY) ?? config.bearerToken),
        bearer: true
      }
    }
  }
}
