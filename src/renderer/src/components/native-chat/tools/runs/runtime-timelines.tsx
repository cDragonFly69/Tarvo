import {
  AGENT_RUNTIME_CAPABILITY_DECLARATIONS,
  type AgentRuntimeCapabilityDeclaration,
  type AgentRuntimeId
} from '../../../../../../shared/native-chat/agent-runtime'
import type {
  NativeChatBlock,
  NativeChatSubagentGroupBlock
} from '../../../../../../shared/native-chat/native-chat-types'
import { antigravityActivity } from '../../../../../../shared/native-chat/tools/antigravity-activity'
import { cursorActivity } from '../../../../../../shared/native-chat/tools/cursor-activity'
import { deepSeekHarnessActivity } from '../../../../../../shared/native-chat/tools/deepseek-harness-activity'
import { geminiCliActivity } from '../../../../../../shared/native-chat/tools/gemini-cli-activity'
import { githubCopilotActivity } from '../../../../../../shared/native-chat/tools/github-copilot-activity'
import { grokBuildActivity } from '../../../../../../shared/native-chat/tools/grok-build-activity'
import { hermesActivity } from '../../../../../../shared/native-chat/tools/hermes-activity'
import { opencodeActivity } from '../../../../../../shared/native-chat/tools/opencode-activity'
import { piActivity } from '../../../../../../shared/native-chat/tools/pi-activity'
import {
  claudeActivity,
  codexActivity,
  genericActivity,
  type Activity,
  type RuntimeActivityAdapter
} from '../../../../../../shared/native-chat/tools/runtime-activity'
import type { NativeChatThinkingStyle } from '../../messages/reasoning/native-chat-thinking-style'
import {
  AntigravityTimelineRenderer,
  antigravityInteractionPolicy,
  renderAntigravityCompletion,
  renderAntigravityError,
  renderAntigravityHistorySummary,
  renderAntigravityProgress,
  renderAntigravityToolRow
} from './antigravity-native-timeline'
import {
  ClaudeCodeTimeline,
  claudeCodeInteractionPolicy,
  renderClaudeCodeCompletion,
  renderClaudeCodeError,
  renderClaudeCodeHistorySummary,
  renderClaudeCodeProgress,
  renderClaudeCodeToolRow
} from './claude-code-native-timeline'
import {
  CodexTimeline,
  codexInteractionPolicy,
  renderCodexCompletion,
  renderCodexError,
  renderCodexHistorySummary,
  renderCodexProgress,
  renderCodexToolRow
} from './codex-native-timeline'
import {
  CursorTimelineRenderer,
  cursorInteractionPolicy,
  renderCursorCompletion,
  renderCursorError,
  renderCursorHistorySummary,
  renderCursorProgress,
  renderCursorToolRow
} from './cursor-native-timeline'
import {
  DeepSeekHarnessTimelineRenderer,
  deepSeekHarnessInteractionPolicy,
  renderDeepSeekHarnessCompletion,
  renderDeepSeekHarnessError,
  renderDeepSeekHarnessHistorySummary,
  renderDeepSeekHarnessProgress,
  renderDeepSeekHarnessToolRow
} from './deepseek-harness-native-timeline'
import {
  GeminiCliTimelineRenderer,
  geminiCliInteractionPolicy,
  renderGeminiCliCompletion,
  renderGeminiCliError,
  renderGeminiCliHistorySummary,
  renderGeminiCliProgress,
  renderGeminiCliToolRow
} from './gemini-cli-native-timeline'
import {
  GitHubCopilotTimelineRenderer,
  githubCopilotInteractionPolicy,
  renderGitHubCopilotCompletion,
  renderGitHubCopilotError,
  renderGitHubCopilotHistorySummary,
  renderGitHubCopilotProgress,
  renderGitHubCopilotToolRow
} from './github-copilot-native-timeline'
import {
  GrokBuildTimelineRenderer,
  grokBuildInteractionPolicy,
  renderGrokBuildCompletion,
  renderGrokBuildError,
  renderGrokBuildHistorySummary,
  renderGrokBuildProgress,
  renderGrokBuildToolRow
} from './grok-build-native-timeline'
import {
  HermesTimelineRenderer,
  hermesInteractionPolicy,
  renderHermesCompletion,
  renderHermesError,
  renderHermesHistorySummary,
  renderHermesProgress,
  renderHermesToolRow
} from './hermes-native-timeline'
import {
  OpenCodeTimelineRenderer,
  openCodeInteractionPolicy,
  renderOpenCodeCompletion,
  renderOpenCodeError,
  renderOpenCodeHistorySummary,
  renderOpenCodeProgress,
  renderOpenCodeToolRow
} from './opencode-native-timeline'
import {
  PiTimelineRenderer,
  piInteractionPolicy,
  renderPiCompletion,
  renderPiError,
  renderPiHistorySummary,
  renderPiProgress,
  renderPiToolRow
} from './pi-native-timeline'

