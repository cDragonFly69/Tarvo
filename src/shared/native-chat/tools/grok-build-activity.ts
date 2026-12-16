import { agentJournalToolCallLifecycle } from '../../agent-session/journal/agent-journal-tool-call-lifecycle'
import { agentRuntimeId, type AgentRuntimeId } from '../agent-runtime'
import type { NativeChatToolPair } from './native-chat-tool-pairs'
import { nativeChatToolCategory } from './native-chat-tool-icon'
import type {
  Activity,
  ActivityKind,
  ActivityState,
  RuntimeActivityAdapter
} from './runtime-activity'

export const GrokBuildRuntime = {
  runtimeId: 'grok-build' as const,
  displayName: 'Grok Build',
  protocol: 'acp' as const,
  matches(agent: string | undefined): boolean {
    return agentRuntimeId(agent) === 'grok-build'
  }
}

export type GrokBuildStepCategory =
  | 'shell'
  | 'file-change'
  | 'exploration'
  | 'web-x-search'
  | 'subagent'
  | 'goal'
  | 'mcp'
  | 'tool'

const GROK_SUBAGENT = new Set(['subagent', 'spawn_agent', 'agent', 'task'])
const GROK_GOAL = new Set(['thread_goal', 'update_goal', 'update_plan', 'todowrite'])
const GROK_WEB = new Set(['web_search', 'x_search', 'browse_page', 'web_fetch'])

function resolveLifecycle({ call, result }: NativeChatToolPair): ActivityState {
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

function firstLine(output: string | undefined): string | undefined {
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

export function classifyGrokBuildStep(row: Activity): GrokBuildStepCategory {
  const lower = row.call?.name.trim().toLowerCase() ?? ''
  if (GROK_SUBAGENT.has(lower) || row.kind === 'agent') {
    return 'subagent'
  }
  if (GROK_GOAL.has(lower) || row.kind === 'plan') {
    return 'goal'
  }
  if (GROK_WEB.has(lower) || row.kind === 'web-search') {
    return 'web-x-search'
  }
  if (row.kind === 'mcpToolCall' || row.call?.mcpIdentity) {
    return 'mcp'
  }
  if (row.kind === 'command') {
    return 'shell'
  }
  if (row.kind === 'file-change') {
    return 'file-change'
  }
  if (row.kind === 'exploration') {
    return 'exploration'
  }
  return 'tool'
}

export const GrokBuildEventMapper = {
  mapPair(pair: NativeChatToolPair, index: number): Activity {
    const { call, result } = pair
    const state = resolveLifecycle(pair)
    const lower = call?.name.trim().toLowerCase() ?? ''
    const category = call && nativeChatToolCategory(call.name, call.mcpIdentity, call.input)

    let kind: ActivityKind
    if (GROK_SUBAGENT.has(lower) || category === 'subAgentActivity') {
      kind = 'agent'
    } else if (GROK_GOAL.has(lower) || category === 'todoList') {
      kind = 'plan'
    } else if (GROK_WEB.has(lower) || category === 'webSearch') {
      kind = 'web-search'
    } else if (call?.mcpIdentity || category === 'mcpToolCall') {
      kind = 'mcpToolCall'
    } else if (category === 'unknown') {
      kind = 'command'
    } else if (category === 'fileChange') {
      kind = 'file-change'
    } else if (category === 'read' || category === 'search' || category === 'listFiles') {
      kind = 'exploration'
    } else {
      kind = category ?? 'item'
    }

    return {
      id: call?.callId ?? result?.callId ?? `grok:${index}`,
      call,
      result,
      state,
      kind,
      count: 1,
      ...(call?.exitCode !== undefined ? { exitCode: call.exitCode } : {}),
      ...(state === 'failed' ? { errorPreview: firstLine(result?.output) } : {})
    }
  }
}

export const GrokBuildHistoryAdapter = {
  settleForReplay(items: Activity[]): Activity[] {
    return items.map((item) => (item.state === 'running' ? { ...item, state: 'unknown' } : item))
  }
}

export const GrokBuildAdapter: RuntimeActivityAdapter & { readonly runtimeId: AgentRuntimeId } = {
  runtimeId: 'grok-build',
  mapEvent: GrokBuildEventMapper.mapPair,
  project: (items) => items,
  history: GrokBuildHistoryAdapter.settleForReplay
}

export const grokBuildActivity: RuntimeActivityAdapter = GrokBuildAdapter
