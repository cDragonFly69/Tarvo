import { attributeUsageEvent } from '../usage/worktree-attribution/usage-event-attribution'
import type { UsageScanWorktreeRef } from '../usage/provider-lifecycle/usage-provider-contract'
import type { UsageWorktreeResolver } from '../usage/worktree-attribution/usage-worktree-resolver'
import type { CodexUsageParsedEvent } from './types'
import type { UsageEventAttribution } from '../usage/worktree-attribution/usage-event-attribution'

export type CodexUsageWorktreeRef = UsageScanWorktreeRef

export function attributeCodexUsageEvent<
  T extends Pick<CodexUsageParsedEvent, 'timestamp' | 'cwd'>
>(event: T, resolveWorktree: UsageWorktreeResolver): (T & UsageEventAttribution) | null {
  return attributeUsageEvent(event, resolveWorktree)
}
