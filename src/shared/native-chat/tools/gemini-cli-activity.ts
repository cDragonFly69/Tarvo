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

export const GeminiCliRuntime = {
  runtimeId: 'gemini-cli' as const,
  displayName: 'Google Gemini CLI',
  protocol: 'cli-json-stream' as const,
  matches(agent: string | undefined): boolean {
    return agentRuntimeId(agent) === 'gemini-cli'
  }
}

export type GeminiCliStepCategory =
  | 'exploration'
  | 'file-change'
  | 'shell'
  | 'google-search'
  | 'todo'
  | 'memory'
  | 'mcp'
  | 'tool'

const GEMINI_EXPLORATION = new Set([
  'read_file',
  'read_many_files',
  'glob',
  'grep',
  'search_file_content',
  'list_directory'
])
const GEMINI_FILE_CHANGE = new Set(['write_file', 'replace', 'edit_file'])
const GEMINI_SHELL = new Set(['run_shell_command', 'shell', 'execute'])
const GEMINI_WEB = new Set(['google_web_search', 'web_fetch', 'web_search'])
const GEMINI_TODO = new Set(['write_todos', 'todowrite'])
const GEMINI_MEMORY = new Set(['save_memory', 'memory'])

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

export function classifyGeminiCliStep(row: Activity): GeminiCliStepCategory {
  const lower = row.call?.name.trim().toLowerCase() ?? ''
  if (GEMINI_MEMORY.has(lower)) {
    return 'memory'
  }
  if (GEMINI_TODO.has(lower) || row.kind === 'plan') {
    return 'todo'
  }
  if (GEMINI_WEB.has(lower) || row.kind === 'web-search') {
    return 'google-search'
  }
  if (row.kind === 'mcpToolCall' || row.call?.mcpIdentity) {
    return 'mcp'
  }
  if (GEMINI_SHELL.has(lower) || row.kind === 'command') {
    return 'shell'
  }
  if (GEMINI_FILE_CHANGE.has(lower) || row.kind === 'file-change') {
    return 'file-change'
  }
  if (GEMINI_EXPLORATION.has(lower) || row.kind === 'exploration') {
    return 'exploration'
  }
  return 'tool'
}

export const GeminiCliEventMapper = {
  mapPair(pair: NativeChatToolPair, index: number): Activity {
    const { call, result } = pair
    const state = resolveLifecycle(pair)
    const lower = call?.name.trim().toLowerCase() ?? ''
    const category = call && nativeChatToolCategory(call.name, call.mcpIdentity, call.input)

    let kind: ActivityKind
    if (GEMINI_TODO.has(lower) || GEMINI_MEMORY.has(lower) || category === 'todoList') {
      kind = 'plan'
    } else if (call?.mcpIdentity || category === 'mcpToolCall') {
      kind = 'mcpToolCall'
    } else if (GEMINI_WEB.has(lower) || category === 'webSearch') {
      kind = 'web-search'
    } else if (GEMINI_SHELL.has(lower) || category === 'unknown') {
      kind = 'command'
    } else if (GEMINI_FILE_CHANGE.has(lower) || category === 'fileChange') {
      kind = 'file-change'
    } else if (
      GEMINI_EXPLORATION.has(lower) ||
      category === 'read' ||
      category === 'search' ||
      category === 'listFiles'
    ) {
      kind = 'exploration'
    } else {
      kind = category ?? 'item'
    }

    return {
      id: call?.callId ?? result?.callId ?? `gemini-cli:${index}`,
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

export const GeminiCliHistoryAdapter = {
  settleForReplay(items: Activity[]): Activity[] {
    return items.map((item) => (item.state === 'running' ? { ...item, state: 'unknown' } : item))
  }
}

export const GeminiCliAdapter: RuntimeActivityAdapter & { readonly runtimeId: AgentRuntimeId } = {
  runtimeId: 'gemini-cli',
  mapEvent: GeminiCliEventMapper.mapPair,
  project: (items) => items,
  history: GeminiCliHistoryAdapter.settleForReplay
}

export const geminiCliActivity: RuntimeActivityAdapter = GeminiCliAdapter
