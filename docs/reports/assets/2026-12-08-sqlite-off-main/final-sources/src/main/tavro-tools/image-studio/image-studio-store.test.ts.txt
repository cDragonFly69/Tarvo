import { Buffer } from 'node:buffer'
import { expect, test, vi } from 'vitest'
import type { ImageStudioJob } from '../../../shared/tavro-tools/image-studio-contract'
import { createToolDatabaseFixture } from '../tavro-tool-database.test-fixture'
import { ImageStudio } from './image-studio'
import { ImageStudioStore, IMAGE_STUDIO_SCHEMA } from './image-studio-store'

test('image bytes and their receipt commit together and a later byte change fails validation', async () => {
  const fixture = await createToolDatabaseFixture(IMAGE_STUDIO_SCHEMA)
  const { db, inspection } = fixture
  try {
    const store = new ImageStudioStore(db)
    const job: ImageStudioJob = {
      id: '65bff06a-6f92-4444-89c7-94660b9e49c1',
      prompt: '静物',
      count: 1,
      accountIds: ['free'],
      rotateOnQuota: false,
      createdAt: '2026-11-27T00:00:00.000Z',
      state: 'running',
      images: [],
      attempts: []
    }
    const png = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aM/0AAAAASUVORK5CYII=',
      'base64'
    )
    await store.save(job)
    inspection.exec(
      "CREATE TRIGGER refuse_receipt BEFORE UPDATE ON image_jobs BEGIN SELECT RAISE(ABORT, 'receipt refused'); END"
    )
    await expect(
      store.saveImage(
        { ...job, state: 'completed' },
        { state: 'completed', mime: 'image/png', bytes: png },
        'free'
      )
    ).rejects.toThrow('receipt refused')
    expect(inspection.prepare('SELECT COUNT(*) AS count FROM image_files').get()?.count).toBe(0)
    expect((await store.get(job.id))?.state).toBe('running')
    inspection.exec('DROP TRIGGER refuse_receipt')
    const [receipt] = (
      await store.saveImage(
        { ...job, state: 'completed' },
        { state: 'completed', mime: 'image/png', bytes: png },
        'free'
      )
    ).images
    expect((await store.get(job.id))?.state).toBe('completed')
    expect(Buffer.from((await store.file(job.id, receipt.id, receipt.sha256)).bytes)).toEqual(png)
    inspection
      .prepare('UPDATE image_files SET content = ? WHERE job_id = ? AND id = ?')
      .run(Buffer.alloc(png.length), job.id, receipt.id)
    await expect(store.file(job.id, receipt.id, receipt.sha256)).rejects.toThrow('与生图回执不一致')
  } finally {
    await fixture.close()
  }
})

test('concurrent duplicate submissions run once and deletion waits for the active receipt', async () => {
  const fixture = await createToolDatabaseFixture(IMAGE_STUDIO_SCHEMA)
  const store = new ImageStudioStore(fixture.db)
  const started = Promise.withResolvers<void>()
  const result = Promise.withResolvers<{ state: 'cancelled' }>()
  let calls = 0
  const studio = new ImageStudio(store, '', {
    listAccounts: async () => ({ accounts: [], activeAccountId: null }),
    probe: async () => {
      throw new Error('unused')
    },
    run: async () => {
      throw new Error('unused')
    },
    resolveApi: async () => ({
      name: 'fixture',
      run: async (_prompt, signal) => {
        calls++
        signal.addEventListener('abort', () => result.resolve({ state: 'cancelled' }), {
          once: true
        })
        started.resolve()
        return result.promise
      }
    })
  })
  const input = {
    id: 'cdad35e3-4e0c-4fe6-90c3-d8ce40b97fca',
    prompt: 'fixture',
    count: 1,
    accountIds: [],
    rotateOnQuota: false,
    apiProfile: {
      id: '7190fc73-7e0c-45a0-a5a4-862ab4b692ea',
      revision: 'aa049ac2-8579-4dc4-9e27-8938f8fd40e8'
    }
  }
  try {
    await Promise.all([studio.start(input), studio.start(input)])
    await started.promise
    await studio.deleteJob(input.id)
    expect(calls).toBe(1)
    expect(await store.get(input.id)).toBeUndefined()
    expect(
      fixture.inspection.prepare('SELECT COUNT(*) AS count FROM image_files').get()?.count
    ).toBe(0)
  } finally {
    result.resolve({ state: 'cancelled' })
    await studio.shutdown()
    await fixture.close()
  }
})

