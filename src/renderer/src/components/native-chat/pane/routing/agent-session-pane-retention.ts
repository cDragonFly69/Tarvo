/** Inactive chat panes kept mounted (with their DOM) after the user switches away. Active panes
 *  always stay mounted; older inactive ones unmount and reload from the host when reopened. */
export const MAX_RETAINED_INACTIVE_AGENT_SESSION_PANES = 2

export type AgentSessionPaneRetention = {
  /** Ids to render this pass, most recently active first. */
  mountedIds: ReadonlySet<string>
  /** Recency list to persist for the next activation; already filtered and capped. */
  recentIds: string[]
}

export function retainAgentSessionPaneIds(input: {
  tabIds: readonly string[]
  activeTabIds: readonly string[]
  previousRecentIds: readonly string[]
  maxInactive?: number
}): AgentSessionPaneRetention {
  const maxInactive = Math.max(0, input.maxInactive ?? MAX_RETAINED_INACTIVE_AGENT_SESSION_PANES)
  const available = new Set(input.tabIds)
  const active = input.activeTabIds.filter((id) => available.has(id))
  const activeSet = new Set(active)
  const ordered: string[] = []
  const seen = new Set<string>()
  const push = (id: string): void => {
    if (!available.has(id) || seen.has(id)) {
      return
    }
    seen.add(id)
    ordered.push(id)
  }
  for (const id of active) {
    push(id)
  }
  // Keep the most recently active inactive panes after all active ones.
  for (const id of input.previousRecentIds) {
    if (!activeSet.has(id)) {
      push(id)
    }
  }
  const limit = active.length + maxInactive
  const recentIds = ordered.slice(0, limit)
  return { mountedIds: new Set(recentIds), recentIds }
}

export function sameRetainedIds(left: readonly string[], right: readonly string[]): boolean {
  return left.length === right.length && left.every((id, index) => id === right[index])
}
