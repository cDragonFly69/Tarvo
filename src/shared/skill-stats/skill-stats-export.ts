import type { SkillStatsAggregated, SkillStatsFilter } from './skill-stats-types'

const SECRET_PATTERNS: readonly RegExp[] = [
  /\b(?:sk|pk|rk|ghp|gho|glpat|xoxb|xoxp|AIza)-[A-Za-z0-9_-]{12,}\b/g,
  /\bBearer\s+[A-Za-z0-9._-]{16,}\b/gi
]

export function sanitizeExportText(value: string | null | undefined): string {
  if (!value) {
    return ''
  }
  let cleaned = value
  for (const pattern of SECRET_PATTERNS) {
    cleaned = cleaned.replace(pattern, '[REDACTED]')
  }
  return cleaned
}

export function sanitizeExportPath(rawPath: string | null | undefined, homeDir?: string): string {
  if (!rawPath) {
    return ''
  }
  let normalized = rawPath.replace(/\\/g, '/')
  if (homeDir) {
    const normalizedHome = homeDir.replace(/\\/g, '/').replace(/\/+$/, '')
    if (normalizedHome && normalized.startsWith(normalizedHome)) {
      const rest = normalized.slice(normalizedHome.length)
      return rest === '' || rest.startsWith('/') ? `~${rest}` : normalized
    }
  }
  normalized = normalized
    .replace(/^\/Users\/[^/]+(?=\/|$)/, '~')
    .replace(/^\/home\/[^/]+(?=\/|$)/, '~')
    .replace(/^[A-Za-z]:\/Users\/[^/]+(?=\/|$)/, '~')
  return sanitizeExportText(normalized)
}

function csvCell(value: string | number | null | undefined): string {
  const str = String(value ?? '')
  // Neutralize spreadsheet formula prefixes (=, +, -, @, tab, CR) on export.
  const formulaSafe = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str
  if (/[",\n\r]/.test(formulaSafe)) {
    return `"${formulaSafe.replace(/"/g, '""')}"`
  }
  return formulaSafe
}

export function serializeSkillStatsCsv(
  aggregated: SkillStatsAggregated,
  options?: { homeDir?: string }
): string {
  const header = [
    'status',
    'name',
    'sourceGroup',
    'totalCount',
    'manualCount',
    'autoCount',
    'lastUsedAt',
    'dirPath',
    'description'
  ].join(',')

  const rows: string[] = [header]
  for (const item of aggregated.leaderboard) {
    rows.push(
      [
        csvCell('active'),
        csvCell(sanitizeExportText(item.name)),
        csvCell(item.sourceGroup ?? 'unknown'),
        csvCell(item.totalCount),
        csvCell(item.manualCount),
        csvCell(item.autoCount),
        csvCell(item.lastUsedAt > 0 ? new Date(item.lastUsedAt).toISOString() : ''),
        csvCell(sanitizeExportPath(item.dirPath, options?.homeDir)),
        csvCell(sanitizeExportText(item.description))
      ].join(',')
    )
  }

  for (const unused of aggregated.unusedSkills) {
    rows.push(
      [
        csvCell('unused'),
        csvCell(sanitizeExportText(unused.name)),
        csvCell(unused.sourceGroup),
        csvCell(0),
        csvCell(0),
        csvCell(0),
        csvCell(''),
        csvCell(sanitizeExportPath(unused.dirPath, options?.homeDir)),
        csvCell(sanitizeExportText(unused.description))
      ].join(',')
    )
  }

  return rows.join('\n')
}

export function serializeSkillStatsJson(
  aggregated: SkillStatsAggregated,
  filter: SkillStatsFilter,
  options?: { homeDir?: string; exportedAt?: number }
): string {
  const payload = {
    exportedAt: new Date(options?.exportedAt ?? Date.now()).toISOString(),
    filter: {
      range: filter.range,
      engine: filter.engine,
      trigger: filter.trigger,
      query: sanitizeExportText(filter.query)
    },
    summary: aggregated.summary,
    dailySeries: aggregated.dailySeries,
    leaderboard: aggregated.leaderboard.map((item) => ({
      id: item.id,
      name: sanitizeExportText(item.name),
      description: sanitizeExportText(item.description),
      sourceGroup: item.sourceGroup,
      dirPath: sanitizeExportPath(item.dirPath, options?.homeDir),
      installed: item.installed,
      totalCount: item.totalCount,
      manualCount: item.manualCount,
      autoCount: item.autoCount,
      lastUsedAt: item.lastUsedAt > 0 ? new Date(item.lastUsedAt).toISOString() : null,
      recentSessions: item.recentSessions.map((session) => ({
        sessionId: session.sessionId,
        sessionTitle: sanitizeExportText(session.sessionTitle),
        engine: session.engine,
        trigger: session.trigger,
        timestamp: new Date(session.timestamp).toISOString()
      }))
    })),
    unusedSkills: aggregated.unusedSkills.map((unused) => ({
      id: unused.id,
      name: sanitizeExportText(unused.name),
      description: sanitizeExportText(unused.description),
      sourceGroup: unused.sourceGroup,
      dirPath: sanitizeExportPath(unused.dirPath, options?.homeDir)
    }))
  }

  return JSON.stringify(payload, null, 2)
}
