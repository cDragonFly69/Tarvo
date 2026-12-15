import { isToolCallBlock, type NativeChatBlock } from '../native-chat-types'
import {
  nativeChatToolCategory,
  type NativeChatToolCategory,
  type NativeChatToolCategoryCall
} from './native-chat-tool-icon'
import {
  nativeChatToolRunOutcome,
  type NativeChatToolRunOutcome
} from './native-chat-tool-run-outcome'

/** Compact categories the tool-run summary chips display, in drawing order. */
export type NativeChatToolRunCategory = 'read' | 'edit' | 'command' | 'search' | 'other'

export const NATIVE_CHAT_TOOL_RUN_CATEGORY_ORDER: readonly NativeChatToolRunCategory[] = [
  'read',
  'edit',
  'command',
  'search',
  'other'
]

export type NativeChatToolRunCategoryCount = {
  category: NativeChatToolRunCategory
  count: number
}

export type NativeChatToolRunSummary = {
  totalCalls: number
  /** Tool actions plus the reasoning asides drawn among them. */
  stepCount: number
  failedCount: number
  interruptedCount: number
  /** Sum of reported tool durations; null when no call reports one. */
  durationMs: number | null
  categories: NativeChatToolRunCategoryCount[]
}

export function nativeChatToolCategoryBucket(
  category: NativeChatToolCategory | null
): NativeChatToolRunCategory {
  switch (category) {
    case 'read':
      return 'read'
    case 'fileChange':
      return 'edit'
    case 'unknown':
    case 'browser':
      return 'command'
    case 'search':
    case 'listFiles':
    case 'webSearch':
      return 'search'
    default:
      return 'other'
  }
}

/** Count calls per visual category in one pass; empty categories are omitted. */
export function summarizeNativeChatToolRunCategories(
  calls: readonly NativeChatToolCategoryCall[]
): NativeChatToolRunCategoryCount[] {
  const counts = new Map<NativeChatToolRunCategory, number>()
  for (const call of calls) {
    const bucket = nativeChatToolCategoryBucket(
      nativeChatToolCategory(call.name, call.mcpIdentity, call.input)
    )
    counts.set(bucket, (counts.get(bucket) ?? 0) + 1)
  }
  const summary: NativeChatToolRunCategoryCount[] = []
  for (const category of NATIVE_CHAT_TOOL_RUN_CATEGORY_ORDER) {
    const count = counts.get(category)
    if (count !== undefined && count > 0) {
      summary.push({ category, count })
    }
  }
  return summary
}

export function summarizeNativeChatToolRun(
  blocks: readonly NativeChatBlock[],
  {
    thoughtCount = 0,
    activeTurnIsWorking,
    outcome
  }: {
    thoughtCount?: number
    activeTurnIsWorking?: boolean
    outcome?: Pick<NativeChatToolRunOutcome, 'failedCallCount' | 'interruptedCallCount'>
  } = {}
): NativeChatToolRunSummary {
  const calls: NativeChatToolCategoryCall[] = []
  let durationMs: number | null = null
  for (const block of blocks) {
    if (!isToolCallBlock(block)) {
      continue
    }
    calls.push({ name: block.name, mcpIdentity: block.mcpIdentity, input: block.input })
    if (
      typeof block.durationMs === 'number' &&
      Number.isFinite(block.durationMs) &&
      block.durationMs >= 0
    ) {
      durationMs = (durationMs ?? 0) + block.durationMs
    }
  }
  const settled = outcome ?? nativeChatToolRunOutcome(blocks, { activeTurnIsWorking })
  return {
    totalCalls: calls.length,
    stepCount: calls.length + Math.max(0, Math.floor(thoughtCount)),
    failedCount: settled.failedCallCount,
    interruptedCount: settled.interruptedCallCount,
    durationMs,
    categories: summarizeNativeChatToolRunCategories(calls)
  }
}
