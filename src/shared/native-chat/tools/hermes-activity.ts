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

export const HermesRuntime = {
  runtimeId: 'hermes' as const,
  displayName: 'Hermes Agent',
  protocol: 'acp' as const,
  matches(agent: string | undefined): boolean {
    return agentRuntimeId(agent) === 'hermes'
  }
}

export type HermesStepCategory =
  | 'terminal'
  | 'exploration'
  | 'patch'
  | 'web'
  | 'delegate'
  | 'compress'
  | 'mcp'
  | 'tool'

const HERMES_TERMINAL = new Set(['terminal', 'execute_code', 'bash', 'execute'])
const HERMES_DELEGATE = new Set(['delegate_task', 'subagent', 'spawn_agent'])
const HERMES_COMPRESS = new Set(['compress', 'memory', 'compact'])
const HERMES_PATCH = new Set(['patch', 'write_file', 'edit_file'])
const HERMES_EXPLORE = new Set(['read_file', 'search_files', 'list_files', 'grep'])
const HERMES_WEB = new Set(['web_search', 'web_extract', 'browser_navigate'])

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

export function classifyHermesStep(row: Activity): HermesStepCategory {
  const lower = row.call?.name.trim().toLowerCase() ?? ''
  if (HERMES_COMPRESS.has(lower) || row.kind === 'plan') {
    return 'compress'
  }
  if (HERMES_DELEGATE.has(lower) || row.kind === 'agent') {
    return 'delegate'
  }
  if (row.kind === 'mcpToolCall' || row.call?.mcpIdentity) {
    return 'mcp'
  }
  if (HERMES_TERMINAL.has(lower) || row.kind === 'command') {
    return 'terminal'
  }
  if (HERMES_PATCH.has(lower) || row.kind === 'file-change') {
    return 'patch'
  }
  if (HERMES_WEB.has(lower) || row.kind === 'web-search') {
    return 'web'
  }
  if (HERMES_EXPLORE.has(lower) || row.kind === 'exploration') {
    return 'exploration'
  }
  return 'tool'
}

export const HermesEventMapper = {
  mapPair(pair: NativeChatToolPair, index: number): Activity {
    const { call, result } = pair
    const state = resolveLifecycle(pair)
    const lower = call?.name.trim().toLowerCase() ?? ''
    const category = call && nativeChatToolCategory(call.name, call.mcpIdentity, call.input)

    let kind: ActivityKind
    if (HERMES_COMPRESS.has(lower) || category === 'todoList') {
      kind = 'plan'
    } else if (HERMES_DELEGATE.has(lower) || category === 'subAgentActivity') {
      kind = 'agent'
    } else if (call?.mcpIdentity || category === 'mcpToolCall') {
      kind = 'mcpToolCall'
    } else if (HERMES_TERMINAL.has(lower) || category === 'unknown') {
      kind = 'command'
    } else if (HERMES_PATCH.has(lower) || category === 'fileChange') {
      kind = 'file-change'
    } else if (HERMES_WEB.has(lower) || category === 'webSearch') {
      kind = 'web-search'
    } else if (
      HERMES_EXPLORE.has(lower) ||
      category === 'read' ||
      category === 'search' ||
      category === 'listFiles'
    ) {
      kind = 'exploration'
    } else {
      kind = category ?? 'item'
    }

    return {
      id: call?.callId ?? result?.callId ?? `hermes:${index}`,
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

export const HermesHistoryAdapter = {
  settleForReplay(items: Activity[]): Activity[] {
    return items.map((item) => (item.state === 'running' ? { ...item, state: 'unknown' } : item))
  }
}

export const HermesAdapter: RuntimeActivityAdapter & { readonly runtimeId: AgentRuntimeId } = {
  runtimeId: 'hermes',
  mapEvent: HermesEventMapper.mapPair,
  project: (items) => items,
  history: HermesHistoryAdapter.settleForReplay
}

export const hermesActivity: RuntimeActivityAdapter = HermesAdapter
