import type {
  UsageLogEntry,
  UsageLogProvider
} from '../../../shared/agent-usage/analytics/usage-log-types'
import { isRecord } from '../../../shared/agent-status/child-work/agent-status-child-work-value-guards'

const LIVE_SCAN_MIN_AGE_MS = 15_000
const RETENTION_MS = 48 * 60 * 60 * 1000
const MAX_LOG_ENTRIES = 1000
type LogState = {
  sessions: unknown[]
  scanState: { enabled: boolean; lastScanStartedAt: number | null; lastScanError: string | null }
}

export function createProviderUsageLogReader(
  load: () => Promise<void>,
  provider: () => UsageLogProvider | undefined,
  read: () => LogState,
  refresh: () => Promise<unknown>
) {
  return async (scope: 'all' | 'tavro', limit = 200): Promise<UsageLogEntry[]> => {
    await load()
    return readProviderUsageLog(provider(), scope, limit, read, refresh)
  }
}

export async function readProviderUsageLog(
  provider: UsageLogProvider | undefined,
  scope: 'all' | 'tavro',
  limit: number,
  read: () => LogState,
  refresh: () => Promise<unknown>
): Promise<UsageLogEntry[]> {
  if (!provider) {
    throw new Error('This provider does not support usage logs.')
  }
  if (!read().scanState.enabled) {
    return []
  }
  if (Date.now() - (read().scanState.lastScanStartedAt ?? 0) >= LIVE_SCAN_MIN_AGE_MS) {
    await refresh()
  }
  const state = read()
  if (state.scanState.lastScanError) {
    throw new Error(state.scanState.lastScanError)
  }
  return projectUsageEventLog(state.sessions, provider, scope, limit)
}

function count(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null
}

type UsageLogCandidate = {
  event: Record<string, unknown>
  id: string
  sessionId: string
  timestamp: string
  time: number
  inputIndex: number
}

function compareUsageLogCandidates(a: UsageLogCandidate, b: UsageLogCandidate): number {
  return b.time - a.time || a.id.localeCompare(b.id) || a.inputIndex - b.inputIndex
}

// As in quick-open-path-search: keep the worst retained candidate at the heap root.
class UsageLogSelection {
  private readonly heap: UsageLogCandidate[] = []
  private readonly limit: number
  private inputIndex = 0

  constructor(limit: number) {
    this.limit = limit
  }

  consider(
    event: Record<string, unknown>,
    provider: UsageLogProvider,
    sessionId: string,
    timestamp: string,
    time: number,
    eventIndex: number
  ): void {
    const worst = this.heap[0]
    const full = this.heap.length === this.limit
    if (full && time < worst.time) {
      return
    }
    const id = JSON.stringify([provider, sessionId, timestamp, eventIndex])
    if (full && time === worst.time && id.localeCompare(worst.id) >= 0) {
      return
    }
    const candidate = { event, id, sessionId, timestamp, time, inputIndex: this.inputIndex++ }
    if (!full) {
      this.heap.push(candidate)
      let index = this.heap.length - 1
      while (index > 0) {
        const parent = Math.floor((index - 1) / 2)
        if (compareUsageLogCandidates(this.heap[index], this.heap[parent]) <= 0) {
          break
        }
        ;[this.heap[index], this.heap[parent]] = [this.heap[parent], this.heap[index]]
        index = parent
      }
      return
    }
    this.heap[0] = candidate
    let index = 0
    while (index * 2 + 1 < this.heap.length) {
      const left = index * 2 + 1
      const right = left + 1
      const worse =
        right < this.heap.length && compareUsageLogCandidates(this.heap[right], this.heap[left]) > 0
          ? right
          : left
      if (compareUsageLogCandidates(this.heap[worse], this.heap[index]) <= 0) {
        break
      }
      ;[this.heap[index], this.heap[worse]] = [this.heap[worse], this.heap[index]]
      index = worse
    }
  }

  entries(): UsageLogCandidate[] {
    return this.heap.sort(compareUsageLogCandidates)
  }
}

/** Events are already deduplicated by the scanner; projecting them never creates a second ledger. */
export function projectUsageEventLog(
  sessions: readonly unknown[],
  provider: UsageLogProvider,
  scope: 'all' | 'tavro',
  limit = 200,
  now = Date.now()
): UsageLogEntry[] {
  const capacity = Math.min(MAX_LOG_ENTRIES, Math.max(0, Math.floor(limit)))
  if (!(capacity > 0)) {
    return []
  }
  const selection = new UsageLogSelection(capacity)
  for (const session of sessions) {
    if (!isRecord(session) || !Array.isArray(session.usageEvents)) {
      continue
    }
    for (let index = 0; index < session.usageEvents.length; index++) {
      const event: unknown = session.usageEvents[index]
      if (!isRecord(event) || typeof event.timestamp !== 'string') {
        continue
      }
      const timestamp = event.timestamp
      const time = Date.parse(timestamp)
      if (!Number.isFinite(time) || time < now - RETENTION_MS || time > now) {
        continue
      }
      if (scope === 'tavro' && typeof event.worktreeId !== 'string') {
        continue
      }
      const sessionId = typeof event.sessionId === 'string' ? event.sessionId : session.sessionId
      if (typeof sessionId !== 'string') {
        continue
      }
      selection.consider(event, provider, sessionId, timestamp, time, index)
    }
  }
  return selection.entries().map(({ event, id, sessionId, timestamp }) => {
    const claude = provider === 'claude'
    const cached = count(claude ? event.cacheReadTokens : event.cachedInputTokens)
    const written = count(claude ? event.cacheWriteTokens : event.cacheWriteInputTokens)
    const input = count(event.inputTokens)
    const output = count(event.outputTokens)
    const source =
      typeof event.source === 'string' && event.source.trim() ? event.source.trim() : null
    const account =
      typeof event.account === 'string' && event.account.trim()
        ? event.account.trim()
        : typeof event.accountLabel === 'string' && event.accountLabel.trim()
          ? event.accountLabel.trim()
          : null
    const billing =
      event.billing === 'subscription' || event.billing === 'api' ? event.billing : null
    const nonInclusiveNonClaude = !claude && input !== null && cached !== null && cached > input
    const reportedTotal = count(event.totalTokens)
    return {
      id,
      provider,
      sessionId,
      timestamp,
      model: typeof event.model === 'string' ? event.model : null,
      ...(source ? { source } : {}),
      ...(account ? { account } : {}),
      ...(billing ? { billing } : {}),
      inputTokens:
        claude || nonInclusiveNonClaude
          ? input
          : input !== null && cached !== null
            ? Math.max(0, input - cached)
            : null,
      cachedInputTokens: cached,
      cacheWriteTokens: written,
      outputTokens: output,
      totalTokens: claude
        ? input !== null && output !== null && cached !== null && written !== null
          ? input + output + cached + written
          : null
        : nonInclusiveNonClaude
          ? Math.max(reportedTotal ?? 0, input + cached + (output ?? 0))
          : reportedTotal,
      costUsd: count(event.estimatedCostUsd)
    }
  })
}
