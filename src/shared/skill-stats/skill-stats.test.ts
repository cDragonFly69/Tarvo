import { describe, expect, it } from 'vitest'
import {
  aggregateSkillStats,
  localSkillDayKey,
  normalizeSkillEngine,
  skillStatsRangeStartMs
} from './skill-stats-aggregator'
import {
  sanitizeExportPath,
  serializeSkillStatsCsv,
  serializeSkillStatsJson
} from './skill-stats-export'
import type {
  SkillInventoryEntry,
  SkillInvocationEvent,
  SkillStatsFilter
} from './skill-stats-types'

const NOW = new Date(2026, 11, 22, 14, 30, 0).getTime()
const DAY_MS = 24 * 60 * 60 * 1000

const INVENTORY: SkillInventoryEntry[] = [
  {
    id: 'personal:brainstorming',
    name: 'brainstorming',
    description: 'Explore ideas before coding',
    sourceGroup: 'personal',
    dirPath: '/Users/alice/.claude/skills/brainstorming',
    filePath: '/Users/alice/.claude/skills/brainstorming/SKILL.md'
  },
  {
    id: 'plugin:pilah',
    name: 'pilah',
    description: 'Cross-file safety checks',
    sourceGroup: 'plugin',
    dirPath: '/Users/alice/.gemini/config/plugins/pilah/skills/pilah',
    filePath: '/Users/alice/.gemini/config/plugins/pilah/skills/pilah/SKILL.md'
  },
  {
    id: 'builtin:agy-help',
    name: 'agy-help',
    description: 'Built-in help guide',
    sourceGroup: 'builtin',
    dirPath: '/Users/alice/.gemini/antigravity-cli/builtin/skills/agy-help',
    filePath: '/Users/alice/.gemini/antigravity-cli/builtin/skills/agy-help/SKILL.md'
  }
]

const EVENTS: SkillInvocationEvent[] = [
  {
    skillName: 'brainstorming',
    engine: 'claude',
    trigger: 'manual',
    timestamp: NOW - 60_000,
    sessionId: 'sess-1',
    sessionTitle: 'Design skill stats'
  },
  {
    skillName: 'brainstorming',
    engine: 'codex',
    trigger: 'auto',
    timestamp: NOW - 2 * DAY_MS,
    sessionId: 'sess-2',
    sessionTitle: 'Refactor parser'
  },
  {
    skillName: 'pilah',
    engine: 'antigravity',
    trigger: 'auto',
    timestamp: NOW - 10 * DAY_MS,
    sessionId: 'sess-3',
    sessionTitle: 'Audit diff'
  },
  {
    skillName: 'custom-skill',
    engine: 'other',
    trigger: 'manual',
    timestamp: NOW - 120_000,
    sessionId: 'sess-4',
    sessionTitle: 'Unknown engine test'
  }
]

const DEFAULT_FILTER: SkillStatsFilter = {
  range: '7d',
  engine: 'all',
  trigger: 'all',
  query: ''
}

