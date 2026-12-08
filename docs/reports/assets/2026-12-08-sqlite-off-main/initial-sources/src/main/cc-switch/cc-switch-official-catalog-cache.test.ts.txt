import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from 'vitest'
import { createCcSwitchOfficialPublicCatalog } from './cc-switch-official-catalog-cache'
import { createOfficialCatalogFileStore } from './cc-switch-official-catalog-file'
import { bundledOfficialModelCatalogs } from '../../shared/cc-switch/cc-switch-official-catalog-snapshot'

test('official catalogs survive restart, deduplicate loads and preserve saved models through conditional checks and outages', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'official-catalog-'))
  const day = 24 * 60 * 60_000
  let now = 1000
  let requests = 0
  let status = 200
  let body = JSON.stringify({
    models: [{ slug: 'gpt-current', display_name: 'Current', visibility: 'list' }]
  })
  const headers: Headers[] = []
  const errors: unknown[] = []
  const factory = () =>
    createCcSwitchOfficialPublicCatalog({
      persistence: createOfficialCatalogFileStore(directory),
      now: () => now,
      reportError: (error) => errors.push(error),
      http: () => ({
        proxySession: () => null,
        fetch: async (_url, init) => {
          requests += 1
          headers.push(new Headers(init?.headers))
          return new Response(status === 304 ? null : body, {
            status,
            headers: { etag: '"revision"' }
          })
        }
      })
    })
  try {
    const load = factory()
    const request = { app: 'codex' as const, brand: 'openai' }
    expect(await load({ ...request, cachedOnly: true })).toEqual({
      models: [],
      error: null,
      nextCheckAt: 0
    })
    expect(requests).toBe(0)
    const [first, concurrent] = await Promise.all([
      load(request),
      load({ ...request, refresh: true })
    ])
    expect(concurrent.models).toBe(first.models)
    expect(requests).toBe(1)
    expect(first.models.map((model) => model.id)).toEqual(['gpt-current'])
    expect((await load({ ...request, app: 'claude' })).models).toBe(first.models)
    const restarted = factory()
    expect(await restarted(request)).toEqual(first)
    expect(requests).toBe(1)

    now += day
    status = 304
    const unchanged = await load(request)
    expect(unchanged.models).toBe(first.models)
    expect(unchanged.nextCheckAt).toBe(now + day)
    expect(headers[1]!.get('if-none-match')).toBe('"revision"')
    status = 200
    body += '\n'
    expect((await load({ ...request, refresh: true })).models).toBe(first.models)

    status = 503
    const failed = await load({ ...request, refresh: true })
    expect(failed.error).toBe('network')
    expect(failed.models).toBe(first.models)
    expect(failed.nextCheckAt).toBe(now + 60 * 60_000)
    expect(await factory()(request)).toEqual(failed)
    expect(requests).toBe(4)
    expect(errors).toHaveLength(1)
    status = 200
    body = body.replaceAll('gpt-current', 'gpt-new')
    now += 60 * 60_000
    const updated = await load(request)
    expect(updated.models.map((model) => model.id)).toEqual(['gpt-new'])
    expect(updated.error).toBeNull()
    expect(updated.models[0]!.catalogSource!.fetchedAt).toBe(now)
    expect((await load({ ...request, brand: 'unsupported', refresh: true })).error).toBe(
      'unavailable'
    )
    expect(requests).toBe(5)
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})

test('cache files reject traversal, damaged data and injected HTTP validators; recovery reports storage errors', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'official-catalog-'))
  const storage = createOfficialCatalogFileStore(directory)
  const errors: unknown[] = []
  try {
    await expect(storage.read('../outside')).rejects.toThrow('cache key')
    await writeFile(join(directory, 'openai.json'), '{broken')
    const load = createCcSwitchOfficialPublicCatalog({
      persistence: storage,
      reportError: (error) => errors.push(error),
      http: () => ({
        proxySession: () => null,
        fetch: async () =>
          new Response(
            '{"models":[{"slug":"gpt-current","display_name":"Current","visibility":"list"}]}',
            {
              headers: { etag: '"valid"' }
            }
          )
      })
    })
    expect((await load({ app: 'codex', cachedOnly: true })).error).toBe('storage')
    const recovered = await load({ app: 'codex' })
    expect(recovered.error).toBeNull()
    expect(recovered.models.map((model) => model.id)).toEqual(['gpt-current'])
    expect(errors).toHaveLength(1)
    const document = JSON.parse(await readFile(join(directory, 'openai.json'), 'utf8'))
    document.documents[0].etag = 'valid\r\nAuthorization: injected'
    await writeFile(join(directory, 'openai.json'), JSON.stringify(document))
    await expect(storage.read('openai')).rejects.toThrow()
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})

test('an empty failed cache is seeded offline, persists before first display, and never replaces a saved revision', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'official-catalog-'))
  const storage = createOfficialCatalogFileStore(directory)
  const seed = bundledOfficialModelCatalogs.openai!
  let requests = 0
  const factory = () =>
    createCcSwitchOfficialPublicCatalog({
      persistence: createOfficialCatalogFileStore(directory),
      initialCatalog: (brand) => bundledOfficialModelCatalogs[brand],
      now: () => seed.nextCheckAt - 1,
      reportError: () => {},
      http: () => ({
        proxySession: () => null,
        fetch: async () => {
          requests += 1
          throw new Error('Offline')
        }
      })
    })
  try {
    await storage.write('openai', { models: [], documents: [], error: 'network', nextCheckAt: 0 })
    const load = factory()
    const first = await load({ app: 'codex', cachedOnly: true })
    expect(first.models.length).toBeGreaterThan(0)
    expect(first.models).toEqual(seed.models)
    expect(first.error).toBe('network')
    expect((await storage.read('openai'))!.models).toEqual(first.models)
    expect(requests).toBe(0)
    expect(await factory()({ app: 'codex' })).toEqual(first)
    expect(requests).toBe(0)

    const failed = await load({ app: 'codex', refresh: true })
    expect(failed.models).toEqual(seed.models)
    expect(failed.error).toBe('network')
    expect(await factory()({ app: 'codex' })).toEqual(failed)
    expect(requests).toBe(1)

    const saved = { ...seed.models[0]!, label: 'Previously saved official revision' }
    await storage.write('openai', { ...failed, models: [saved], documents: [] })
    expect((await factory()({ app: 'codex', cachedOnly: true })).models).toEqual([saved])
    const fresh = await factory()({ app: 'claude', cachedOnly: true })
    expect(fresh.models).toEqual(bundledOfficialModelCatalogs.anthropic!.models)
    expect((await storage.read('anthropic'))!.models).toEqual(fresh.models)
    expect(requests).toBe(1)
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})
