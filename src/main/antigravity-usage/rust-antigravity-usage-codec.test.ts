import { expect, test } from 'vitest'
import { parseAntigravityExternalResponse } from './rust-antigravity-usage-codec'

const RECORD = [
  'antigravity',
  'session-😀',
  1234.5,
  'model',
  null,
  4_294_967_296,
  2,
  3,
  4,
  5,
  null,
  'standard',
  'dedupe'
]
const documentFor = (record: unknown) => ({
  kind: 'external',
  encoding: 'compact-v1',
  readResults: [
    {
      index: 2,
      ok: true,
      data: {
        candidates: [[record, 1026, 4, ['a', 'b'], 1]],
        models: [[1026, 'model']]
      }
    },
    { index: 3, ok: true, data: null },
    { index: 4, ok: false }
  ],
  files: [{ root: '/r', path: '/r/a.db', records: [record] }]
})

test('compact external records preserve wide counters, nulls, metadata and independent cache snapshots', () => {
  const result = parseAntigravityExternalResponse(JSON.stringify(documentFor(RECORD)))
  const expected = {
    provider: 'antigravity',
    sessionId: 'session-😀',
    timestampMs: 1234.5,
    model: 'model',
    totals: {
      uncachedInputTokens: 4_294_967_296,
      cachedInputTokens: 2,
      cacheCreationTokens: 3,
      outputTokens: 4,
      reasoningTokens: 5
    },
    reportedCostUsd: null,
    speed: 'standard',
    dedupeKey: 'dedupe'
  }
  expect(result).toEqual({
    readResults: [
      {
        index: 2,
        ok: true,
        data: {
          candidates: [
            {
              record: expected,
              modelId: 1026,
              modelQuality: 4,
              keys: ['a', 'b'],
              timestampQuality: 1
            }
          ],
          models: new Map([[1026, 'model']])
        }
      },
      { index: 3, ok: true, data: null },
      { index: 4, ok: false }
    ],
    files: [{ root: '/r', path: '/r/a.db', records: [expected] }]
  })
  expect(result.files[0].records[0]).not.toBe(result.readResults[0].data!.candidates[0].record)
})

test('compact external decoding rejects unknown formats, truncated rows and invalid token or identity fields', () => {
  for (const record of [
    RECORD.slice(0, -1),
    [...RECORD, 'extra'],
    RECORD.map((v, i) => (i === 5 ? -1 : v)),
    RECORD.map((v, i) => (i === 6 ? Number.MAX_SAFE_INTEGER + 1 : v)),
    RECORD.map((v, i) => (i === 0 ? 'codex' : v)),
    RECORD.map((v, i) => (i === 11 ? 'fast' : v))
  ]) {
    expect(() => parseAntigravityExternalResponse(JSON.stringify(documentFor(record)))).toThrow()
  }
  const document = documentFor(RECORD)
  expect(() =>
    parseAntigravityExternalResponse(JSON.stringify({ ...document, encoding: 'compact-v2' }))
  ).toThrow()
  expect(() => parseAntigravityExternalResponse(JSON.stringify(document).slice(0, -1))).toThrow()
})
