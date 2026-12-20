import { describe, expect, it } from 'vitest'
import {
  decodeLogHeader,
  decodeTerminalHistoryLog,
  encodeLogBatch,
  encodeLogHeader
} from '../terminal-history-log'

import type { PendingOutputRecord } from '../../../protocol/daemon-rpc-contract'

function buildLog(generation: number, batches: { seq: number; records: PendingOutputRecord[] }[]) {
  return Buffer.concat([
    encodeLogHeader(generation),
    ...batches.map((batch) => encodeLogBatch(batch.seq, batch.records))
  ])
}

describe('terminal history log codec', () => {
  it('rejects bad magic and unknown format versions', () => {
    expect(decodeLogHeader(Buffer.from('NOPE\x01\x00\x00\x00\x00', 'latin1'))).toBeNull()
    const wrongVersion = encodeLogHeader(1)
    wrongVersion.writeUInt8(99, 4)
    expect(decodeLogHeader(wrongVersion)).toBeNull()
    expect(decodeTerminalHistoryLog(wrongVersion)).toBeNull()
    expect(decodeLogHeader(Buffer.alloc(3))).toBeNull()
  })

  it('rejects the whole log on a batch sequence gap', () => {
    // A missing take batch leaves a hole that makes terminal replay unsafe.
    const log = decodeTerminalHistoryLog(
      buildLog(1, [
        { seq: 5, records: [{ kind: 'output', data: 'a' }] },
        { seq: 7, records: [{ kind: 'output', data: 'b' }] }
      ])
    )
    expect(log).toBeNull()
  })

  it('truncates a torn final frame and keeps the complete prefix', () => {
    const full = buildLog(2, [
      { seq: 1, records: [{ kind: 'output', data: 'complete' }] },
      { seq: 2, records: [{ kind: 'output', data: 'torn-away-tail' }] }
    ])
    for (const cut of [1, 3, 7] as const) {
      const torn = full.subarray(0, full.length - cut)
      const log = decodeTerminalHistoryLog(torn)
      expect(log).not.toBeNull()
      expect(log!.truncatedTail).toBe(true)
      expect(log!.batches[0]).toEqual({
        seq: 1,
        records: [{ kind: 'output', data: 'complete' }]
      })
    }
  })

  it.each([0, 1])('keeps only recorded batches after a tear, prefix: %i', (prefix) => {
    const batches = prefix ? [{ seq: 1, records: [{ kind: 'clear' as const }] }] : []
    const before = buildLog(3, batches)
    const next = encodeLogBatch(prefix + 1, [{ kind: 'output', data: 'x' }])
    // Includes a partial marker, an exact marker, partial record header and missing payload.
    for (let end = 1; end < next.length; end++) {
      const cut = Buffer.concat([before, next.subarray(0, end)])
      expect(decodeTerminalHistoryLog(cut)).toEqual({
        generation: 3,
        batches,
        truncatedTail: true,
        ...(prefix === 0 && end >= 9 ? { tornFirstBatch: true } : {})
      })
    }
    expect(decodeTerminalHistoryLog(before)).toEqual({
      generation: 3,
      batches,
      truncatedTail: false
    })
    expect(decodeTerminalHistoryLog(Buffer.concat([before, next]))).toEqual({
      generation: 3,
      batches: [...batches, { seq: prefix + 1, records: [{ kind: 'output', data: 'x' }] }],
      truncatedTail: false
    })
  })

  it('treats a record frame before any batch frame as unreadable', () => {
    const orphanRecord = Buffer.concat([
      encodeLogHeader(0),
      // Strip the batch frame to create an orphan output record.
      encodeLogBatch(1, [{ kind: 'output', data: 'x' }]).subarray(9)
    ])
    expect(decodeTerminalHistoryLog(orphanRecord)).toBeNull()
  })
})
