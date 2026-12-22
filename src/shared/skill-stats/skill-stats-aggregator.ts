import {
  buildDailySeries,
  localSkillDayKey,
  normalizeSkillEngine,
  SKILL_INVOCATION_ENGINES,
  skillStatsRangeStartMs
} from './skill-stats-series'
import type {
  SkillInventoryEntry,
  SkillInvocationEngine,
  SkillInvocationEvent,
  SkillLeaderboardItem,
  SkillRecentSession,
  SkillSourceGroup,
  SkillStatsAggregated,
  SkillStatsFilter,
  SkillUnusedGroups
} from './skill-stats-types'

export { localSkillDayKey, normalizeSkillEngine, SKILL_INVOCATION_ENGINES, skillStatsRangeStartMs }

export const SKILL_SOURCE_GROUPS: readonly SkillSourceGroup[] = ['personal', 'plugin', 'builtin']

const MAX_RECENT_SESSIONS_PER_SKILL = 5

function buildInventoryLookup(
  inventory: readonly SkillInventoryEntry[]
): Map<string, SkillInventoryEntry> {
  const lookup = new Map<string, SkillInventoryEntry>()
  for (const entry of inventory) {
    const key = entry.name.trim().toLowerCase()
    if (!key) {
      continue
    }
    const existing = lookup.get(key)
    if (!existing) {
      lookup.set(key, entry)
      continue
    }
    // Prefer personal > plugin > builtin when duplicate names exist across scopes.
    const rank = (group: SkillSourceGroup): number =>
      group === 'personal' ? 0 : group === 'plugin' ? 1 : 2
    if (rank(entry.sourceGroup) < rank(existing.sourceGroup)) {
      lookup.set(key, entry)
    }
  }
  return lookup
}

