// The host answers agentCliUpdate.check and agentCliUpdate.run.
export const AGENT_CLI_UPDATE_RUNTIME_CAPABILITY = 'agent-cli-update.v1' as const

/** Every agent whose own CLI a native chat or usage probe runs. */
export const AGENT_CLI_UPDATE_AGENTS = [
  'claude',
  'codex',
  'antigravity',
  'grok',
  'opencode',
  'opencode2',
  'omp',
  'copilot',
  'kimi',
  'cursor',
  'hermes',
  'goose',
  'aug',
  'kilo',
  'mimo-code',
  'qwen-code',
  'devin',
  'codebuddy'
] as const
export type AgentCliUpdateAgent = (typeof AGENT_CLI_UPDATE_AGENTS)[number]

/** What a check without `agents` answers, so clients that predate the list never see an agent they can't name. */
export const LEGACY_AGENT_CLI_UPDATE_AGENTS: readonly AgentCliUpdateAgent[] = ['claude', 'codex']

export function isAgentCliUpdateAgent(agent: string): agent is AgentCliUpdateAgent {
  return AGENT_CLI_UPDATE_AGENTS.some((known) => known === agent)
}

/** A model on Tavro's list that the installed CLI is too old to offer. */
export type AgentCliModelRequirement = {
  /** As the CLI lists it once supported. */
  id: string
  name: string
  minVersion: string
}

/** The user's own CLI on a host, with a newer release out; Tavro's own copies never appear here. */
export type AgentCliUpdate = {
  agent: AgentCliUpdateAgent
  installedVersion: string
  latestVersion: string
  /** What Update runs, or, when `runnable` is false, what the user runs themselves. */
  command: string
  runnable: boolean
  /** Newest first, each brought by the latest release; absent from hosts that predate it. */
  models?: AgentCliModelRequirement[]
}

export type AgentCliInstallSource = 'native' | 'npm' | 'homebrew' | 'winget' | 'other'

/** Every installed user CLI discovered on a host, whether up to date or behind. */
export type AgentCliInventoryEntry = {
  agent: AgentCliUpdateAgent
  installedVersion: string
  latestVersion: string | null
  updateAvailable: boolean
  installSource: AgentCliInstallSource
  program: string
  command?: string
  runnable?: boolean
}

export type AgentCliUpdateCheckResult = {
  updates: AgentCliUpdate[]
  installed: AgentCliInventoryEntry[]
}

export type AgentCliUpdateRunResult =
  | {
      ok: true
      installedVersion?: string | null
      latestVersion?: string | null
      registryBehindLatest?: boolean
      restartRequired?: boolean
    }
  /** `command` is set once Tavro ran one; absent when nothing ran or the host predates it. */
  | { ok: false; output: string; command?: string }
