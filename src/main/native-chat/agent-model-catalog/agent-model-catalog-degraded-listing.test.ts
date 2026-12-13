import { expect, it } from 'vitest'
import { AgentModelCatalogStore } from './agent-model-catalog-store'
import { parseAgyModelListing } from '../../antigravity/antigravity-model-listing'

const listing = (rows: string[]) => parseAgyModelListing(rows.join('\n'))
const levels = (family: string, name: string) =>
  ['high', 'medium', 'low'].map((level) => `${family}-${level}\t${name} (${level})`)
// What a live `agy acp` session, or a good `agy models` run, lists.
const FULL = listing([
  ...levels('gemini-4-neon', 'Gemini 4 Neon'),
  ...levels('gemini-4-argon', 'Gemini 4 Argon'),
  ...levels('gemini-3.8-flash', 'Gemini 3.8 Flash'),
  'gpt-oss-120b-medium\tGPT-OSS 120B (Medium)'
])
// A degraded `agy models` run: fewer rows, one renamed, one the full list lacks.
const DEGRADED = listing([
  ...levels('gemini-3.8-flash', 'Gemini 3.8 Flash Lite'),
  'claude-sonnet-4-6\tClaude Sonnet 4.6 (Thinking)'
])
const ONLY_FULL = ['gemini-4-neon', 'gemini-4-argon', 'gpt-oss-120b-medium']
const MINUTE = 60_000
const DAY = 24 * 60 * MINUTE

it('keeps complete Codex membership until a newer complete account listing supersedes it', () => {
  const { clock, store, ids } = catalog()
  const report = (values: string[], complete: boolean) =>
    store.recordSuccess(
      'fp',
      'codex',
      {
        origin: 'probe',
        complete,
        models: values.map((id) => ({ id, label: id, efforts: [], isDefault: false }))
      },
      'discovery'
    )
  report(['old'], true)
  clock.now += 15 * MINUTE
  expect(store.probeDue('fp')).toBe(true)
  report(['future'], false)
  expect(ids()).toEqual(['old'])
  expect(store.probeDue('fp')).toBe(false)
  clock.now += MINUTE
  expect(store.probeDue('fp')).toBe(true)
  report(['future'], true)
  expect(ids()).toEqual(['future'])
  expect(store.probeDue('fp')).toBe(false)
  store.expireAgent('codex')
  expect(store.observation('fp')).toBeNull()
  report(['other-account'], true)
  expect(ids()).toEqual(['other-account'])
})

function catalog() {
  const clock = { now: 1_000_000 }
  const store = new AgentModelCatalogStore({ now: () => clock.now })
  const write = (models: typeof FULL, source: 'discovery' | 'live', fp = 'fp') => {
    clock.now += 1
    return store.recordSuccess(
      fp,
      'antigravity',
      { models, origin: source === 'live' ? 'live-session' : 'probe' },
      source
    )
  }
  const ids = (fp = 'fp') => store.get(fp)?.models.map((model) => model.id) ?? []
  return { clock, store, write, ids }
}

it('a short probe adds to the directory, and a probe as long replaces it', () => {
  const { write, ids } = catalog()
  write(FULL, 'live')
  write(DEGRADED, 'discovery')
  expect(ids()).toEqual(expect.arrayContaining([...ONLY_FULL, 'claude-sonnet-4-6']))
  // As long as the 5 rows seen: it replaces them, also in front of the older chat listing.
  const next = listing(['n', 'o', 'p', 'q', 'r'].flatMap((id) => levels(id, id.toUpperCase())))
  write(next, 'discovery')
  expect(ids()).toEqual(next.map((model) => model.id))
})

it('a short probe preserves the full directory and lists again 24 hours later', () => {
  const { clock, write, ids, store } = catalog()
  write(FULL, 'discovery')
  clock.now += MINUTE
  write(DEGRADED, 'discovery')
  const probed = clock.now
  expect(ids()).toEqual(expect.arrayContaining([...ONLY_FULL, 'claude-sonnet-4-6']))
  expect(store.get('fp')?.models.find((model) => model.id === 'gemini-3.8-flash')?.label).toBe(
    'Gemini 3.8 Flash Lite'
  )
  clock.now = probed + DAY - 1
  expect(store.shouldRefresh('fp')).toBe(false)
  clock.now = probed + DAY
  expect(store.shouldRefresh('fp')).toBe(true)
})

