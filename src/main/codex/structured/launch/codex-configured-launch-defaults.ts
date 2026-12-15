import type { AgentSessionModelOption } from '../../../../shared/agent-session/options/model-catalog/agent-session-model-option'
import type { CodexAppServerConnection } from '../../app-server/codex-app-server-connection-types'
import {
  isCodexRustStartupUnavailableError,
  parseCodexConfigReadViaRust,
  planCodexStartupViaRust
} from '../../app-server/rust-codex-startup-client'

// Cold-start budget avoids false 3s timeouts while still bounding slow app-servers.
export const CODEX_CONFIG_READ_COLD_START_TIMEOUT_MS = 15_000
export const CODEX_CONFIG_READ_WARM_TIMEOUT_MS = 8_000
export const CODEX_CONFIG_READ_TIMEOUT_MS = CODEX_CONFIG_READ_COLD_START_TIMEOUT_MS
const DEFAULT_MODEL_PROVIDER = 'openai'

export type CodexConfiguredLaunchDefaults = {
  model: string | null
  effort: string | null
  modelProvider: string
  personality?: string
  serviceTier?: string
}

function configuredText(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null
}

export function codexConfiguredLaunchDefaults(
  response: unknown
): CodexConfiguredLaunchDefaults | null {
  const config =
    typeof response === 'object' && response !== null && 'config' in response
      ? response.config
      : null
  if (typeof config !== 'object' || config === null || Array.isArray(config)) {
    return null
  }
  if (
    Object.entries(config).some(
      ([key, value]) =>
        [
          'model',
          'model_provider',
          'model_reasoning_effort',
          'personality',
          'service_tier'
        ].includes(key) &&
        value != null &&
        typeof value !== 'string'
    )
  ) {
    return null
  }
  const personality = 'personality' in config ? configuredText(config.personality) : null
  const serviceTier = 'service_tier' in config ? configuredText(config.service_tier) : null
  const provider = 'model_provider' in config ? config.model_provider : null
  if (provider != null && !configuredText(provider)) {
    return null
  }
  return {
    modelProvider: typeof provider === 'string' ? provider : DEFAULT_MODEL_PROVIDER,
    ...(personality ? { personality } : {}),
    ...(serviceTier ? { serviceTier } : {}),
    model: 'model' in config ? configuredText(config.model) : null,
    effort:
      'model_reasoning_effort' in config ? configuredText(config.model_reasoning_effort) : null
  }
}

export async function readCodexConfiguredLaunchDefaults(
  connection: Pick<CodexAppServerConnection, 'request'>,
  timeoutMs: number | null = CODEX_CONFIG_READ_TIMEOUT_MS,
  cwd?: string
): Promise<CodexConfiguredLaunchDefaults | null> {
  const plan = await planCodexStartupViaRust({
    callerTimeoutMs: timeoutMs,
    isColdStart: true,
    phase: 'config_read'
  })
  try {
    const response = await connection.request('config/read', cwd ? { cwd } : {}, {
      timeoutMs: timeoutMs === null ? null : plan.effectiveTimeoutMs
    })
    const parsed = await parseCodexConfigReadViaRust(response)
    return parsed.configuredDefaults
  } catch (error) {
    if (isCodexRustStartupUnavailableError(error)) {
      throw error
    }
    // Refusal and transport failure leave configuration unknown.
    return null
  }
}

/** Launches follow configured model/effort; model/list marks only Codex's recommendation. */
export function applyCodexConfiguredLaunchDefaults(
  models: AgentSessionModelOption[],
  configured: Pick<CodexConfiguredLaunchDefaults, 'model' | 'effort'> | null
): AgentSessionModelOption[] {
  const configuredModel = configured?.model
    ? models.find((model) => model.id === configured.model)
    : undefined
  if (configured?.model && !configuredModel) {
    // Codex runs a configured model the listing omits, so no listed row is what a launch runs.
    return models.map((model) => ({ ...model, isDefault: false }))
  }
  const defaultModel = configuredModel ?? models.find((model) => model.isDefault)
  const effort = configured?.effort ?? null
  const defaultEffort =
    effort && defaultModel?.efforts.some((choice) => choice.value === effort) ? effort : null
  if (!configuredModel && !defaultEffort) {
    return effort && defaultModel
      ? models.map((model) =>
          model === defaultModel ? { ...model, declaredDefaultEffort: null } : model
        )
      : models
  }
  return models.map((model) => {
    const isDefault = model === defaultModel
    return isDefault && defaultEffort
      ? { ...model, isDefault, defaultEffort, declaredDefaultEffort: defaultEffort }
      : { ...model, isDefault, ...(isDefault && effort ? { declaredDefaultEffort: null } : {}) }
  })
}
