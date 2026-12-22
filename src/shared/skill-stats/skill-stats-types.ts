export type SkillSourceGroup = 'personal' | 'plugin' | 'builtin'

export type SkillInvocationEngine =
  | 'claude'
  | 'codex'
  | 'antigravity'
  | 'deepseek'
  | 'opencode'
  | 'other'

export type SkillInvocationTrigger = 'manual' | 'auto'

export type SkillStatsRange = '7d' | '30d' | 'all'

export type SkillInventoryEntry = {
  id: string
  name: string
  description: string | null
  sourceGroup: SkillSourceGroup
  dirPath: string
  filePath: string
  updatedAt?: number | null
  sourceLabel?: string
}

export type SkillInvocationEvent = {
  skillName: string
  engine: SkillInvocationEngine
  trigger: SkillInvocationTrigger
  timestamp: number
  sessionId: string
  sessionTitle: string
}

export type SkillStatsFilter = {
  range: SkillStatsRange
  engine: 'all' | SkillInvocationEngine
  trigger: 'all' | SkillInvocationTrigger
  query: string
}

export type SkillStatsSnapshot = {
  inventory: SkillInventoryEntry[]
  events: SkillInvocationEvent[]
  scannedAt: number
  cached: boolean
}

export type SkillStatsSummary = {
  totalInvocations: number
  activeSkillCount: number
  unusedSkillCount: number
  totalSkillCount: number
  manualCount: number
  autoCount: number
  manualRatio: number
  autoRatio: number
}

export type SkillDailySeriesPoint = {
  day: string
  total: number
  byEngine: Record<SkillInvocationEngine, number>
}

export type SkillRecentSession = {
  sessionId: string
  sessionTitle: string
  engine: SkillInvocationEngine
  trigger: SkillInvocationTrigger
  timestamp: number
}

export type SkillLeaderboardItem = {
  id: string
  name: string
  description: string | null
  sourceGroup: SkillSourceGroup | null
  dirPath: string | null
  filePath: string | null
  installed: boolean
  totalCount: number
  manualCount: number
  autoCount: number
  lastUsedAt: number
  recentSessions: SkillRecentSession[]
}

export type SkillUnusedGroups = Record<SkillSourceGroup, SkillInventoryEntry[]>

export type SkillStatsAggregated = {
  summary: SkillStatsSummary
  dailySeries: SkillDailySeriesPoint[]
  leaderboard: SkillLeaderboardItem[]
  unusedSkills: SkillInventoryEntry[]
  unusedByGroup: SkillUnusedGroups
  availableEngines: SkillInvocationEngine[]
}
