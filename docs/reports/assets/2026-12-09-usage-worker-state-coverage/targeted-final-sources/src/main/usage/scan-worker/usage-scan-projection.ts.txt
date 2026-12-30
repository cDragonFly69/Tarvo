export type UsageScanProjectionBasis = {
  sessions: [string, string][]
  daily: string
}

export type UsageScanProjection<TSession, TDaily> = {
  sessions: TSession[]
  dailyAggregates: TDaily[]
  basis?: UsageScanProjectionBasis
}

export type UsageScanProjectionDelta = {
  basis: UsageScanProjectionBasis
  reuseDaily: boolean
}

export function reconcileUsageScanProjection<TSession extends { sessionId: string }, TDaily>(
  value: {
    sessions: TSession[]
    dailyAggregates: TDaily[]
    projection?: UsageScanProjectionDelta
  },
  previous?: UsageScanProjection<TSession, TDaily>
): UsageScanProjection<TSession, TDaily> {
  const delta = value.projection
  if (!delta) {
    return { sessions: value.sessions, dailyAggregates: value.dailyAggregates }
  }
  if (delta.reuseDaily && !previous?.basis) {
    throw new Error('Usage scan delta requires its previous report.')
  }
  if (delta.reuseDaily && delta.basis.daily !== previous?.basis?.daily) {
    throw new Error('Usage scan delta has a mismatched daily basis.')
  }
  const priorHashes = new Map(previous?.basis?.sessions)
  const rows = new Map(
    previous?.basis ? previous.sessions.map((session) => [session.sessionId, session]) : []
  )
  const changed = new Set<string>()
  for (const session of value.sessions) {
    if (changed.has(session.sessionId)) {
      throw new Error('Usage scan delta contains a duplicate session.')
    }
    changed.add(session.sessionId)
    rows.set(session.sessionId, session)
  }
  const sessionOrder = delta.basis.sessions.map(([id]) => id)
  const order = new Set(sessionOrder)
  if (order.size !== sessionOrder.length || [...changed].some((id) => !order.has(id))) {
    throw new Error('Usage scan delta has an invalid session order.')
  }
  const sessions = delta.basis.sessions.map(([id, hash]) => {
    const row = rows.get(id)
    if (!row) {
      throw new Error('Usage scan delta references a missing session.')
    }
    if (!changed.has(id) && priorHashes.get(id) !== hash) {
      throw new Error('Usage scan delta has a mismatched session basis.')
    }
    return row
  })
  const unchanged =
    previous &&
    sessions.length === previous.sessions.length &&
    sessions.every((session, index) => session === previous.sessions[index])
  return {
    sessions: unchanged ? previous.sessions : sessions,
    dailyAggregates:
      delta.reuseDaily && previous ? previous.dailyAggregates : value.dailyAggregates,
    basis: delta.basis
  }
}
