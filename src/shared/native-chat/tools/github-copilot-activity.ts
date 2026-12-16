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

export const GitHubCopilotRuntime = {
  runtimeId: 'github-copilot' as const,
  displayName: 'GitHub Copilot',
  protocol: 'acp' as const,
  matches(agent: string | undefined): boolean {
    return agentRuntimeId(agent) === 'github-copilot'
  }
}

export type GitHubCopilotStepCategory =
  | 'shell'
  | 'edit'
  | 'view'
  | 'search'
  | 'github-mcp'
  | 'web'
  | 'tool'

const COPILOT_SHELL = new Set(['bash', 'powershell', 'shell', 'execute', 'run_shell'])
const COPILOT_EDIT = new Set(['edit', 'create', 'write', 'apply_patch', 'str_replace_editor'])
const COPILOT_VIEW = new Set(['view', 'read_file', 'read'])
const COPILOT_SEARCH = new Set(['grep', 'glob', 'search', 'list'])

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

export function classifyGitHubCopilotStep(row: Activity): GitHubCopilotStepCategory {
  const lower = row.call?.name.trim().toLowerCase() ?? ''
  if (row.kind === 'mcpToolCall' || row.call?.mcpIdentity || lower.startsWith('github-mcp')) {
    return 'github-mcp'
  }
  if (COPILOT_SHELL.has(lower) || row.kind === 'command') {
    return 'shell'
  }
  if (COPILOT_EDIT.has(lower) || row.kind === 'file-change') {
    return 'edit'
  }
  if (COPILOT_VIEW.has(lower)) {
    return 'view'
  }
  if (COPILOT_SEARCH.has(lower) || row.kind === 'exploration') {
    return 'search'
  }
  if (row.kind === 'web-search') {
    return 'web'
  }
  return 'tool'
}

export const GitHubCopilotEventMapper = {
  mapPair(pair: NativeChatToolPair, index: number): Activity {
    const { call, result } = pair
    const state = resolveLifecycle(pair)
    const lower = call?.name.trim().toLowerCase() ?? ''
    const category = call && nativeChatToolCategory(call.name, call.mcpIdentity, call.input)

    let kind: ActivityKind
    if (call?.mcpIdentity || lower.startsWith('github-mcp') || category === 'mcpToolCall') {
      kind = 'mcpToolCall'
    } else if (COPILOT_SHELL.has(lower) || category === 'unknown') {
      kind = 'command'
    } else if (COPILOT_EDIT.has(lower) || category === 'fileChange') {
      kind = 'file-change'
    } else if (
      COPILOT_VIEW.has(lower) ||
      COPILOT_SEARCH.has(lower) ||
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
      id: call?.callId ?? result?.callId ?? `copilot:${index}`,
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

export const GitHubCopilotHistoryAdapter = {
  settleForReplay(items: Activity[]): Activity[] {
    return items.map((item) => (item.state === 'running' ? { ...item, state: 'unknown' } : item))
  }
}

export const GitHubCopilotAdapter: RuntimeActivityAdapter & {
  readonly runtimeId: AgentRuntimeId
} = {
  runtimeId: 'github-copilot',
  mapEvent: GitHubCopilotEventMapper.mapPair,
  project: (items) => items,
  history: GitHubCopilotHistoryAdapter.settleForReplay
}

export const githubCopilotActivity: RuntimeActivityAdapter = GitHubCopilotAdapter
