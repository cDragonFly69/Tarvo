import { agentJournalToolCallLifecycle } from '../../agent-session/journal/agent-journal-tool-call-lifecycle'
import { agentRuntimeId, type AgentRuntimeId } from '../agent-runtime'
import type { NativeChatSubagentState, NativeChatToolCallBlock } from '../native-chat-types'
import type { NativeChatToolPair } from './native-chat-tool-pairs'
import { nativeChatToolCategory } from './native-chat-tool-icon'
import type {
  Activity,
  ActivityKind,
  ActivityState,
  RuntimeActivityAdapter
} from './runtime-activity'

export type AntigravityPhase =
  | 'planning'
  | 'researching'
  | 'executing'
  | 'verifying'
  | 'reviewing'
  | 'completed'

export type AntigravityTaskStatus = 'pending' | 'in_progress' | 'done' | 'failed' | 'skipped'

export type AntigravityTaskItem = {
  readonly id: string
  readonly title: string
  readonly status: AntigravityTaskStatus
  readonly depth: number
}

export type AntigravityArtifactKind =
  | 'implementation-plan'
  | 'task-list'
  | 'walkthrough'
  | 'markdown'
  | 'code-diff'
  | 'screenshot'
  | 'browser-recording'
  | 'verification-report'

export type AntigravityArtifactItem = {
  readonly id: string
  readonly kind: AntigravityArtifactKind
  readonly title: string
  readonly path?: string
  readonly callId?: string
  readonly state: ActivityState
  readonly summary?: string
  readonly hunkCount?: number
}

export type AntigravityBrowserStep = {
  readonly id: string
  readonly action: string
  readonly url?: string
  readonly state: ActivityState
  readonly hasScreenshot: boolean
  readonly hasRecording: boolean
  readonly errorPreview?: string
}

export type AntigravityAgentManagerItem = {
  readonly id: string
  readonly label: string
  readonly state: ActivityState | NativeChatSubagentState
  readonly role?: string
  readonly errorPreview?: string
}

export type AntigravityTerminalStatus = 'completed' | 'failed' | 'interrupted'

export type AntigravityTimelineModel = {
  readonly currentPhase: AntigravityPhase | null
  readonly terminalStatus: AntigravityTerminalStatus | null
  readonly phaseTrail: readonly AntigravityPhase[]
  readonly tasks: readonly AntigravityTaskItem[]
  readonly artifacts: readonly AntigravityArtifactItem[]
  readonly browserSteps: readonly AntigravityBrowserStep[]
  readonly subagents: readonly AntigravityAgentManagerItem[]
}

export const AntigravityRuntime = {
  runtimeId: 'antigravity' as const,
  displayName: 'Google Antigravity',
  protocol: 'acp' as const,
  matches(agent: string | undefined): boolean {
    return agentRuntimeId(agent) === 'antigravity'
  }
}

export const AGY_PLAN_TOOLS = new Set([
  'update_steps',
  'task_boundary',
  'todowrite',
  'update_plan',
  'plan'
])
export const AGY_SUBAGENT_TOOLS = new Set(['invoke_subagent', 'spawn_agent', 'agent', 'task'])
const AGY_BROWSER_TOOL_PREFIXES = ['browser_', 'open_browser', 'read_browser', 'capture_browser']

export function resolveAntigravityLifecycle({ call, result }: NativeChatToolPair): ActivityState {
  const state = call && agentJournalToolCallLifecycle(call)
  if (state === 'interrupted') {
    return state
  }
  if (result?.isError || state === 'failed') {
    return 'failed'
  }
  if (result) {
    return 'completed'
  }
  return state ?? 'unknown'
}

export function firstAntigravityLine(output: string | undefined): string | undefined {
  if (!output) {
    return undefined
  }
  for (const raw of output.split(/\r?\n/)) {
    const trimmed = raw.trim()
    if (trimmed.length > 0) {
      return trimmed.length > 140 ? `${trimmed.slice(0, 139)}…` : trimmed
    }
  }
  return undefined
}

export function isAntigravityBrowserToolCall(call: NativeChatToolCallBlock | undefined): boolean {
  if (!call) {
    return false
  }
  const lower = call.name.trim().toLowerCase()
  if (AGY_BROWSER_TOOL_PREFIXES.some((prefix) => lower.startsWith(prefix))) {
    return true
  }
  return nativeChatToolCategory(call.name, call.mcpIdentity, call.input) === 'browser'
}

export const AntigravityEventMapper = {
  mapPair(pair: NativeChatToolPair, index: number): Activity {
    const { call, result } = pair
    const state = resolveAntigravityLifecycle(pair)
    const lowerName = call?.name.trim().toLowerCase() ?? ''
    const category = call && nativeChatToolCategory(call.name, call.mcpIdentity, call.input)

    let kind: ActivityKind
    if (AGY_SUBAGENT_TOOLS.has(lowerName) || category === 'subAgentActivity') {
      kind = 'agent'
    } else if (AGY_PLAN_TOOLS.has(lowerName) || category === 'todoList') {
      kind = 'plan'
    } else if (isAntigravityBrowserToolCall(call)) {
      kind = 'browser'
    } else if (call?.mcpIdentity || category === 'mcpToolCall') {
      kind = 'mcpToolCall'
    } else if (category === 'read' || category === 'search' || category === 'listFiles') {
      kind = 'exploration'
    } else if (category === 'fileChange') {
      kind = 'file-change'
    } else if (category === 'unknown') {
      kind = 'command'
    } else if (category === 'webSearch') {
      kind = 'web-search'
    } else {
      kind = category ?? 'item'
    }

    return {
      id: call?.callId ?? result?.callId ?? `agy:${index}`,
      call,
      result,
      state,
      kind,
      count: 1,
      ...(call?.exitCode !== undefined ? { exitCode: call.exitCode } : {}),
      ...(state === 'failed' ? { errorPreview: firstAntigravityLine(result?.output) } : {})
    }
  }
}

export const AntigravityHistoryAdapter = {
  settleForReplay(items: Activity[]): Activity[] {
    return items.map((item) => (item.state === 'running' ? { ...item, state: 'unknown' } : item))
  }
}

export const AntigravityAdapter: RuntimeActivityAdapter & {
  readonly runtimeId: AgentRuntimeId
} = {
  runtimeId: 'antigravity',
  mapEvent: AntigravityEventMapper.mapPair,
  project: (items) => items,
  history: AntigravityHistoryAdapter.settleForReplay
}

export const antigravityActivity: RuntimeActivityAdapter = AntigravityAdapter
