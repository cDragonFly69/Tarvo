import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from 'vitest'
import { CcSwitchRouteStampCache } from './cc-switch-route-stamp-cache'

test('skips caching stale loader results when clear() runs concurrently', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'tavro-stamp-cache-'))
  const dbPath = join(dir, 'cc-switch.db')
  try {
    await writeFile(dbPath, 'sqlite-bytes')
    const cache = new CcSwitchRouteStampCache()

    let releaseFirstLoader!: () => void
    const firstLoaderStarted = new Promise<void>((resolve) => {
      releaseFirstLoader = resolve
    })
    let resolveFirstValue!: (value: string) => void
    const firstValuePromise = new Promise<string>((resolve) => {
      resolveFirstValue = resolve
    })

    let loaderCalls = 0
    const firstRead = cache.read('route-key', dbPath, async () => {
      loaderCalls += 1
      releaseFirstLoader()
      return firstValuePromise
    })

    await firstLoaderStarted
    // Invalidate cache while the first loader is still in flight.
    cache.clear()
    resolveFirstValue('stale-value')
    expect(await firstRead).toBe('stale-value')

    // Subsequent read must not see the stale value; it must invoke loader again.
    const secondRead = await cache.read('route-key', dbPath, async () => {
      loaderCalls += 1
      return 'fresh-value'
    })
    expect(secondRead).toBe('fresh-value')
    expect(loaderCalls).toBe(2)

    // Now the fresh value is cached and subsequent read hits cache without calling loader.
    const thirdRead = await cache.read('route-key', dbPath, async () => {
      loaderCalls += 1
      return 'unexpected-third-value'
    })
    expect(thirdRead).toBe('fresh-value')
    expect(loaderCalls).toBe(2)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})
