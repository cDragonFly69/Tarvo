import type {
  SkillDailySeriesPoint,
  SkillInvocationEngine,
  SkillInvocationEvent,
  SkillStatsRange
} from './skill-stats-types'

export const SKILL_INVOCATION_ENGINES: readonly SkillInvocationEngine[] = [
  'claude',
  'codex',
  'antigravity',
  'deepseek',
  'opencode',
  'other'
]

const ENGINE_ALIASES: Readonly<Record<string, SkillInvocationEngine>> = {
  claude: 'claude',
  'claude-code': 'claude',
  codex: 'codex',
  antigravity: 'antigravity',
  agy: 'antigravity',
  gemini: 'antigravity',
  deepseek: 'deepseek',
  opencode: 'opencode',
  'open-code': 'opencode',
  other: 'other'
}

const MAX_ALL_RANGE_DAYS = 120

export function normalizeSkillEngine(raw: string | null | undefined): SkillInvocationEngine {
  if (!raw) {
    return 'other'
  }
  const normalized = raw.trim().toLowerCase()
  return ENGINE_ALIASES[normalized] ?? 'other'
}

export function localSkillDayKey(timestamp: number): string {
  const date = new Date(timestamp)
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

export function skillStatsRangeStartMs(range: SkillStatsRange, now: number): number | null {
  if (range === 'all') {
    return null
  }
  const days = range === '7d' ? 7 : 30
  const today = new Date(now)
  const start = new Date(today.getFullYear(), today.getMonth(), today.getDate() - (days - 1))
  return start.getTime()
}

function emptyByEngine(): Record<SkillInvocationEngine, number> {
  return {
    claude: 0,
    codex: 0,
    antigravity: 0,
    deepseek: 0,
    opencode: 0,
    other: 0
  }
}

export function buildDailySeries(
  events: readonly SkillInvocationEvent[],
  range: SkillStatsRange,
  now: number
): SkillDailySeriesPoint[] {
  const buckets = new Map<string, SkillDailySeriesPoint>()
  let minTimestamp = Number.POSITIVE_INFINITY
  for (const event of events) {
    const day = localSkillDayKey(event.timestamp)
    const engine = normalizeSkillEngine(event.engine)
    let point = buckets.get(day)
    if (!point) {
      point = { day, total: 0, byEngine: emptyByEngine() }
      buckets.set(day, point)
    }
    point.total += 1
    point.byEngine[engine] += 1
    if (event.timestamp < minTimestamp) {
      minTimestamp = event.timestamp
    }
  }

  if (range === 'all') {
    if (buckets.size === 0) {
      return []
    }
    const today = new Date(now)
    const minDate = new Date(minTimestamp)
    const startDate = new Date(minDate.getFullYear(), minDate.getMonth(), minDate.getDate())
    const endDate = new Date(today.getFullYear(), today.getMonth(), today.getDate())
    const spanDays =
      Math.round((endDate.getTime() - startDate.getTime()) / (24 * 60 * 60 * 1000)) + 1
    if (spanDays <= MAX_ALL_RANGE_DAYS && spanDays > 0) {
      const series: SkillDailySeriesPoint[] = []
      for (let i = 0; i < spanDays; i += 1) {
        const d = new Date(startDate.getFullYear(), startDate.getMonth(), startDate.getDate() + i)
        const key = localSkillDayKey(d.getTime())
        series.push(buckets.get(key) ?? { day: key, total: 0, byEngine: emptyByEngine() })
      }
      return series
    }
    return [...buckets.values()].sort((a, b) => a.day.localeCompare(b.day))
  }

  const days = range === '7d' ? 7 : 30
  const today = new Date(now)
  const series: SkillDailySeriesPoint[] = []
  for (let i = days - 1; i >= 0; i -= 1) {
    const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() - i)
    const key = localSkillDayKey(d.getTime())
    series.push(buckets.get(key) ?? { day: key, total: 0, byEngine: emptyByEngine() })
  }
  return series
}
