import { describe, expect, it } from 'vitest'
import { encodeUsageScanProjection } from './usage-scan-projection-encode'
import { reconcileUsageScanProjection } from './usage-scan-projection'

describe('usage scan report deltas', () => {
  it('reuses unchanged reports and preserves corrections, deletion and ordering across worker restarts', () => {
    const source = {
      sessions: [
        { sessionId: 'a', usageEvents: [{ inputTokens: 12 }] },
        { sessionId: 'b', usageEvents: [{ inputTokens: 20 }] },
        { sessionId: 'removed', usageEvents: [] }
      ],
      dailyAggregates: [{ day: '2026-12-04', inputTokens: 32 }]
    }
    const first = reconcileUsageScanProjection(structuredClone(encodeUsageScanProjection(source)))
    const unchangedWire = encodeUsageScanProjection(structuredClone(source), first.basis)
    expect(unchangedWire.sessions).toEqual([])
    expect(unchangedWire.dailyAggregates).toEqual([])
    const unchanged = reconcileUsageScanProjection(structuredClone(unchangedWire), first)
    expect(unchanged.sessions).toBe(first.sessions)
    expect(unchanged.dailyAggregates).toBe(first.dailyAggregates)
    const next = {
      sessions: [source.sessions[1], { sessionId: 'a', usageEvents: [{ inputTokens: 15 }] }],
      dailyAggregates: [{ day: '2026-12-04', inputTokens: 35 }]
    }
    const wire = encodeUsageScanProjection(next, first.basis)
    expect(wire.sessions).toEqual([{ sessionId: 'a', usageEvents: [{ inputTokens: 15 }] }])
    const reconciled = reconcileUsageScanProjection(structuredClone(wire), first)
    expect(reconciled.sessions).toEqual(next.sessions)
    expect(reconciled.dailyAggregates).toEqual([{ day: '2026-12-04', inputTokens: 35 }])
    expect(reconciled.sessions[0]).toBe(first.sessions[1])
    expect(first.sessions[0].usageEvents).toEqual([{ inputTokens: 12 }])
    const rebuilt = reconcileUsageScanProjection(encodeUsageScanProjection(next))
    expect(rebuilt).toEqual(reconciled)
  })

  it('rejects deltas without their basis or with missing or duplicate rows', () => {
    const original = { sessions: [{ sessionId: 'a' }], dailyAggregates: [1] }
    const first = reconcileUsageScanProjection(encodeUsageScanProjection(original))
    const next = encodeUsageScanProjection(original, first.basis)
    expect(() => reconcileUsageScanProjection(next)).toThrow('previous report')
    expect(() =>
      reconcileUsageScanProjection({
        ...next,
        projection: { ...next.projection, reuseDaily: false }
      })
    ).toThrow('missing session')
    expect(() =>
      reconcileUsageScanProjection(
        { ...next, sessions: [{ sessionId: 'a' }, { sessionId: 'a' }] },
        first
      )
    ).toThrow('duplicate session')
    expect(() =>
      reconcileUsageScanProjection(
        {
          ...next,
          projection: {
            ...next.projection,
            basis: {
              ...next.projection.basis,
              sessions: [
                ['a', 'x'],
                ['a', 'x']
              ]
            }
          }
        },
        first
      )
    ).toThrow('invalid session order')
    expect(() =>
      reconcileUsageScanProjection(
        {
          ...next,
          projection: {
            ...next.projection,
            basis: { ...next.projection.basis, sessions: [['a', 'changed']] }
          }
        },
        first
      )
    ).toThrow('mismatched session basis')
    expect(() =>
      reconcileUsageScanProjection(
        {
          ...next,
          projection: { ...next.projection, basis: { ...next.projection.basis, daily: 'changed' } }
        },
        first
      )
    ).toThrow('mismatched daily basis')
  })
})
