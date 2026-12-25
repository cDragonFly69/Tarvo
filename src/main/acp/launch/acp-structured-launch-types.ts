import type { AgentSessionAccountHome } from '../../../shared/agent-session/lifecycle/accounts/agent-session-account-home'
import type { CcSwitchRouteBinding } from '../../../shared/cc-switch/cc-switch-types'
import type { McpServer } from '../generated/acp-protocol.generated'
import type {
  StructuredAgentCommand,
  StructuredAgentCommandSettings,
  StructuredAgentResolutionOperation
} from '../../native-chat/agent-launch/structured-agent-command-resolution'
import type { AntigravityChatAuthConfig } from '../../../shared/agent-accounts/antigravity/antigravity-chat-auth-config'
import type { GlobalSettings } from '../../../shared/settings/global-settings-types'
import type { resolveCliCommand } from '../../../shared/shell/command-resolution/node-cli-command-resolution'
import type { AgentCliVersionReader } from '../../agent-launch/preflight/agent-cli-version-probe'
import type { AcpLaunchSpec } from './acp-launch-contract'
import type { SavedProviderTurnReads } from '../../native-chat/agent-session-journal/journal-provider-turn-saved'
import type { AcpLaunchVisualsDeps } from './acp-structured-launch-skill-roots'
import type { AcpInstructionsLaunch } from './acp-instructions'
import type { buildCcSwitchAntigravityLaunch } from '../../cc-switch/cc-switch-antigravity-launch'
import type { DshCcSwitchProviderPatch } from '../../dsh/dsh-cc-switch-launch-env'

export type AcpStructuredLaunch = StructuredAgentCommand & {
  spec: AcpLaunchSpec
  antigravityChatAuth?: AntigravityChatAuthConfig
  args: string[]
  cwd: string
  /** Sealed for spawns; recovery reads use the unsealed agent environment. */
  env: Record<string, string>
  envToDelete: string[]
  fullAccess: boolean
  /** A tool-free run (`StructuredAgentLaunchBasis.toolFree`) and the empty folder it starts in. */
  toolFree?: { cwd: string }
  /** See `AcpInstructionsLaunch`. */
  sessionMeta?: Record<string, unknown>
  sessionMetaOnReopen?: true
  takesSessionMeta?: AcpInstructionsLaunch['takesSessionMeta']
  sessionMetaOptional?: true
  aroundSessionOpen?: AcpInstructionsLaunch['aroundSessionOpen']
  release?: AcpInstructionsLaunch['release']
  /** The bot's own tools and `spec.ownMcpServers`, opened with each session; absent: none. */
  mcpServers?: McpServer[]
  /** The saved model the launch line carries. */
  launchModel?: string
  /** The launched program's version, when its check or managed release names it. */
  version?: string
  /** The home this launch moved the chat to, which the chat keeps from now on. */
  launchedAccountHome?: AgentSessionAccountHome
  /** Shield may keep these launch-resolved key names. Never a system variable. */
  shieldExtraEnvKeys?: readonly string[]
  resume: {
    sessionId: string
    key: string
    /** A chat-created session with no exchanged turn may never have been saved. */
    mayBeUnsaved: () => Promise<boolean>
    /** The writer decides which lost conversations still need warning rows. */
    lossKeys: readonly string[]
  } | null
}

export type AcpStructuredLaunchPartDeps = {
  savedSession: SavedProviderTurnReads
  resolveCommand?: typeof resolveCliCommand
  homePath?: string
  inheritedEnv?: NodeJS.ProcessEnv
  probeVersion?: AgentCliVersionReader
  dataDirectory: string
} & Pick<AcpLaunchVisualsDeps, 'logger'>

export type AcpLaunchSettings = StructuredAgentCommandSettings &
  Partial<Pick<GlobalSettings, 'antigravityChatAuth'>>

export type AcpLaunchInvocationDeps = {
  operation?: StructuredAgentResolutionOperation
  /** Reread per acquisition. */
  resolveEnvironment: () => Promise<Record<string, string>>
  resolveLaunchEnv?: (agent: string) => Record<string, string>
  /** Reread per acquisition; absent uses the stock command. */
  resolveCommandSettings?: () => AcpLaunchSettings
  /** Optional environment refresh after a missing-program lookup. */
  refreshEnvironmentAfterMiss?: (askedAt: number) => Promise<void>
  /** Resolves relative PATH entries against the launch directory. */
  resolveWorkingDirectory?: () => Promise<string> | string
  ccSwitchRoute?: CcSwitchRouteBinding
  buildCcSwitchAntigravityLaunch?: typeof buildCcSwitchAntigravityLaunch
} & Pick<
  AcpStructuredLaunchPartDeps,
  'resolveCommand' | 'homePath' | 'inheritedEnv' | 'dataDirectory'
>

/** What a launch runs, and the spec of the backend the account home pins. */
export type AcpLaunchInvocation = StructuredAgentCommand & {
  /** The managed release's version, when the launch runs one. */
  version?: string
  env: Record<string, string>
  envToDelete: string[]
  spec: AcpLaunchSpec
  antigravityChatAuth?: AntigravityChatAuthConfig
  /** Safe DeepSeek key variable resolved for this launch, when one was injected. */
  dshApiKeyEnv?: string
  /** All safe DeepSeek key variables resolved for this launch (including Tavro override env). */
  dshShieldEnvKeys?: readonly string[]
  /** Ephemeral `llm-pi-ai` patch overlay for a bound DeepSeek CC Switch provider. */
  dshProviderPatch?: DshCcSwitchProviderPatch
}
