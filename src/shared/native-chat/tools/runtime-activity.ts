import { agentJournalToolCallLifecycle } from '../../agent-session/journal/agent-journal-tool-call-lifecycle'
import type {
  NativeChatBlock,
  NativeChatToolCallBlock,
  NativeChatToolResultBlock
} from '../native-chat-types'
import { pairToolBlocks, type NativeChatToolPair } from './native-chat-tool-pairs'
import { nativeChatToolCategory, type NativeChatToolCategory } from './native-chat-tool-icon'

export type ActivityState = 'running' | 'completed' | 'interrupted' | 'failed' | 'unknown'

export type ActivityKind =
  | NativeChatToolCategory
  | 'item'
  | 'exploration'
  | 'command'
  | 'file-change'
  | 'web-search'
  | 'plan'
  | 'agent'
  | 'tool_use'
  | 'tool_result'

export type Activity = {
  id: string
  call?: NativeChatToolCallBlock
  result?: NativeChatToolResultBlock
  state: ActivityState
  kind: ActivityKind
  count: number
  foldedCalls?: readonly NativeChatToolCallBlock[]
  exitCode?: number
  errorPreview?: string
}

export type RuntimeActivityProjection = {
  rows: readonly Activity[]
  hiddenRunningCount: number
  failedCount: number
  interruptedCount: number
  completedCount: number
  runningCount: number
}

const CODEX_SUBAGENT_NAMES = new Set([
  'spawn_agent',
  'wait_agent',
  'send_input',
  'close_agent',
  'resume_agent',
  'collab_agent_tool_call',
  'collabagenttoolcall'
])

const CODEX_PLAN_NAMES = new Set(['update_plan', 'plan'])

const CLAUDE_SUBAGENT_NAMES = new Set(['agent', 'task'])
const CLAUDE_PLAN_NAMES = new Set(['todowrite', 'taskcreate', 'taskupdate'])
const CLAUDE_FILE_CHANGE_NAMES = new Set(['edit', 'write', 'multiedit', 'notebookedit'])
const CLAUDE_WEB_NAMES = new Set(['websearch', 'webfetch'])

