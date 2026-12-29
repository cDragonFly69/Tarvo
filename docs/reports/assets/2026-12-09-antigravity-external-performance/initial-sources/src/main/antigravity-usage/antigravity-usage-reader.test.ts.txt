import { mkdtemp, mkdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import Database from '../sqlite/sync-database'
import {
  decodeAntigravityUsageCache,
  encodeAntigravityUsageCache,
  makeAntigravityUsageCache
} from './antigravity-usage-cache'
import { readAntigravityUsage } from './antigravity-usage-reader'

function encodeVarint(value: number): number[] {
  const out: number[] = []
  let remaining = value
  while (remaining >= 0x80) {
    out.push((remaining & 0x7f) | 0x80)
    remaining = Math.floor(remaining / 128)
  }
  out.push(remaining)
  return out
}

function fieldVarint(fieldNumber: number, value: number): Uint8Array {
  return Uint8Array.from([...encodeVarint((fieldNumber << 3) | 0), ...encodeVarint(value)])
}

function fieldBytes(fieldNumber: number, payload: Uint8Array): Uint8Array {
  const header = encodeVarint((fieldNumber << 3) | 2)
  const length = encodeVarint(payload.length)
  const out = new Uint8Array(header.length + length.length + payload.length)
  out.set(header, 0)
  out.set(length, header.length)
  out.set(payload, header.length + length.length)
  return out
}

function concatBytes(...chunks: Uint8Array[]): Uint8Array {
  const total = chunks.reduce((sum, chunk) => sum + chunk.length, 0)
  const out = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    out.set(chunk, offset)
    offset += chunk.length
  }
  return out
}

function encodeString(fieldNumber: number, value: string): Uint8Array {
  return fieldBytes(fieldNumber, new TextEncoder().encode(value))
}

describe('t3code Antigravity local database usage reader', () => {
  it('decodes protobuf step usage, deduplicates across roots, and round-trips cache', async () => {
    const root = await mkdtemp(join(tmpdir(), 'tavro-agy-reader-'))
    try {
      const convA = join(root, 'a', 'conversations')
      const convB = join(root, 'b', 'conversations')
      await mkdir(convA, { recursive: true })
      await mkdir(convB, { recursive: true })

      const timestampSec = Math.floor(Date.parse('2026-12-06T12:00:00Z') / 1000)
      const tsMsg = fieldVarint(1, timestampSec)
      const usageMsg = concatBytes(
        fieldVarint(1, 1026), // claude-opus-4-6
        fieldVarint(2, 100), // uncached input
        fieldVarint(3, 40), // output
        fieldVarint(4, 15), // cache write
        fieldVarint(5, 80), // cache read
        fieldVarint(9, 10), // reasoning
        encodeString(11, 'req-dedupe-1')
      )
      const stepBlob = concatBytes(fieldBytes(8, tsMsg), fieldBytes(9, usageMsg))

      for (const dir of [convA, convB]) {
        const db = new Database(join(dir, 'session-1.db'))
        db.exec('CREATE TABLE steps(idx INTEGER, metadata BLOB);')
        db.prepare('INSERT INTO steps VALUES (?, ?)').run(0, stepBlob)
        db.close()
      }

      const cache = makeAntigravityUsageCache()
      const first = await readAntigravityUsage([convA, convB], 0, cache)
      const records = first.files.flatMap((file) => file.records)
      expect(records).toHaveLength(1)
      expect(records[0]).toMatchObject({
        provider: 'antigravity',
        model: 'claude-opus-4-6',
        timestampMs: timestampSec * 1000,
        totals: {
          uncachedInputTokens: 100,
          cachedInputTokens: 80,
          cacheCreationTokens: 15,
          outputTokens: 40,
          reasoningTokens: 10
        }
      })

      const decoded = decodeAntigravityUsageCache(JSON.parse(encodeAntigravityUsageCache(cache)))
      expect(decoded.size).toBe(2)
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  })
})