export type TimelineProps = {
  rows: readonly Activity[]
  hiddenRunningCount: number
  blocks?: readonly NativeChatBlock[]
  subagentGroups?: readonly NativeChatSubagentGroupBlock[]
  live: boolean
  open: boolean
  toggle: () => void
  title: string
  summary: string
  duration: string | null
  failed: number
  interrupted: number
  children: React.ReactNode
}

export type RuntimeTimelineInteractionPolicy = {
  readonly autoExpandLive: boolean
  readonly foldOnSettle: boolean
  readonly keepOpenOnError: boolean
  readonly preserveUserDisclosure: boolean
}

export type RuntimeTimelineRegistration = {
  readonly runtimeId: AgentRuntimeId
  readonly displayName: string
  readonly native: boolean
  readonly thinkingStyle: NativeChatThinkingStyle
  readonly adapter: RuntimeActivityAdapter
  readonly Timeline: ((props: TimelineProps) => React.JSX.Element) | null
  readonly renderToolRow: ((row: Activity, index: number) => React.JSX.Element | null) | null
  readonly renderProgress:
    | ((title: string, summary: string, live: boolean) => React.JSX.Element)
    | null
  readonly renderCompletion: ((duration: string | null) => React.JSX.Element | null) | null
  readonly renderError: ((row: Activity | undefined) => React.JSX.Element | null) | null
  readonly renderHistorySummary: (rows: readonly Activity[], summary: string) => string
  readonly interactionPolicy: RuntimeTimelineInteractionPolicy
  readonly capabilities: AgentRuntimeCapabilityDeclaration
}

const GENERIC_INTERACTION_POLICY: RuntimeTimelineInteractionPolicy = {
  autoExpandLive: true,
  foldOnSettle: true,
  keepOpenOnError: false,
  preserveUserDisclosure: true
}

function genericFallbackSlot(): RuntimeTimelineRegistration {
  const declaration = AGENT_RUNTIME_CAPABILITY_DECLARATIONS.generic
  return {
    runtimeId: 'generic',
    displayName: declaration.displayName,
    native: false,
    thinkingStyle: 'default',
    adapter: genericActivity,
    Timeline: null,
    renderToolRow: null,
    renderProgress: null,
    renderCompletion: null,
    renderError: null,
    renderHistorySummary: (_rows, summary) => summary,
    interactionPolicy: GENERIC_INTERACTION_POLICY,
    capabilities: declaration
  }
}

