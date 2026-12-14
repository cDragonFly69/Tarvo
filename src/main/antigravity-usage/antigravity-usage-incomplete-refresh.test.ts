import { mkdir, mkdtemp, readFile, rm, utimes } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { build } from 'esbuild'
import { expect, it, vi } from 'vitest'
import { resolveRustRuntimePath } from '../rust-runtime/rust-runtime-path'
import Database from '../sqlite/sync-database'
import { UsageScanWorkerClient } from '../usage/scan-worker/usage-scan-worker-client'
import { createTestUsageStoreHost } from '../usage/usage-store-host-test-fixture'
import { spawnWorkerThread } from '../worker-threads/worker-thread-spawn'
import { ANTIGRAVITY_CACHE_FILE_NAME } from './antigravity-usage-cache'
import { AntigravityUsageStore } from './store'

const UNTIL = '2026-12-08T00:00:00.000Z'
const SOURCE_MS = Date.parse('2026-12-07T12:00:00.000Z')
const FIRST_REFRESH = Date.parse(UNTIL)
const INCOMPLETE = 'Antigravity usage scan incomplete: unable to read all sources'

function usageStep(requestId: string, input: number): Uint8Array {
  const id = Buffer.from(requestId, 'utf8')
  // Usage payload: model 1026, input, output=3, request ID. Timestamps come from the fixture mtime.
  const usage = Uint8Array.from([0x08, 0x82, 0x08, 0x10, input, 0x18, 3, 0x5a, id.length, ...id])
  return Uint8Array.from([0x4a, usage.length, ...usage])
}

async function writeStep(
  path: string,
  step: Uint8Array,
  modificationMs = SOURCE_MS
): Promise<void> {
  const db = new Database(path)
  try {
    db.exec('CREATE TABLE IF NOT EXISTS steps(idx INTEGER, metadata BLOB); DELETE FROM steps;')
    db.prepare('INSERT INTO steps VALUES (0, ?)').run(step)
  } finally {
    db.close()
  }
  const date = new Date(modificationMs)
  await utimes(path, date, date)
}

it('keeps the verified usage snapshot and cache when an external scan can read only some databases', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'tavro-agy-incomplete-'))
  const userDataPath = join(dir, 'app-data')
  const conversations = join(dir, 'synthetic-provider', 'conversations')
  const sourceA = join(conversations, 'session-a.db')
  const sourceB = join(conversations, 'session-b.db')
  const cache = join(userDataPath, ANTIGRAVITY_CACHE_FILE_NAME)
  const entry = join(dir, 'usage-scan-worker.cjs')
  const rust = resolveRustRuntimePath()
  let client: UsageScanWorkerClient | undefined
  const clock = vi.spyOn(Date, 'now').mockReturnValue(FIRST_REFRESH)
  try {
    await mkdir(userDataPath)
    await mkdir(conversations, { recursive: true })
    await writeStep(sourceA, usageStep('usage-a', 11))
    await writeStep(sourceB, usageStep('usage-b', 22))
    await build({
      entryPoints: [resolve('src/main/usage/scan-worker/usage-scan-worker-entry.ts')],
      outfile: entry,
      bundle: true,
      platform: 'node',
      format: 'cjs',
      logLevel: 'silent'
    })
    const worker = new UsageScanWorkerClient({
      workerFactory: () =>
        spawnWorkerThread(entry, {
          name: 'tavro-usage-scan',
          env: { ...process.env, TAVRO_RUST_RUNTIME_PATH: rust }
        })
    })
    client = worker
    const store = new AntigravityUsageStore(createTestUsageStoreHost({ userDataPath }), (path) =>
      worker.antigravity(path, [conversations])
    )
    await store.setEnabled(true)
    const { scanState: before, ...verified } = await store.getSnapshot('all', 'all', 10, UNTIL)
    expect(before.lastScanCompletedAt).toBe(FIRST_REFRESH)
    expect(verified.summary).toMatchObject({ totalTokens: 39, sessions: 2, events: 2 })
    const oldCache = await readFile(cache, 'utf8')

    // A bad record in one formerly verified database must not commit the other database alone.
    await writeStep(sourceA, Uint8Array.from([0x80]), SOURCE_MS + 1_000)
    await writeStep(sourceB, usageStep('usage-b', 26), SOURCE_MS + 2_000)
    clock.mockReturnValue(FIRST_REFRESH + 1_000)
    const failure = await store.refresh(true).then(
      () => null,
      (error: unknown) => error
    )
    expect.soft(failure).toMatchObject({ message: INCOMPLETE })
    const { scanState: failed, ...retained } = await store.getSnapshot('all', 'all', 10, UNTIL)
    expect.soft(failed).toMatchObject({
      isScanning: false,
      hasAnyAntigravityData: true,
      lastScanCompletedAt: before.lastScanCompletedAt,
      lastScanError: INCOMPLETE
    })
    expect.soft(retained).toEqual(verified)
    expect.soft(await readFile(cache, 'utf8')).toBe(oldCache)

    await writeStep(sourceA, usageStep('usage-a', 11), SOURCE_MS + 3_000)
    clock.mockReturnValue(FIRST_REFRESH + 2_000)
    const recovered = await store.refresh(true)
    expect(recovered).toMatchObject({
      lastScanCompletedAt: FIRST_REFRESH + 2_000,
      lastScanError: null
    })
    expect((await store.getSnapshot('all', 'all', 10, UNTIL)).summary).toMatchObject({
      totalTokens: 43,
      sessions: 2,
      events: 2
    })
    expect(await readFile(cache, 'utf8')).not.toBe(oldCache)

    // A complete scan legitimately omits a deleted source.
    await rm(sourceA)
    await store.refresh(true)
    expect((await store.getSnapshot('all', 'all', 10, UNTIL)).summary).toMatchObject({
      totalTokens: 29,
      sessions: 1,
      events: 1
    })
    await store.flush()
  } finally {
    clock.mockRestore()
    await client?.dispose()
    await rm(dir, { recursive: true, force: true })
  }
})
