import type { AgentSessionTokenUsage } from '../../../../../shared/agent-session/conversation-context/agent-session-context-usage'
import { contextTokensFromUsage } from '../../../../../shared/agent-session/conversation-context/agent-session-context-usage'
import { totalUsageTokens } from '../../../../../shared/agent-session/conversation-context/agent-session-turn-usage'
import { structuredAgentSessionPaneKey } from '../../../../../shared/agent-session/view/structured-agent-session-projection'
import { isStructuredTab } from '../../../../../shared/agent-session/view/structured-agent-session-tab'
import type { Tab, TabGroup } from '../../../../../shared/workspace-layout/tab-groups/tab-types'
import { workerIdentityField } from '../../../../../shared/workers/worker-identity'
import type { StructuredChatSleptAtByPaneKey } from '@/store/slices/agent-status/structured-sessions/structured-chat-slept-at'
import type { BotDispatchEntry, GroupedBotDispatches } from './bot-dispatches-model'

export type SubsessionClosedOutcome = 'completed' | 'stopped' | 'failed'

export type SubsessionUsageSummary = {
  totalTokens: number
  inputTokens: number
  cacheCreationTokens: number
  cacheReadTokens: number
  outputTokens: number
  cacheHitPercent: number | null
}

export const EMPTY_SUBSESSION_TABS: readonly Tab[] = Object.freeze([])
export const EMPTY_SUBSESSION_GROUPS: readonly TabGroup[] = Object.freeze([])
export const EMPTY_SUBSESSION_SLEPT_AT: StructuredChatSleptAtByPaneKey = Object.freeze({})

type SubsessionSelectorState = {
  unifiedTabsByWorktree: Readonly<Record<string, readonly Tab[] | undefined>>
  groupsByWorktree: Readonly<Record<string, readonly TabGroup[] | undefined>>
  activeGroupIdByWorktree: Readonly<Record<string, string | undefined>>
  structuredChatSleptAtByPaneKey?: StructuredChatSleptAtByPaneKey
}

export function selectSubsessionTabs(
  state: Pick<SubsessionSelectorState, 'unifiedTabsByWorktree'>,
  worktreeId: string
): readonly Tab[] {
  return state.unifiedTabsByWorktree[worktreeId] ?? EMPTY_SUBSESSION_TABS
}

export function selectSubsessionGroups(
  state: Pick<SubsessionSelectorState, 'groupsByWorktree'>,
  worktreeId: string
): readonly TabGroup[] {
  return state.groupsByWorktree[worktreeId] ?? EMPTY_SUBSESSION_GROUPS
}

export function selectSubsessionActiveGroupId(
  state: Pick<SubsessionSelectorState, 'activeGroupIdByWorktree' | 'groupsByWorktree'>,
  worktreeId: string
): string | undefined {
  return (
    state.activeGroupIdByWorktree[worktreeId] ??
    state.groupsByWorktree[worktreeId]?.[0]?.id ??
    undefined
  )
}

export function selectSubsessionSleptAt(
  state: Pick<SubsessionSelectorState, 'structuredChatSleptAtByPaneKey'>
): StructuredChatSleptAtByPaneKey {
  return state.structuredChatSleptAtByPaneKey ?? EMPTY_SUBSESSION_SLEPT_AT
}

export function activeSubsessionTab(
  tabs: readonly Tab[],
  groups: readonly TabGroup[],
  activeGroupId: string | undefined
): Tab | null {
  const group = activeGroupId
    ? groups.find((candidate) => candidate.id === activeGroupId)
    : groups[0]
  const activeTabId = group?.activeTabId
  if (!activeTabId) {
    return null
  }
  return tabs.find((tab) => tab.id === activeTabId) ?? null
}

export function subsessionShowsClosedPage({
  outcome,
  activeTab,
  sleptAtByPaneKey,
  reopened
}: {
  outcome: SubsessionClosedOutcome | null
  activeTab: Tab | null
  sleptAtByPaneKey: StructuredChatSleptAtByPaneKey
  reopened?: boolean
}): boolean {
  if (!outcome || reopened) {
    return false
  }
  // An empty pane body leaves only the tab strip; anything else open in the active group owns the body.
  if (!activeTab) {
    return true
  }
  if (!isStructuredTab(activeTab)) {
    return false
  }
  return (
    typeof sleptAtByPaneKey[structuredAgentSessionPaneKey(activeTab.id, activeTab.entityId)] ===
    'number'
  )
}

export function subsessionClosedOutcomeOfEntry(
  entry: BotDispatchEntry | null | undefined
): SubsessionClosedOutcome | null {
  if (!entry) {
    return null
  }
  const state = entry.worker?.worker?.state
  if (state === 'completed') {
    return 'completed'
  }
  if (state === 'failed') {
    return 'failed'
  }
  if (state === 'stopped') {
    return 'stopped'
  }
  if (state === 'working' || state === 'unverifiable') {
    return null
  }
  if (entry.bucket !== 'completed') {
    return null
  }
  const dot = entry.worker?.dot
  if (dot === 'failed' || entry.status === 'failed') {
    return 'failed'
  }
  if (dot === 'interrupted' || entry.status === 'interrupted') {
    return 'stopped'
  }
  if (dot === 'done' || entry.status === 'done') {
    return 'completed'
  }
  return null
}