export const runtimeTimelines: Readonly<Record<AgentRuntimeId, RuntimeTimelineRegistration>> = {
  codex: {
    runtimeId: 'codex',
    displayName: AGENT_RUNTIME_CAPABILITY_DECLARATIONS.codex.displayName,
    native: true,
    thinkingStyle: 'gpt',
    adapter: codexActivity,
    Timeline: CodexTimeline,
    renderToolRow: renderCodexToolRow,
    renderProgress: (title, _summary, live) => renderCodexProgress(title, live),
    renderCompletion: renderCodexCompletion,
    renderError: renderCodexError,
    renderHistorySummary: renderCodexHistorySummary,
    interactionPolicy: codexInteractionPolicy,
    capabilities: AGENT_RUNTIME_CAPABILITY_DECLARATIONS.codex
  },
  'claude-code': {
    runtimeId: 'claude-code',
    displayName: AGENT_RUNTIME_CAPABILITY_DECLARATIONS['claude-code'].displayName,
    native: true,
    thinkingStyle: 'claude',
    adapter: claudeActivity,
    Timeline: ClaudeCodeTimeline,
    renderToolRow: renderClaudeCodeToolRow,
    renderProgress: renderClaudeCodeProgress,
    renderCompletion: renderClaudeCodeCompletion,
    renderError: renderClaudeCodeError,
    renderHistorySummary: renderClaudeCodeHistorySummary,
    interactionPolicy: claudeCodeInteractionPolicy,
    capabilities: AGENT_RUNTIME_CAPABILITY_DECLARATIONS['claude-code']
  },
  antigravity: {
    runtimeId: 'antigravity',
    displayName: AGENT_RUNTIME_CAPABILITY_DECLARATIONS.antigravity.displayName,
    native: true,
    thinkingStyle: 'gemini',
    adapter: antigravityActivity,
    Timeline: AntigravityTimelineRenderer,
    renderToolRow: renderAntigravityToolRow,
    renderProgress: renderAntigravityProgress,
    renderCompletion: renderAntigravityCompletion,
    renderError: renderAntigravityError,
    renderHistorySummary: renderAntigravityHistorySummary,
    interactionPolicy: antigravityInteractionPolicy,
    capabilities: AGENT_RUNTIME_CAPABILITY_DECLARATIONS.antigravity
  },
  'gemini-cli': {
    runtimeId: 'gemini-cli',
    displayName: AGENT_RUNTIME_CAPABILITY_DECLARATIONS['gemini-cli'].displayName,
    native: true,
    thinkingStyle: 'gemini',
    adapter: geminiCliActivity,
    Timeline: GeminiCliTimelineRenderer,
    renderToolRow: renderGeminiCliToolRow,
    renderProgress: renderGeminiCliProgress,
    renderCompletion: renderGeminiCliCompletion,
    renderError: renderGeminiCliError,
    renderHistorySummary: renderGeminiCliHistorySummary,
    interactionPolicy: geminiCliInteractionPolicy,
    capabilities: AGENT_RUNTIME_CAPABILITY_DECLARATIONS['gemini-cli']
  },
  'deepseek-harness': {
    runtimeId: 'deepseek-harness',
    displayName: AGENT_RUNTIME_CAPABILITY_DECLARATIONS['deepseek-harness'].displayName,
    native: true,
    thinkingStyle: 'deepseek',
    adapter: deepSeekHarnessActivity,
    Timeline: DeepSeekHarnessTimelineRenderer,
    renderToolRow: renderDeepSeekHarnessToolRow,
    renderProgress: renderDeepSeekHarnessProgress,
    renderCompletion: renderDeepSeekHarnessCompletion,
    renderError: renderDeepSeekHarnessError,
    renderHistorySummary: renderDeepSeekHarnessHistorySummary,
    interactionPolicy: deepSeekHarnessInteractionPolicy,
    capabilities: AGENT_RUNTIME_CAPABILITY_DECLARATIONS['deepseek-harness']
  },
  opencode: {
    runtimeId: 'opencode',
    displayName: AGENT_RUNTIME_CAPABILITY_DECLARATIONS.opencode.displayName,
    native: true,
    thinkingStyle: 'default',
    adapter: opencodeActivity,
    Timeline: OpenCodeTimelineRenderer,
    renderToolRow: renderOpenCodeToolRow,
    renderProgress: renderOpenCodeProgress,
    renderCompletion: renderOpenCodeCompletion,
    renderError: renderOpenCodeError,
    renderHistorySummary: renderOpenCodeHistorySummary,
    interactionPolicy: openCodeInteractionPolicy,
    capabilities: AGENT_RUNTIME_CAPABILITY_DECLARATIONS.opencode
  },
  hermes: {
    runtimeId: 'hermes',
    displayName: AGENT_RUNTIME_CAPABILITY_DECLARATIONS.hermes.displayName,
    native: true,
    thinkingStyle: 'default',
    adapter: hermesActivity,
    Timeline: HermesTimelineRenderer,
    renderToolRow: renderHermesToolRow,
    renderProgress: renderHermesProgress,
    renderCompletion: renderHermesCompletion,
    renderError: renderHermesError,
    renderHistorySummary: renderHermesHistorySummary,
    interactionPolicy: hermesInteractionPolicy,
    capabilities: AGENT_RUNTIME_CAPABILITY_DECLARATIONS.hermes
  },
  pi: {
    runtimeId: 'pi',
    displayName: AGENT_RUNTIME_CAPABILITY_DECLARATIONS.pi.displayName,
    native: true,
    thinkingStyle: 'default',
    adapter: piActivity,
    Timeline: PiTimelineRenderer,
    renderToolRow: renderPiToolRow,
    renderProgress: renderPiProgress,
    renderCompletion: renderPiCompletion,
    renderError: renderPiError,
    renderHistorySummary: renderPiHistorySummary,
    interactionPolicy: piInteractionPolicy,
    capabilities: AGENT_RUNTIME_CAPABILITY_DECLARATIONS.pi
  },
  cursor: {
    runtimeId: 'cursor',
    displayName: AGENT_RUNTIME_CAPABILITY_DECLARATIONS.cursor.displayName,
    native: true,
    thinkingStyle: 'default',
    adapter: cursorActivity,
    Timeline: CursorTimelineRenderer,
    renderToolRow: renderCursorToolRow,
    renderProgress: renderCursorProgress,
    renderCompletion: renderCursorCompletion,
    renderError: renderCursorError,
    renderHistorySummary: renderCursorHistorySummary,
    interactionPolicy: cursorInteractionPolicy,
    capabilities: AGENT_RUNTIME_CAPABILITY_DECLARATIONS.cursor
  },
  'github-copilot': {
    runtimeId: 'github-copilot',
    displayName: AGENT_RUNTIME_CAPABILITY_DECLARATIONS['github-copilot'].displayName,
    native: true,
    thinkingStyle: 'default',
    adapter: githubCopilotActivity,
    Timeline: GitHubCopilotTimelineRenderer,
    renderToolRow: renderGitHubCopilotToolRow,
    renderProgress: renderGitHubCopilotProgress,
    renderCompletion: renderGitHubCopilotCompletion,
    renderError: renderGitHubCopilotError,
    renderHistorySummary: renderGitHubCopilotHistorySummary,
    interactionPolicy: githubCopilotInteractionPolicy,
    capabilities: AGENT_RUNTIME_CAPABILITY_DECLARATIONS['github-copilot']
  },
  'grok-build': {
    runtimeId: 'grok-build',
    displayName: AGENT_RUNTIME_CAPABILITY_DECLARATIONS['grok-build'].displayName,
    native: true,
    thinkingStyle: 'grok',
    adapter: grokBuildActivity,
    Timeline: GrokBuildTimelineRenderer,
    renderToolRow: renderGrokBuildToolRow,
    renderProgress: renderGrokBuildProgress,
    renderCompletion: renderGrokBuildCompletion,
    renderError: renderGrokBuildError,
    renderHistorySummary: renderGrokBuildHistorySummary,
    interactionPolicy: grokBuildInteractionPolicy,
    capabilities: AGENT_RUNTIME_CAPABILITY_DECLARATIONS['grok-build']
  },
  generic: genericFallbackSlot()
}
