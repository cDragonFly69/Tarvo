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

export const DeepSeekHarnessRuntime = {
  runtimeId: 'deepseek-harness' as const,
  displayName: 'DeepSeek Harness',
  protocol: 'acp' as const,
  matches(agent: string | undefined): boolean {
    return agentRuntimeId(agent) === 'deepseek-harness'
  }
}

export type DeepSeekHarnessStepCategory =
  | 'exploration'
  | 'file-change'
  | 'command'
  | 'plugin'
  | 'subagent'
  | 'compaction'
  | 'web-search'
  | 'tool'

const DSH_COMPACTION_NAMES = new Set([
  'compact',
  'compaction',
  'context_compact',
  'compact_context'
])
const DSH_SUBAGENT_NAMES = new Set(['subagent', 'spawn_agent', 'delegate', 'agent', 'task'])
const DSH_COMMAND_NAMES = new Set(['execute', 'bash', 'shell', 'run_command', 'terminal'])
const DSH_FILE_CHANGE_NAMES = new Set([
  'edit',
  'write',
  'patch',
  'apply_patch',
  'multi_edit',
  'write_file',
  'edit_file'
])
const DSH_EXPLORATION_NAMES = new Set([
  'read',
  'read_file',
  'view_file',
  'grep',
  'glob',
  'search',
  'list',
  'list_dir',
  'find_by_name'
])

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

export function classifyDeepSeekHarnessStep(row: Activity): DeepSeekHarnessStepCategory {
  const lowerName = row.call?.name.trim().toLowerCase() ?? ''
  if (DSH_COMPACTION_NAMES.has(lowerName)) {
    return 'compaction'
  }
  if (row.kind === 'agent' || DSH_SUBAGENT_NAMES.has(lowerName)) {
    return 'subagent'
  }
  if (row.kind === 'mcpToolCall' || row.call?.mcpIdentity || lowerName.startsWith('plugin:')) {
    return 'plugin'
  }
  if (row.kind === 'command') {
    return 'command'
  }
  if (row.kind === 'file-change') {
    return 'file-change'
  }
  if (row.kind === 'exploration') {
    return 'exploration'
  }
  if (row.kind === 'web-search') {
    return 'web-search'
  }
  return 'tool'
}

export const DeepSeekHarnessEventMapper = {
  mapPair(pair: NativeChatToolPair, index: number): Activity {
    const { call, result } = pair
    const state = resolveLifecycle(pair)
    const lowerName = call?.name.trim().toLowerCase() ?? ''
    const category = call && nativeChatToolCategory(call.name, call.mcpIdentity, call.input)

    let kind: ActivityKind
    if (DSH_COMPACTION_NAMES.has(lowerName)) {
      kind = 'plan'
    } else if (DSH_SUBAGENT_NAMES.has(lowerName) || category === 'subAgentActivity') {
      kind = 'agent'
    } else if (call?.mcpIdentity || lowerName.startsWith('plugin:') || category === 'mcpToolCall') {
      kind = 'mcpToolCall'
    } else if (DSH_COMMAND_NAMES.has(lowerName) || category === 'unknown') {
      kind = 'command'
    } else if (DSH_FILE_CHANGE_NAMES.has(lowerName) || category === 'fileChange') {
      kind = 'file-change'
    } else if (
      DSH_EXPLORATION_NAMES.has(lowerName) ||
      category === 'read' ||
      category === 'search' ||
      category === 'listFiles'
    ) {
      kind = 'exploration'
    } else if (category === 'webSearch') {
      kind = 'web-search'
    } else {
      kind = category ?? 'item'
    }

    return {
      id: call?.callId ?? result?.callId ?? `dsh:${index}`,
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

export const DeepSeekHarnessHistoryAdapter = {
  settleForReplay(items: Activity[]): Activity[] {
    return items.map((item) => (item.state === 'running' ? { ...item, state: 'unknown' } : item))
  }
}

export const DeepSeekHarnessAdapter: RuntimeActivityAdapter & {
  readonly runtimeId: AgentRuntimeId
} = {
  runtimeId: 'deepseek-harness',
  mapEvent: DeepSeekHarnessEventMapper.mapPair,
  // Preserve DSH's sequential step order without borrowing Codex exploration collapse or Claude parallel clipping.
  project: (items) => items,
  history: DeepSeekHarnessHistoryAdapter.settleForReplay
}

export const deepSeekHarnessActivity: RuntimeActivityAdapter = DeepSeekHarnessAdapter
