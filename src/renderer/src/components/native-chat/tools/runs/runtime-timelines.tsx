import {
  AGENT_RUNTIME_CAPABILITY_DECLARATIONS,
  type AgentRuntimeCapabilityDeclaration,
  type AgentRuntimeId
} from '../../../../../../shared/native-chat/agent-runtime'
import {
  claudeActivity,
  codexActivity,
  genericActivity,
  type Activity,
  type RuntimeActivityAdapter
} from '../../../../../../shared/native-chat/tools/runtime-activity'
import type { NativeChatThinkingStyle } from '../../messages/reasoning/native-chat-thinking-style'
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

export type TimelineProps = {
  rows: readonly Activity[]
  hiddenRunningCount: number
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

function unimplementedSlot(
  runtimeId: Exclude<AgentRuntimeId, 'codex' | 'claude-code'>,
  thinkingStyle: NativeChatThinkingStyle
): RuntimeTimelineRegistration {
  const declaration = AGENT_RUNTIME_CAPABILITY_DECLARATIONS[runtimeId]
  return {
    runtimeId,
    displayName: declaration.displayName,
    native: false,
    thinkingStyle,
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
  antigravity: unimplementedSlot('antigravity', 'gemini'),
  'gemini-cli': unimplementedSlot('gemini-cli', 'gemini'),
  'deepseek-harness': unimplementedSlot('deepseek-harness', 'deepseek'),
  opencode: unimplementedSlot('opencode', 'default'),
  hermes: unimplementedSlot('hermes', 'default'),
  pi: unimplementedSlot('pi', 'default'),
  cursor: unimplementedSlot('cursor', 'default'),
  'github-copilot': unimplementedSlot('github-copilot', 'default'),
  'grok-build': unimplementedSlot('grok-build', 'grok'),
  generic: unimplementedSlot('generic', 'default')
}
