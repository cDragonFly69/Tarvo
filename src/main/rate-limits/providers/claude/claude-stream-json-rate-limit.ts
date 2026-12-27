import type {
  ClaudeStatusLineRateLimits,
  ClaudeStatusLineWindow
} from '../../../../shared/agent-usage/rate-limits/claude-statusline-rate-limits'

type ClaudeStreamJsonRateLimitListener = (event: ClaudeStatusLineRateLimits) => void

let streamJsonRateLimitListener: ClaudeStreamJsonRateLimitListener | null = null

export function setClaudeStreamJsonRateLimitListener(
  listener: ClaudeStreamJsonRateLimitListener | null
): void {
  streamJsonRateLimitListener = listener
}

function finiteNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined
}

function normalizeUsedPercent(info: Record<string, unknown>): number | undefined {
  const usedPct = finiteNumber(info.used_percentage)
  if (usedPct !== undefined) {
    return Math.min(100, Math.max(0, usedPct))
  }
  const utilization = finiteNumber(info.utilization)
  if (utilization !== undefined) {
    // Claude CLI emits utilization as a 0..1 fraction; tolerate 0..100 percentages on schema drift.
    const scaled = utilization > 0 && utilization <= 1 ? utilization * 100 : utilization
    return Math.min(100, Math.max(0, Math.round(scaled * 10) / 10))
  }
  if (info.status === 'rejected') {
    return 100
  }
  return undefined
}

function readResetsAt(info: Record<string, unknown>): number | string | undefined {
  const raw = info.resetsAt ?? info.resets_at
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    return raw
  }
  if (typeof raw === 'string' && raw.trim()) {
    return raw.trim()
  }
  return undefined
}

/** Translate a Claude CLI stream-json `rate_limit_event` into the passive live usage feed. */
export function parseClaudeStreamJsonRateLimitEvent(
  message: Record<string, unknown>,
  configDir: string | null
): ClaudeStatusLineRateLimits | null {
  if (message.type !== 'rate_limit_event') {
    return null
  }
  const rawInfo = message.rate_limit_info
  if (typeof rawInfo !== 'object' || rawInfo === null) {
    return null
  }
  const info = rawInfo as Record<string, unknown>
  const rateLimitType =
    typeof info.rateLimitType === 'string'
      ? info.rateLimitType
      : typeof info.rate_limit_type === 'string'
        ? info.rate_limit_type
        : null
  if (!rateLimitType) {
    return null
  }
  const usedPercentage = normalizeUsedPercent(info)
  if (usedPercentage === undefined) {
    return null
  }
  const resetsAt = readResetsAt(info)
  const window: ClaudeStatusLineWindow = {
    used_percentage: usedPercentage,
    ...(resetsAt !== undefined ? { resets_at: resetsAt } : {})
  }
  const isFiveHour = rateLimitType === 'five_hour' || rateLimitType === 'session'
  const isSevenDay = rateLimitType === 'seven_day' || rateLimitType === 'weekly'
  if (!isFiveHour && !isSevenDay) {
    return null
  }
  const sessionId =
    typeof message.session_id === 'string' && message.session_id.trim()
      ? message.session_id.trim()
      : null
  return {
    configDir: configDir?.trim() || null,
    paneKey: null,
    sessionId,
    fiveHour: isFiveHour ? window : null,
    sevenDay: isSevenDay ? window : null
  }
}

export function publishClaudeStreamJsonRateLimitEvent(
  message: Record<string, unknown>,
  configDir: string | null
): boolean {
  const listener = streamJsonRateLimitListener
  if (!listener) {
    return false
  }
  const parsed = parseClaudeStreamJsonRateLimitEvent(message, configDir)
  if (!parsed) {
    return false
  }
  listener(parsed)
  return true
}
