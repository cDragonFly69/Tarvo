/** Tavro's Claude status hooks as a plugin folder, for a Claude whose config folder Tavro never hooked. */
export const CLAUDE_HOOK_PLUGIN_DIR_ENV = 'TAVRO_CLAUDE_HOOK_PLUGIN_DIR'

export const CLAUDE_HOOK_PLUGIN_NAME = 'tavro-status-hooks'

// Base64 of the fixed `$ProgressPreference='SilentlyContinue'; ` lead every Tavro -EncodedCommand hook starts with.
const TAVRO_ENCODED_HOOK_LEAD =
  'JABQAHIAbwBnAHIAZQBzAHMAUAByAGUAZgBlAHIAZQBuAGMAZQA9ACcAUwBpAGwAZQBuAHQAbAB5AEMAbwBuAHQAaQBuAHUAZQAnADsA'

/** Matches any Tavro-managed hook command in a settings file: script paths with either separator (JSON-escaped), the native .exe, encoded PowerShell. */
export const CLAUDE_MANAGED_HOOK_COMMAND_PATTERN = String.raw`\.tavro.{1,2}agent-hooks|tavro-agent-hook\.exe|-EncodedCommand ${TAVRO_ENCODED_HOOK_LEAD}`
