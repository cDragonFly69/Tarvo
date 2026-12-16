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

export const CursorRuntime = {
  runtimeId: 'cursor' as const,
  displayName: 'Cursor Agent',
  protocol: 'acp' as const,
  matches(agent: string | undefined): boolean {
    return agentRuntimeId(agent) === 'cursor'
  }
}

export type CursorStepCategory =
  | 'plan'
  | 'todo'
  | 'task'
  | 'edit'
  | 'read'
  | 'shell'
  | 'web'
  | 'image'
  | 'mcp'
  | 'tool'

const CURSOR_PLAN = new Set(['cursor/create_plan', 'create_plan', 'plan'])
const CURSOR_TODO = new Set(['cursor/update_todos', 'update_todos', 'todowrite'])
const CURSOR_TASK = new Set(['cursor/task', 'task', 'subagent'])
const CURSOR_IMAGE = new Set(['cursor/generate_image', 'generate_image'])
const CURSOR_EDIT = new Set([
  'edit_file',
  'write_file',
  'strreplace',
  'apply_patch',
  'edit',
  'write'
])
const CURSOR_SHELL = new Set(['run_terminal_cmd', 'shell', 'bash', 'execute'])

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

export function classifyCursorStep(row: Activity): CursorStepCategory {
  const lower = row.call?.name.trim().toLowerCase() ?? ''
  if (CURSOR_PLAN.has(lower)) {
    return 'plan'
  }
  if (CURSOR_TODO.has(lower) || row.kind === 'plan') {
    return 'todo'
  }
  if (CURSOR_TASK.has(lower) || row.kind === 'agent') {
    return 'task'
  }
  if (CURSOR_IMAGE.has(lower)) {
    return 'image'
  }
  if (row.kind === 'mcpToolCall' || row.call?.mcpIdentity) {
    return 'mcp'
  }
  if (CURSOR_SHELL.has(lower) || row.kind === 'command') {
    return 'shell'
  }
  if (CURSOR_EDIT.has(lower) || row.kind === 'file-change') {
    return 'edit'
  }
  if (row.kind === 'web-search') {
    return 'web'
  }
  if (row.kind === 'exploration') {
    return 'read'
  }
  return 'tool'
}

export const CursorEventMapper = {
  mapPair(pair: NativeChatToolPair, index: number): Activity {
    const { call, result } = pair
    const state = resolveLifecycle(pair)
    const lower = call?.name.trim().toLowerCase() ?? ''
    const category = call && nativeChatToolCategory(call.name, call.mcpIdentity, call.input)

    let kind: ActivityKind
    if (CURSOR_TASK.has(lower) || category === 'subAgentActivity') {
      kind = 'agent'
    } else if (CURSOR_PLAN.has(lower) || CURSOR_TODO.has(lower) || category === 'todoList') {
      kind = 'plan'
    } else if (call?.mcpIdentity || category === 'mcpToolCall') {
      kind = 'mcpToolCall'
    } else if (CURSOR_SHELL.has(lower) || category === 'unknown') {
      kind = 'command'
    } else if (CURSOR_EDIT.has(lower) || category === 'fileChange') {
      kind = 'file-change'
    } else if (category === 'webSearch') {
      kind = 'web-search'
    } else if (category === 'read' || category === 'search' || category === 'listFiles') {
      kind = 'exploration'
    } else {
      kind = category ?? 'item'
    }

    return {
      id: call?.callId ?? result?.callId ?? `cursor:${index}`,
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

export const CursorHistoryAdapter = {
  settleForReplay(items: Activity[]): Activity[] {
    return items.map((item) => (item.state === 'running' ? { ...item, state: 'unknown' } : item))
  }
}

export const CursorAdapter: RuntimeActivityAdapter & { readonly runtimeId: AgentRuntimeId } = {
  runtimeId: 'cursor',
  mapEvent: CursorEventMapper.mapPair,
  project: (items) => items,
  history: CursorHistoryAdapter.settleForReplay
}

export const cursorActivity: RuntimeActivityAdapter = CursorAdapter
