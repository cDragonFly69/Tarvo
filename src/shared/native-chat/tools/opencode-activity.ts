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

export const OpenCodeRuntime = {
  runtimeId: 'opencode' as const,
  displayName: 'OpenCode',
  protocol: 'acp' as const,
  matches(agent: string | undefined): boolean {
    return agentRuntimeId(agent) === 'opencode'
  }
}

export type OpenCodeStepCategory =
  | 'exploration'
  | 'file-change'
  | 'bash'
  | 'web'
  | 'todo'
  | 'child-session'
  | 'mcp'
  | 'tool'

const OPENCODE_CHILD = new Set(['task', 'subagent', 'child_session'])
const OPENCODE_TODO = new Set(['todowrite', 'todoread'])
const OPENCODE_WEB = new Set(['webfetch', 'websearch'])
const OPENCODE_FILE = new Set(['edit', 'write', 'patch', 'apply_patch'])
const OPENCODE_EXPLORE = new Set(['read', 'glob', 'grep', 'list'])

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

export function classifyOpenCodeStep(row: Activity): OpenCodeStepCategory {
  const lower = row.call?.name.trim().toLowerCase() ?? ''
  if (row.kind === 'agent' || OPENCODE_CHILD.has(lower)) {
    return 'child-session'
  }
  if (row.kind === 'plan' || OPENCODE_TODO.has(lower)) {
    return 'todo'
  }
  if (row.kind === 'mcpToolCall' || row.call?.mcpIdentity) {
    return 'mcp'
  }
  if (row.kind === 'command' || lower === 'bash') {
    return 'bash'
  }
  if (row.kind === 'file-change' || OPENCODE_FILE.has(lower)) {
    return 'file-change'
  }
  if (row.kind === 'web-search' || OPENCODE_WEB.has(lower)) {
    return 'web'
  }
  if (row.kind === 'exploration' || OPENCODE_EXPLORE.has(lower)) {
    return 'exploration'
  }
  return 'tool'
}

export const OpenCodeEventMapper = {
  mapPair(pair: NativeChatToolPair, index: number): Activity {
    const { call, result } = pair
    const state = resolveLifecycle(pair)
    const lower = call?.name.trim().toLowerCase() ?? ''
    const category = call && nativeChatToolCategory(call.name, call.mcpIdentity, call.input)

    let kind: ActivityKind
    if (OPENCODE_CHILD.has(lower) || category === 'subAgentActivity') {
      kind = 'agent'
    } else if (OPENCODE_TODO.has(lower) || category === 'todoList') {
      kind = 'plan'
    } else if (call?.mcpIdentity || category === 'mcpToolCall') {
      kind = 'mcpToolCall'
    } else if (lower === 'bash' || category === 'unknown') {
      kind = 'command'
    } else if (OPENCODE_FILE.has(lower) || category === 'fileChange') {
      kind = 'file-change'
    } else if (OPENCODE_WEB.has(lower) || category === 'webSearch') {
      kind = 'web-search'
    } else if (
      OPENCODE_EXPLORE.has(lower) ||
      category === 'read' ||
      category === 'search' ||
      category === 'listFiles'
    ) {
      kind = 'exploration'
    } else {
      kind = category ?? 'item'
    }

    return {
      id: call?.callId ?? result?.callId ?? `opencode:${index}`,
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

export const OpenCodeHistoryAdapter = {
  settleForReplay(items: Activity[]): Activity[] {
    return items.map((item) => (item.state === 'running' ? { ...item, state: 'unknown' } : item))
  }
}

export const OpenCodeAdapter: RuntimeActivityAdapter & { readonly runtimeId: AgentRuntimeId } = {
  runtimeId: 'opencode',
  mapEvent: OpenCodeEventMapper.mapPair,
  project: (items) => items,
  history: OpenCodeHistoryAdapter.settleForReplay
}

export const opencodeActivity: RuntimeActivityAdapter = OpenCodeAdapter
