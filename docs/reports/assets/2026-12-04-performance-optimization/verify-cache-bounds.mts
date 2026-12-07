import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { UsageSnapshotCache } from '../../../../src/main/usage/reporting/range-query/usage-snapshot-cache'

const cache = new UsageSnapshotCache<{ value: string }>()
const state = { sessions: [], dailyAggregates: [] }
const read = (key: string, value = key) => cache.read(state, key, () => ({ value }))
const first = read('a')
read('b')
read('c')
read('d')
assert.equal(read('a'), first)
read('e')
assert.equal(read('b', 'rebuilt').value, 'rebuilt')
assert.equal(read('a'), first)
assert.equal(read('oversized', 'x'.repeat(600_000)).value.length, 600_000)
assert.equal(read('oversized', 'small').value, 'small')
writeFileSync(
  join(import.meta.dirname, 'cache-bounds.json'),
  `${JSON.stringify(
    {
      passed: true,
      maxEntries: 4,
      oversizedOutputNotRetained: true,
      weighting: 'JSON character count, not observed JS heap or RSS',
      methodology:
        'Direct production class assertions for LRU read promotion and oversized output rejection; no browser or user data.'
    },
    null,
    2
  )}\n`
)
console.log('Cache admission and eviction verified.')
