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

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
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

function readWindow(info: unknown): ClaudeStatusLineWindow | null {
  if (!isRecord(info)) {
    return null
  }
  const usedPercentage = normalizeUsedPercent(info)
  if (usedPercentage === undefined) {
    return null
  }
  const resetsAt = readResetsAt(info)
  return {
    used_percentage: usedPercentage,
    ...(resetsAt !== undefined ? { resets_at: resetsAt } : {})
  }
}

/** Translate a Claude CLI stream-json `rate_limit_event` into the passive live usage feed. */
export function parseClaudeStreamJsonRateLimitEvent(
  message: Record<string, unknown>,
  configDir: string | null
): ClaudeStatusLineRateLimits | null {
  if (message.type !== 'rate_limit_event') {
    return null
  }
  const info = message.rate_limit_info
  if (!isRecord(info)) {
    return null
  }
  const rateLimitType = info.rateLimitType ?? info.rate_limit_type
  const named = readWindow(info)
  // Below the warning threshold the CLI reports usage only in unifiedWindows.
  const unified = isRecord(info.unifiedWindows) ? info.unifiedWindows : {}
  const isFiveHour = rateLimitType === 'five_hour' || rateLimitType === 'session'
  const isSevenDay = rateLimitType === 'seven_day' || rateLimitType === 'weekly'
  const fiveHour = (isFiveHour ? named : null) ?? readWindow(unified.five_hour)
  const sevenDay = (isSevenDay ? named : null) ?? readWindow(unified.seven_day)
  if (!fiveHour && !sevenDay) {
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
    fiveHour,
    sevenDay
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