export function findSubsessionDispatchEntry(
  dispatches: GroupedBotDispatches,
  worktreeId: string,
  sessionId?: string | null
): BotDispatchEntry | null {
  let latest: BotDispatchEntry | null = null
  for (const list of [dispatches.active, dispatches.completed]) {
    for (const entry of list) {
      // entry.sessionId is the workspace's first chat, not necessarily this dispatch's.
      if (
        entry.worktreeId !== worktreeId ||
        (sessionId && entry.worker?.worker?.chatSessionId !== sessionId)
      ) {
        continue
      }
      if (
        !latest ||
        (entry.startedAt ?? entry.updatedAt) > (latest.startedAt ?? latest.updatedAt)
      ) {
        latest = entry
      }
    }
  }
  return latest
}

export function formatSubsessionExecutorLabel(input: {
  provider?: string | null
  model?: string | null
  effort?: string | null
}): string | null {
  const provider = workerIdentityField(input.provider)
  const model = workerIdentityField(input.model)
  const effort = workerIdentityField(input.effort)
  if (provider && model) {
    return effort ? `${provider} · ${model} (${effort})` : `${provider} · ${model}`
  }
  if (model) {
    return effort ? `${model} (${effort})` : model
  }
  return provider ?? null
}

export function subsessionWorkspaceLabel(
  worktree: { branch?: string | null; displayName?: string | null; path?: string | null } | null,
  fallback?: string | null
): string | null {
  const branch = worktree?.branch?.replace(/^refs\/heads\//, '').trim()
  if (branch) {
    return branch
  }
  const displayName = worktree?.displayName?.trim() || fallback?.trim()
  if (displayName) {
    return displayName
  }
  const parts = worktree?.path?.split(/[\\/]/).filter(Boolean) ?? []
  return parts.at(-1) ?? null
}

export function shortSubsessionCommitSha(head: string | null | undefined): string | null {
  const trimmed = head?.trim() ?? ''
  return /^[0-9a-f]{7,40}$/i.test(trimmed) ? trimmed.slice(0, 7) : null
}

function safeTokenCount(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.floor(value) : 0
}

export function summarizeSubsessionTokenUsage(
  usages: readonly (AgentSessionTokenUsage | null | undefined)[]
): SubsessionUsageSummary | null {
  const sum: AgentSessionTokenUsage = {
    inputTokens: 0,
    cacheCreationInputTokens: 0,
    cacheReadInputTokens: 0,
    outputTokens: 0
  }
  let recorded = 0
  for (const usage of usages) {
    if (!usage) {
      continue
    }
    const input = safeTokenCount(usage.inputTokens)
    const cacheCreation = safeTokenCount(usage.cacheCreationInputTokens)
    const cacheRead = safeTokenCount(usage.cacheReadInputTokens)
    const output = safeTokenCount(usage.outputTokens)
    if (input + cacheCreation + cacheRead + output <= 0) {
      continue
    }
    recorded += 1
    sum.inputTokens += input
    sum.cacheCreationInputTokens += cacheCreation
    sum.cacheReadInputTokens += cacheRead
    sum.outputTokens += output
  }
  if (recorded === 0) {
    return null
  }
  const totalTokens = totalUsageTokens(sum)
  if (!Number.isFinite(totalTokens) || totalTokens <= 0) {
    return null
  }
  const context = contextTokensFromUsage(sum)
  const cacheHitPercent =
    sum.cacheReadInputTokens > 0 && context > 0
      ? Math.max(1, Math.min(100, Math.round((sum.cacheReadInputTokens / context) * 100)))
      : null
  return {
    totalTokens,
    inputTokens: sum.inputTokens,
    cacheCreationTokens: sum.cacheCreationInputTokens,
    cacheReadTokens: sum.cacheReadInputTokens,
    outputTokens: sum.outputTokens,
    cacheHitPercent
  }
}

export function subsessionClosedKey(
  worktreeId: string,
  dispatchId: string | null | undefined,
  sessionId?: string | null
): string {
  return `${worktreeId}\u0000${dispatchId ?? sessionId ?? 'closed'}`
}

const reopenedKeys = new Set<string>()
const reopenedListeners = new Set<() => void>()

export function isSubsessionReopened(key: string): boolean {
  return reopenedKeys.has(key)
}

export function markSubsessionReopened(key: string): void {
  if (!key || reopenedKeys.has(key)) {
    return
  }
  reopenedKeys.add(key)
  for (const listener of reopenedListeners) {
    listener()
  }
}

export function clearSubsessionReopened(key: string): void {
  if (!reopenedKeys.delete(key)) {
    return
  }
  for (const listener of reopenedListeners) {
    listener()
  }
}

export function subscribeSubsessionReopened(listener: () => void): () => void {
  reopenedListeners.add(listener)
  return () => {
    reopenedListeners.delete(listener)
  }
}

export function resetSubsessionReopenedForTests(): void {
  if (reopenedKeys.size === 0) {
    return
  }
  reopenedKeys.clear()
  for (const listener of reopenedListeners) {
    listener()
  }
}