function lifecycle({ call, result }: NativeChatToolPair): ActivityState {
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

function firstErrorLine(output: string | undefined): string | undefined {
  if (!output) {
    return undefined
  }
  for (const rawLine of output.split(/\r?\n/)) {
    const trimmed = rawLine.trim()
    if (trimmed.length > 0) {
      return trimmed.length > 140 ? `${trimmed.slice(0, 139)}…` : trimmed
    }
  }
  return undefined
}

function activityId(pair: NativeChatToolPair, index: number): string {
  return pair.call?.callId ?? pair.result?.callId ?? `pair:${index}`
}

function codexItem(pair: NativeChatToolPair, index: number): Activity {
  const { call, result } = pair
  const state = lifecycle(pair)
  const lowerName = call?.name.trim().toLowerCase() ?? ''
  const category = call && nativeChatToolCategory(call.name, call.mcpIdentity, call.input)

  let kind: ActivityKind
  if (CODEX_SUBAGENT_NAMES.has(lowerName) || category === 'subAgentActivity') {
    kind = 'agent'
  } else if (CODEX_PLAN_NAMES.has(lowerName) || category === 'todoList') {
    kind = 'plan'
  } else if (call?.mcpIdentity || category === 'mcpToolCall') {
    kind = 'mcpToolCall'
  } else if (category === 'read' || category === 'search' || category === 'listFiles') {
    kind = 'exploration'
  } else if (category === 'unknown') {
    kind = 'command'
  } else if (category === 'fileChange') {
    kind = 'file-change'
  } else if (category === 'webSearch') {
    kind = 'web-search'
  } else {
    kind = category ?? 'item'
  }

  return {
    id: activityId(pair, index),
    call,
    result,
    kind,
    state,
    count: 1,
    ...(call?.exitCode !== undefined ? { exitCode: call.exitCode } : {}),
    ...(state === 'failed' ? { errorPreview: firstErrorLine(result?.output) } : {})
  }
}

function claudeBlock(pair: NativeChatToolPair, index: number): Activity {
  const { call, result } = pair
  const state = lifecycle(pair)
  const lowerName = call?.name.trim().toLowerCase() ?? ''

  let kind: ActivityKind
  if (!call) {
    kind = 'tool_result'
  } else if (CLAUDE_SUBAGENT_NAMES.has(lowerName)) {
    kind = 'agent'
  } else if (CLAUDE_PLAN_NAMES.has(lowerName)) {
    kind = 'plan'
  } else if (call.mcpIdentity) {
    kind = 'mcpToolCall'
  } else if (lowerName === 'bash') {
    kind = 'command'
  } else if (CLAUDE_FILE_CHANGE_NAMES.has(lowerName)) {
    kind = 'file-change'
  } else if (CLAUDE_WEB_NAMES.has(lowerName)) {
    kind = 'web-search'
  } else {
    kind = 'tool_use'
  }

  return {
    id: activityId(pair, index),
    call,
    result,
    kind,
    state,
    count: 1,
    ...(call?.exitCode !== undefined ? { exitCode: call.exitCode } : {}),
    ...(state === 'failed' ? { errorPreview: firstErrorLine(result?.output) } : {})
  }
}

function genericItem(pair: NativeChatToolPair, index: number): Activity {
  const { call, result } = pair
  const state = lifecycle(pair)
  const category = call && nativeChatToolCategory(call.name, call.mcpIdentity, call.input)
  return {
    id: activityId(pair, index),
    call,
    result,
    kind: category ?? 'item',
    state,
    count: 1,
    ...(call?.exitCode !== undefined ? { exitCode: call.exitCode } : {}),
    ...(state === 'failed' ? { errorPreview: firstErrorLine(result?.output) } : {})
  }
}

function projectCodex(items: Activity[]): Activity[] {
  const rows: Activity[] = []
  for (const item of items) {
    const last = rows.at(-1)
    if (
      item.kind === 'exploration' &&
      item.state === 'completed' &&
      last?.kind === 'exploration' &&
      last.state === 'completed'
    ) {
      const prevCalls = last.foldedCalls ?? (last.call ? [last.call] : [])
      const nextCalls = item.call ? [...prevCalls, item.call] : prevCalls
      rows[rows.length - 1] = {
        ...item,
        id: last.id,
        count: last.count + 1,
        foldedCalls: nextCalls
      }
    } else {
      rows.push(item)
    }
  }
  return rows
}

const CLAUDE_PREVIEW_LIMIT = 3

function projectClaude(items: Activity[]): Activity[] {
  // Detailed rows retain the complete sequence. Keep pending tools in the live preview.
  const pending = items.filter((item) => item.state === 'running')
  return pending.length ? pending.slice(0, CLAUDE_PREVIEW_LIMIT) : claudeHistory(items)
}

function claudeHistory(items: Activity[]): Activity[] {
  const settled = items.map(historyState)
  const exceptions = settled.filter(
    (item) => item.state === 'failed' || item.state === 'interrupted'
  )
  return (exceptions.length ? exceptions : settled).slice(-CLAUDE_PREVIEW_LIMIT)
}

function historyState(item: Activity): Activity {
  return item.state === 'running' ? { ...item, state: 'unknown' } : item
}

export type RuntimeActivityAdapter = {
  mapEvent: (pair: NativeChatToolPair, index: number) => Activity
  project: (items: Activity[]) => Activity[]
  history: (items: Activity[]) => Activity[]
  previewLimit?: number
}

export const codexActivity: RuntimeActivityAdapter = {
  mapEvent: codexItem,
  project: projectCodex,
  history: (items) => projectCodex(items.map(historyState))
}

export const claudeActivity: RuntimeActivityAdapter = {
  mapEvent: claudeBlock,
  project: projectClaude,
  history: claudeHistory,
  previewLimit: CLAUDE_PREVIEW_LIMIT
}

export const genericActivity: RuntimeActivityAdapter = {
  mapEvent: genericItem,
  project: (items) => items,
  history: (items) => items.map(historyState)
}

export function runtimeActivities(
  adapter: RuntimeActivityAdapter,
  blocks: readonly NativeChatBlock[],
  live: boolean
): Activity[] {
  const items = pairToolBlocks(blocks).map((pair, index) => adapter.mapEvent(pair, index))
  return live ? adapter.project(items) : adapter.history(items)
}

export function runtimeActivityProjection(
  adapter: RuntimeActivityAdapter,
  blocks: readonly NativeChatBlock[],
  live: boolean
): RuntimeActivityProjection {
  const raw = pairToolBlocks(blocks).map((pair, index) => adapter.mapEvent(pair, index))
  const settledOrLive = live ? raw : raw.map(historyState)
  const rows = live ? adapter.project(raw) : adapter.history(raw)

  let failedCount = 0
  let interruptedCount = 0
  let completedCount = 0
  let runningCount = 0
  for (const item of settledOrLive) {
    if (item.state === 'failed') {
      failedCount += 1
    } else if (item.state === 'interrupted') {
      interruptedCount += 1
    } else if (item.state === 'completed') {
      completedCount += 1
    } else if (item.state === 'running') {
      runningCount += 1
    }
  }

  const visibleRunning = rows.filter((row) => row.state === 'running').length
  const hiddenRunningCount = live ? Math.max(0, runningCount - visibleRunning) : 0

  return {
    rows,
    hiddenRunningCount,
    failedCount,
    interruptedCount,
    completedCount,
    runningCount
  }
}
