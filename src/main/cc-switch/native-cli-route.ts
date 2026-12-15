import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { agentSessionAccountHomePath } from '../../shared/agent-session/lifecycle/accounts/agent-session-account-home'
import type { AgentSessionRecord } from '../../shared/agent-session/lifecycle/agent-session-record'
import {
  isCcSwitchEffort,
  isCcSwitchModelId,
  type CcSwitchProvider,
  type SessionEffectiveRouteResolution
} from '../../shared/cc-switch/cc-switch-types'
import { readCcSwitchCodexConfig, readCodexConfiguredEffort } from './cc-switch-codex-config'

type RouteRecord = Pick<
  AgentSessionRecord,
  'accountHome' | 'launchedAccount' | 'provider' | 'options' | 'ccSwitch'
>

function routeSource(base: string, providers: readonly CcSwitchProvider[], name?: string) {
  const fingerprint = createHash('sha256').update(base.replace(/\/+$/, '')).digest('hex')
  const matches = providers.filter((provider) => provider.endpointFingerprint === fingerprint)
  const match = matches.length === 1 ? matches[0] : undefined
  const host = URL.canParse(base) ? new URL(base).hostname : undefined
  return {
    providerId: match?.id,
    providerLabel: match?.name ?? ((name && /^[\w.-]{1,64}$/.test(name) ? name : host) || 'API'),
    source: 'native_api'
  }
}

function object(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? Object.fromEntries(Object.entries(value))
    : {}
}

function nonEmpty(value: unknown): string | undefined {
  if (typeof value !== 'string') {
    return undefined
  }
  const trimmed = value.trim()
  return trimmed || undefined
}

export function claudeNativeRoute(
  options: RouteRecord['options'],
  settings: unknown,
  providers: readonly CcSwitchProvider[],
  launchEnv: Readonly<Record<string, string | undefined>>
): SessionEffectiveRouteResolution | undefined {
  const config = object(settings)
  const env = { ...object(config.env), ...launchEnv }
  const base = nonEmpty(env.ANTHROPIC_BASE_URL)
  const alias = nonEmpty(options?.model) ?? nonEmpty(config.model) ?? nonEmpty(env.ANTHROPIC_MODEL)
  const family = typeof alias === 'string' && /^(sonnet|opus|haiku)(?:\[1m\])?$/i.exec(alias)?.[1]
  const candidate = family
    ? nonEmpty(env[`ANTHROPIC_DEFAULT_${family.toUpperCase()}_MODEL`])
    : undefined
  const mapped = isCcSwitchModelId(candidate) ? candidate : undefined
  const modelId = mapped ?? alias
  const effort = options?.effort ?? env.CLAUDE_CODE_EFFORT_LEVEL ?? config.effortLevel
  const apiKey = nonEmpty(env.ANTHROPIC_API_KEY)
  const authToken = nonEmpty(env.ANTHROPIC_AUTH_TOKEN)
  if (!base && !mapped && !apiKey && !authToken && !nonEmpty(config.apiKeyHelper)) {
    return undefined
  }
  return {
    ...routeSource(base ?? '', providers),
    ...(isCcSwitchModelId(modelId) && modelId !== authToken && modelId !== apiKey
      ? { modelId }
      : {}),
    ...(isCcSwitchEffort(effort) ? { effort } : {})
  }
}

export async function readNativeCliRoute(
  record: RouteRecord,
  providers: readonly CcSwitchProvider[],
  env: Readonly<Record<string, string | undefined>> = {},
  home = agentSessionAccountHomePath(record.launchedAccount?.accountHome ?? record.accountHome)
): Promise<SessionEffectiveRouteResolution | undefined> {
  if (!home || record.ccSwitch || (record.provider !== 'claude' && record.provider !== 'codex')) {
    return undefined
  }
  const claude = record.provider === 'claude'
  const source = await readFile(join(home, claude ? 'settings.json' : 'config.toml'), 'utf8').catch(
    (error: NodeJS.ErrnoException) => (error.code === 'ENOENT' ? '' : undefined)
  )
  if (source === undefined) {
    return undefined
  }
  if (claude) {
    let settings: unknown
    try {
      settings = source.trim() ? JSON.parse(source) : {}
    } catch {
      return undefined
    }
    return claudeNativeRoute(record.options, settings, providers, env)
  }
  let config: ReturnType<typeof readCcSwitchCodexConfig>
  try {
    config = readCcSwitchCodexConfig(source)
  } catch {
    return undefined
  }
  const base = nonEmpty(env.OPENAI_BASE_URL) || nonEmpty(config.baseURL)
  const provider = nonEmpty(config.provider)
  if (!base && (!provider || provider === 'openai')) {
    return undefined
  }
  const model = record.options?.model ?? config.model
  return {
    ...routeSource(base ?? '', providers, provider),
    ...(isCcSwitchModelId(model) ? { modelId: model } : {}),
    effort: record.options?.effort ?? readCodexConfiguredEffort(home)
  }
}