export function aggregateSkillStats(
  inventory: readonly SkillInventoryEntry[],
  events: readonly SkillInvocationEvent[],
  filter: SkillStatsFilter,
  now = Date.now()
): SkillStatsAggregated {
  const inventoryLookup = buildInventoryLookup(inventory)
  const rangeStart = skillStatsRangeStartMs(filter.range, now)
  const normalizedQuery = filter.query.trim().toLowerCase()

  const availableEnginesSet = new Set<SkillInvocationEngine>()
  const filteredEvents: SkillInvocationEvent[] = []

  for (const event of events) {
    if (!Number.isFinite(event.timestamp) || event.timestamp <= 0) {
      continue
    }
    if (rangeStart !== null && event.timestamp < rangeStart) {
      continue
    }
    const engine = normalizeSkillEngine(event.engine)
    availableEnginesSet.add(engine)
    if (filter.engine !== 'all' && engine !== filter.engine) {
      continue
    }
    if (filter.trigger !== 'all' && event.trigger !== filter.trigger) {
      continue
    }
    const matchedInventory = inventoryLookup.get(event.skillName.trim().toLowerCase())
    if (normalizedQuery) {
      const nameMatch = event.skillName.toLowerCase().includes(normalizedQuery)
      const sessionMatch = event.sessionTitle.toLowerCase().includes(normalizedQuery)
      const descMatch = matchedInventory?.description?.toLowerCase().includes(normalizedQuery)
      if (!nameMatch && !sessionMatch && !descMatch) {
        continue
      }
    }
    filteredEvents.push({ ...event, engine })
  }

  let manualCount = 0
  let autoCount = 0
  const usedSkillNames = new Set<string>()

  type SkillAccumulator = {
    name: string
    inventory?: SkillInventoryEntry
    totalCount: number
    manualCount: number
    autoCount: number
    lastUsedAt: number
    sessions: SkillRecentSession[]
  }
  const bySkill = new Map<string, SkillAccumulator>()

  for (const event of filteredEvents) {
    if (event.trigger === 'manual') {
      manualCount += 1
    } else {
      autoCount += 1
    }
    const key = event.skillName.trim().toLowerCase()
    if (!key) {
      continue
    }
    usedSkillNames.add(key)
    const matchedInventory = inventoryLookup.get(key)
    let acc = bySkill.get(key)
    if (!acc) {
      acc = {
        name: matchedInventory?.name ?? event.skillName,
        inventory: matchedInventory,
        totalCount: 0,
        manualCount: 0,
        autoCount: 0,
        lastUsedAt: 0,
        sessions: []
      }
      bySkill.set(key, acc)
    }
    acc.totalCount += 1
    if (event.trigger === 'manual') {
      acc.manualCount += 1
    } else {
      acc.autoCount += 1
    }
    if (event.timestamp > acc.lastUsedAt) {
      acc.lastUsedAt = event.timestamp
    }
    acc.sessions.push({
      sessionId: event.sessionId,
      sessionTitle: event.sessionTitle,
      engine: event.engine,
      trigger: event.trigger,
      timestamp: event.timestamp
    })
  }

  const leaderboard: SkillLeaderboardItem[] = [...bySkill.entries()]
    .map(([key, acc]) => {
      const sortedSessions = [...acc.sessions].sort((a, b) => b.timestamp - a.timestamp)
      const dedupedSessions: SkillRecentSession[] = []
      const seenSessionIds = new Set<string>()
      for (const session of sortedSessions) {
        const dedupKey = `${session.sessionId}::${session.engine}`
        if (seenSessionIds.has(dedupKey)) {
          continue
        }
        seenSessionIds.add(dedupKey)
        dedupedSessions.push(session)
        if (dedupedSessions.length >= MAX_RECENT_SESSIONS_PER_SKILL) {
          break
        }
      }
      return {
        id: acc.inventory?.id ?? `invoked:${key}`,
        name: acc.name,
        description: acc.inventory?.description ?? null,
        sourceGroup: acc.inventory?.sourceGroup ?? null,
        dirPath: acc.inventory?.dirPath ?? null,
        filePath: acc.inventory?.filePath ?? null,
        installed: Boolean(acc.inventory),
        totalCount: acc.totalCount,
        manualCount: acc.manualCount,
        autoCount: acc.autoCount,
        lastUsedAt: acc.lastUsedAt,
        recentSessions: dedupedSessions
      }
    })
    .sort((a, b) => {
      if (b.totalCount !== a.totalCount) {
        return b.totalCount - a.totalCount
      }
      if (b.lastUsedAt !== a.lastUsedAt) {
        return b.lastUsedAt - a.lastUsedAt
      }
      return a.name.localeCompare(b.name)
    })

  const unusedSkills = inventory
    .filter((entry) => {
      const key = entry.name.trim().toLowerCase()
      if (usedSkillNames.has(key)) {
        return false
      }
      if (!normalizedQuery) {
        return true
      }
      return (
        entry.name.toLowerCase().includes(normalizedQuery) ||
        (entry.description?.toLowerCase().includes(normalizedQuery) ?? false)
      )
    })
    .sort((a, b) => a.name.localeCompare(b.name))

  const unusedByGroup: SkillUnusedGroups = {
    personal: [],
    plugin: [],
    builtin: []
  }
  for (const skill of unusedSkills) {
    unusedByGroup[skill.sourceGroup].push(skill)
  }

  const totalInvocations = filteredEvents.length
  const manualRatio = totalInvocations > 0 ? manualCount / totalInvocations : 0
  const autoRatio = totalInvocations > 0 ? autoCount / totalInvocations : 0

  return {
    summary: {
      totalInvocations,
      activeSkillCount: usedSkillNames.size,
      unusedSkillCount: unusedSkills.length,
      totalSkillCount: inventory.length,
      manualCount,
      autoCount,
      manualRatio,
      autoRatio
    },
    dailySeries: buildDailySeries(filteredEvents, filter.range, now),
    leaderboard,
    unusedSkills,
    unusedByGroup,
    availableEngines: SKILL_INVOCATION_ENGINES.filter((engine) => availableEnginesSet.has(engine))
  }
}