describe('skill-stats-aggregator', () => {
  it('normalizes known aliases and routes unknown engines to other', () => {
    expect(normalizeSkillEngine('Claude-Code')).toBe('claude')
    expect(normalizeSkillEngine('gemini')).toBe('antigravity')
    expect(normalizeSkillEngine('agy')).toBe('antigravity')
    expect(normalizeSkillEngine('deepseek')).toBe('deepseek')
    expect(normalizeSkillEngine('open-code')).toBe('opencode')
    expect(normalizeSkillEngine('mystery-engine')).toBe('other')
    expect(normalizeSkillEngine(undefined)).toBe('other')
  })

  it('computes local calendar boundaries for 7d and 30d', () => {
    const start7d = skillStatsRangeStartMs('7d', NOW)
    expect(start7d).not.toBeNull()
    expect(localSkillDayKey(start7d!)).toBe(localSkillDayKey(NOW - 6 * DAY_MS))
    const start30d = skillStatsRangeStartMs('30d', NOW)
    expect(localSkillDayKey(start30d!)).toBe(localSkillDayKey(NOW - 29 * DAY_MS))
    expect(skillStatsRangeStartMs('all', NOW)).toBeNull()
  })

  it('aggregates KPIs, daily series, leaderboard, and unused groups for 7d window', () => {
    const result = aggregateSkillStats(INVENTORY, EVENTS, DEFAULT_FILTER, NOW)

    expect(result.summary.totalInvocations).toBe(3)
    expect(result.summary.activeSkillCount).toBe(2)
    expect(result.summary.manualCount).toBe(2)
    expect(result.summary.autoCount).toBe(1)
    expect(result.summary.manualRatio).toBeCloseTo(2 / 3)
    expect(result.summary.autoRatio).toBeCloseTo(1 / 3)

    // pilah was 10 days ago, so in 7d it is unused! agy-help has 0 calls.
    expect(result.summary.unusedSkillCount).toBe(2)
    expect(result.unusedByGroup.personal).toHaveLength(0)
    expect(result.unusedByGroup.plugin.map((s) => s.name)).toEqual(['pilah'])
    expect(result.unusedByGroup.builtin.map((s) => s.name)).toEqual(['agy-help'])

    expect(result.dailySeries).toHaveLength(7)
    const todayPoint = result.dailySeries.at(-1)
    expect(todayPoint?.total).toBe(2)
    expect(todayPoint?.byEngine.claude).toBe(1)
    expect(todayPoint?.byEngine.other).toBe(1)

    expect(result.leaderboard[0]?.name).toBe('brainstorming')
    expect(result.leaderboard[0]?.totalCount).toBe(2)
    expect(result.leaderboard[0]?.recentSessions).toHaveLength(2)
  })

  it('guards against division by zero when there are no events', () => {
    const result = aggregateSkillStats(INVENTORY, [], DEFAULT_FILTER, NOW)
    expect(result.summary.totalInvocations).toBe(0)
    expect(result.summary.manualRatio).toBe(0)
    expect(result.summary.autoRatio).toBe(0)
    expect(result.summary.unusedSkillCount).toBe(3)
    expect(result.dailySeries).toHaveLength(7)
  })

  it('filters by engine, trigger, and query across leaderboard and unused skills', () => {
    const result = aggregateSkillStats(
      INVENTORY,
      EVENTS,
      { range: '30d', engine: 'antigravity', trigger: 'auto', query: 'pilah' },
      NOW
    )
    expect(result.summary.totalInvocations).toBe(1)
    expect(result.leaderboard.map((item) => item.name)).toEqual(['pilah'])
    expect(result.unusedSkills).toHaveLength(0)
  })
})

describe('skill-stats-export', () => {
  it('sanitizes home paths and secrets and neutralizes CSV formula injection', () => {
    expect(sanitizeExportPath('/Users/alice/.claude/skills/test', '/Users/alice')).toBe(
      '~/.claude/skills/test'
    )
    expect(sanitizeExportPath('C:\\Users\\bob\\skills\\foo')).toBe('~/skills/foo')

    const dangerousInventory: SkillInventoryEntry[] = [
      {
        id: 'p1',
        name: '=cmd|calc',
        description: 'Bearer secret_token_1234567890abcdef',
        sourceGroup: 'personal',
        dirPath: '/Users/alice/.claude/skills/evil',
        filePath: '/Users/alice/.claude/skills/evil/SKILL.md'
      }
    ]
    const agg = aggregateSkillStats(dangerousInventory, [], DEFAULT_FILTER, NOW)
    const csv = serializeSkillStatsCsv(agg, { homeDir: '/Users/alice' })
    expect(csv).toContain("'=cmd|calc")
    expect(csv).toContain('[REDACTED]')
    expect(csv).toContain('~/.claude/skills/evil')
    expect(csv).not.toContain('/Users/alice')

    const json = serializeSkillStatsJson(agg, DEFAULT_FILTER, {
      homeDir: '/Users/alice',
      exportedAt: NOW
    })
    const parsed = JSON.parse(json) as {
      unusedSkills: { dirPath: string; description: string }[]
    }
    expect(parsed.unusedSkills[0]?.dirPath).toBe('~/.claude/skills/evil')
    expect(parsed.unusedSkills[0]?.description).toContain('[REDACTED]')
  })
})