it('a short probe lists again 24 hours later even after the clock stepped back', () => {
  const { clock, write, store } = catalog()
  write(FULL, 'discovery')
  clock.now -= 60 * MINUTE
  write(DEGRADED, 'discovery')
  const probed = clock.now
  clock.now = probed + DAY - 1
  expect(store.shouldRefresh('fp')).toBe(false)
  clock.now = probed + DAY
  expect(store.shouldRefresh('fp')).toBe(true)
})

it("selecting another account drops only the rows seen under that login; other homes' catalogs stay fresh", () => {
  const { write, ids, store } = catalog()
  for (const fp of ['host-fp', 'tavro-fp']) {
    write(FULL, 'discovery', fp)
    write(FULL, 'live', fp)
  }
  store.forgetSeenRows(['host-fp'])
  expect([store.shouldRefresh('host-fp'), store.shouldRefresh('tavro-fp')]).toEqual([true, false])
  write(DEGRADED, 'discovery', 'host-fp')
  write(DEGRADED, 'discovery', 'tavro-fp')
  expect(ids('host-fp')).toEqual(DEGRADED.map((model) => model.id))
  expect(ids('tavro-fp')).toEqual(expect.arrayContaining(ONLY_FULL))
})

it("a first probe still running when the account changes saves nothing of the previous account's", async () => {
  const { write, ids, store } = catalog()
  const previous = Promise.withResolvers<{ models: typeof FULL; origin: 'probe' }>()
  const probing = store.refresh('fp', 'antigravity', () => previous.promise)
  store.forgetSeenRows(['fp'])
  previous.resolve({ models: FULL, origin: 'probe' })
  await probing
  write(DEGRADED, 'discovery')
  expect(ids()).toEqual(DEGRADED.map((model) => model.id))
})

it('an equally long probe in the same millisecond as a chat listing replaces what it showed', () => {
  const store = new AgentModelCatalogStore({ now: () => 1_000_000 })
  const next = listing([
    ...levels('gemini-3.8-flash', 'Gemini 3.8 Flash Next'),
    ...['x', 'y', 'z'].flatMap((id) => levels(id, id.toUpperCase()))
  ])
  store.recordSuccess('fp', 'antigravity', { models: FULL, origin: 'live-session' }, 'live')
  store.recordSuccess('fp', 'antigravity', { models: next, origin: 'probe' }, 'discovery')
  expect(store.get('fp')?.models.map(({ id, label }) => [id, label])).toEqual([
    ['gemini-3.8-flash', 'Gemini 3.8 Flash Next'],
    ['x', 'X'],
    ['y', 'Y'],
    ['z', 'Z']
  ])
})

it('a Refresh lists its own catalog again past a failure hold and leaves sibling listings running', async () => {
  const { write, store } = catalog()
  write(FULL, 'discovery')
  write(FULL, 'discovery', 'other-fp')
  void store.refresh('other-fp', 'antigravity', () => new Promise(() => {}))
  await store.refresh('cold-fp', 'antigravity', () =>
    Promise.reject(new Error('agy models failed'))
  )
  expect(store.shouldRefresh('cold-fp')).toBe(false)
  const revision = store.retirementRevision('antigravity')
  store.relistScope('cold-fp')
  store.relistScope('fp')
  expect(store.shouldRefresh('cold-fp')).toBe(true)
  expect(store.shouldRefresh('fp')).toBe(true)
  expect(store.isListing('other-fp')).toBe(true)
  expect(store.retirementRevision('antigravity')).toBe(revision)
})

it('only a completed official check renews the directory deadline', async () => {
  const { clock, store, write } = catalog()
  write(FULL, 'discovery')
  const firstDeadline = store.get('fp')!.seen!.relistAfter!
  clock.now = firstDeadline
  const partial = Promise.withResolvers<void>()
  const completion = Promise.withResolvers<{ models: typeof FULL; origin: 'probe' }>()
  const running = store.refresh('fp', 'antigravity', async (_selected, _owner, publish) => {
    publish?.({ models: FULL, origin: 'probe' }, true)
    partial.resolve()
    return completion.promise
  })
  await partial.promise
  expect(store.get('fp')!.seen!.relistAfter).toBe(firstDeadline)
  completion.reject(new Error('official directory incomplete'))
  await running
  expect(store.get('fp')!.seen!.relistAfter).toBe(firstDeadline)
  store.relistScope('fp')
  await store.refresh('fp', 'antigravity', async (_selected, _owner, publish) => {
    publish?.({ models: FULL, origin: 'probe' }, true)
    return { models: FULL, origin: 'probe' }
  })
  expect(store.get('fp')!.seen!.relistAfter).toBe(firstDeadline + DAY)
})
