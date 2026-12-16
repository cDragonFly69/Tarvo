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

export const PiRuntime = {
  runtimeId: 'pi' as const,
  displayName: 'Pi Coding Agent',
  protocol: 'jsonl-rpc' as const,
  matches(agent: string | undefined): boolean {
    return agentRuntimeId(agent) === 'pi'
  }
}

export type PiToolKind = 'read' | 'edit' | 'write' | 'bash' | 'search' | 'extension'

const PI_SEARCH = new Set(['grep', 'find', 'ls'])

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

export function classifyPiTool(row: Activity): PiToolKind {
  const lower = row.call?.name.trim().toLowerCase() ?? ''
  if (lower === 'read') {
    return 'read'
  }
  if (lower === 'edit') {
    return 'edit'
  }
  if (lower === 'write') {
    return 'write'
  }
  if (lower === 'bash' || row.kind === 'command') {
    return 'bash'
  }
  if (PI_SEARCH.has(lower) || row.kind === 'exploration') {
    return 'search'
  }
  return 'extension'
}

export const PiEventMapper = {
  mapPair(pair: NativeChatToolPair, index: number): Activity {
    const { call, result } = pair
    const state = resolveLifecycle(pair)
    const lower = call?.name.trim().toLowerCase() ?? ''
    const category = call && nativeChatToolCategory(call.name, call.mcpIdentity, call.input)

    let kind: ActivityKind
    if (lower === 'bash' || category === 'unknown') {
      kind = 'command'
    } else if (lower === 'edit' || lower === 'write' || category === 'fileChange') {
      kind = 'file-change'
    } else if (
      lower === 'read' ||
      PI_SEARCH.has(lower) ||
      category === 'read' ||
      category === 'search' ||
      category === 'listFiles'
    ) {
      kind = 'exploration'
    } else if (call?.mcpIdentity || category === 'mcpToolCall') {
      kind = 'mcpToolCall'
    } else if (category === 'subAgentActivity') {
      kind = 'agent'
    } else {
      kind = category ?? 'item'
    }

    return {
      id: call?.callId ?? result?.callId ?? `pi:${index}`,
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

export const PiHistoryAdapter = {
  settleForReplay(items: Activity[]): Activity[] {
    return items.map((item) => (item.state === 'running' ? { ...item, state: 'unknown' } : item))
  }
}

export const PiAdapter: RuntimeActivityAdapter & { readonly runtimeId: AgentRuntimeId } = {
  runtimeId: 'pi',
  mapEvent: PiEventMapper.mapPair,
  project: (items) => items,
  history: PiHistoryAdapter.settleForReplay
}

export const piActivity: RuntimeActivityAdapter = PiAdapter