test('image rotation advances after definite quota exhaustion and stops at an unknown result', async () => {
  const fixture = await createToolDatabaseFixture(IMAGE_STUDIO_SCHEMA)
  const { db } = fixture
  const id = '8b9ff06a-6f92-4444-89c7-94660b9e49c1'
  const accounts = ['first', 'second', 'third'].map((name) => ({
    id: name,
    email: `${name}@example.test`,
    createdAt: 0,
    updatedAt: 0,
    lastAuthenticatedAt: 0
  }))
  try {
    const store = new ImageStudioStore(db)
    const attempts: string[] = []
    const studio = new ImageStudio(store, '', {
      listAccounts: async () => ({ accounts, activeAccountId: null }),
      probe: async (account) => ({
        id: account.id,
        name: account.email,
        ready: true,
        plan: 'free'
      }),
      run: async ({ account }) => {
        attempts.push(account.id)
        return { state: account.id === 'first' ? 'quota' : 'unconfirmed' }
      }
    })
    await studio.start({
      id,
      prompt: '静物',
      count: 2,
      accountIds: accounts.map((account) => account.id),
      rotateOnQuota: true
    })
    await vi.waitFor(async () => expect((await store.get(id))?.state).toBe('unconfirmed'))
    expect(attempts).toEqual(['first', 'second'])
    expect((await store.get(id))?.attempts.map((attempt) => attempt.state)).toEqual([
      'quota',
      'unconfirmed'
    ])
    expect((await store.get(id))?.images).toEqual([])
    const recordedIds = (await store.get(id))?.attempts.map((attempt) => attempt.id)
    expect(new Set(recordedIds).size).toBe(2)
    expect((await store.get(id))?.attempts.map((attempt) => attempt.id)).toEqual(recordedIds)
  } finally {
    await fixture.close()
  }
})

test('legacy attempt identities survive reloads and receipt updates', async () => {
  const fixture = await createToolDatabaseFixture(IMAGE_STUDIO_SCHEMA)
  const { db, inspection } = fixture
  const id = 'a64cd06a-6f92-4444-89c7-94660b9e49c1'
  try {
    const store = new ImageStudioStore(db)
    const legacy = {
      id,
      prompt: '静物',
      count: 2,
      accountIds: ['free'],
      rotateOnQuota: false,
      createdAt: '2026-11-27T00:00:00.000Z',
      state: 'failed',
      images: [],
      attempts: [
        { accountName: 'same account', state: 'completed' },
        { accountName: 'same account', state: 'failed' }
      ]
    }
    inspection
      .prepare('INSERT INTO image_jobs (id, created_at, body) VALUES (?, ?, ?)')
      .run(id, legacy.createdAt, JSON.stringify(legacy))
    const recorded = (await store.get(id))!
    const expected = [`${id}:attempt:1`, `${id}:attempt:2`]
    expect(recorded.attempts.map((attempt) => attempt.id)).toEqual(expected)
    expect((await store.list())[0]?.attempts.map((attempt) => attempt.id)).toEqual(expected)
    await store.save({ ...recorded, error: 'Recorded failure detail' })
    expect((await store.get(id))?.attempts.map((attempt) => attempt.id)).toEqual(expected)
  } finally {
    await fixture.close()
  }
})

test('a persisted submission keeps its model and rejects reuse with another model', async () => {
  const fixture = await createToolDatabaseFixture(IMAGE_STUDIO_SCHEMA)
  const { db } = fixture
  const input = {
    id: 'c68af06a-6f92-4444-89c7-94660b9e49c1',
    prompt: '静物',
    count: 1,
    accountIds: [],
    apiProfile: {
      id: '7190fc73-7e0c-45a0-a5a4-862ab4b692ea',
      revision: 'aa049ac2-8579-4dc4-9e27-8938f8fd40e8'
    },
    model: 'vendor/custom-image-model',
    rotateOnQuota: false
  }
  try {
    await new ImageStudioStore(db).save({
      ...input,
      createdAt: '2026-11-29T00:00:00.000Z',
      state: 'failed',
      error: 'The provider rejected this model.',
      images: [],
      attempts: []
    })
    const studio = new ImageStudio(new ImageStudioStore(db), '', {
      listAccounts: async () => ({ accounts: [], activeAccountId: null }),
      probe: async () => {
        throw new Error('A persisted submission must not be probed again')
      },
      run: async () => {
        throw new Error('A persisted submission must not run again')
      }
    })
    expect((await studio.list())[0]?.model).toBe('vendor/custom-image-model')
    expect((await studio.start(input)).state).toBe('failed')
    await expect(studio.start({ ...input, model: 'another-image-model' })).rejects.toThrow(
      '此提交已用于其他生图要求。'
    )
  } finally {
    await fixture.close()
  }
})
