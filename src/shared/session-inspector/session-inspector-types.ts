export type SessionInspectorQuery = {
  provider?: string
  sessionId?: string
  workspacePath?: string
  transcriptPath?: string
  modelLabel?: string
  contextWindowTokens?: number
  timeZoneOffsetMinutes?: number
  liveUsedTokens?: number
  liveCacheReadTokens?: number
  liveCacheHitPercent?: number
  liveOutputTokens?: number
  liveDurationMs?: number
}

export type ContextSegmentItem = {
  name: string
  tokens: number
}

export type ContextSegment = {
  key: string
  label: string
  tokens: number
  percent: number
  items?: ContextSegmentItem[]
}

export type ContextBreakdown = {
  modelLabel: string
  contextWindowTokens: number
  usedTokens: number
  usedPercent: number
  segments: ContextSegment[]
}

export type TokenRollup = {
  requestCount?: number
  inputTokens: number
  outputTokens: number
  reasoningTokens: number
  cacheReadTokens: number
  cacheHitPercent: number
  totalTokens: number
}

export type RequestTool = {
  name: string
  kind: 'tool' | 'search' | 'terminal' | 'reply' | string
}

export type SessionRequestEntry = {
  id: string
  timestampMs: number
  timeLabel: string
  tools: RequestTool[]
  inputTokens: number
  outputTokens: number
  reasoningTokens: number
  cacheHitPercent: number
  durationMs: number
  detail: {
    tools: RequestTool[]
    cacheReadTokens: number
    cacheWriteTokens: number
    inputTokens: number
    outputTokens: number
    reasoningTokens: number
  }
}

export type SessionTurn = {
  turnIndex: number
  userPreview: string
  requestCount: number
  durationMs: number
  requests: SessionRequestEntry[]
}

export type SessionInspectorReport = {
  providerLabel: string
  notice?: string
  contextBreakdown: ContextBreakdown
  sessionTotals: TokenRollup
  lastRequest: TokenRollup
  turns: SessionTurn[]
}

export type SessionInspectorApi = {
  getSessionInspector: (query: SessionInspectorQuery) => Promise<SessionInspectorReport>
}

const ZERO_ROLLUP: TokenRollup = {
  requestCount: 0,
  inputTokens: 0,
  outputTokens: 0,
  reasoningTokens: 0,
  cacheReadTokens: 0,
  cacheHitPercent: 0,
  totalTokens: 0
}

const EMPTY_SEGMENTS: ContextSegment[] = [
  { key: 'messages', label: 'Messages', tokens: 0, percent: 0 },
  { key: 'memory_files', label: 'Memory files', tokens: 0, percent: 0 },
  { key: 'system_tools', label: 'System tools', tokens: 0, percent: 0 },
  { key: 'mcp_tools', label: 'MCP tools', tokens: 0, percent: 0 },
  { key: 'system_prompt', label: 'System prompt', tokens: 0, percent: 0 },
  { key: 'skills', label: 'Skills', tokens: 0, percent: 0 },
  { key: 'subagents', label: 'Subagents', tokens: 0, percent: 0 }
]

export const EMPTY_SESSION_INSPECTOR: SessionInspectorReport = {
  providerLabel: '',
  contextBreakdown: {
    modelLabel: '',
    contextWindowTokens: 0,
    usedTokens: 0,
    usedPercent: 0,
    segments: EMPTY_SEGMENTS
  },
  sessionTotals: ZERO_ROLLUP,
  lastRequest: ZERO_ROLLUP,
  turns: []
}

export function isSessionInspectorReport(value: unknown): value is SessionInspectorReport {
  if (!value || typeof value !== 'object') {
    return false
  }
  const report = value as SessionInspectorReport
  return (
    Array.isArray(report.contextBreakdown?.segments) &&
    report.contextBreakdown.segments.length === 7
  )
}
