import { Buffer } from 'node:buffer'
import { expect, test, vi } from 'vitest'
import type { ImageStudioJob } from '../../../shared/dravion-tools/image-studio-contract'
import SyncDatabase from '../../sqlite/sync-database'
import { ImageStudio } from './image-studio'
import { ImageStudioStore } from './image-studio-store'

test('image bytes and their receipt commit together and a later byte change fails validation', () => {
  const db = new SyncDatabase(':memory:')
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
    store.save(job)
    const [receipt] = store.saveImage(
      { ...job, state: 'completed' },
      { state: 'completed', mime: 'image/png', bytes: png },
      'free'
    ).images
    expect(store.get(job.id)?.state).toBe('completed')
    expect(Buffer.from(store.file(job.id, receipt.id, receipt.sha256).bytes)).toEqual(png)
    db.prepare('UPDATE image_files SET content = ? WHERE job_id = ? AND id = ?').run(
      Buffer.alloc(png.length),
      job.id,
      receipt.id
    )
    expect(() => store.file(job.id, receipt.id, receipt.sha256)).toThrow('与生图回执不一致')
  } finally {
    db.close()
  }
})

test('image rotation advances after definite quota exhaustion and stops at an unknown result', async () => {
  const db = new SyncDatabase(':memory:')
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
    studio.start({
      id,
      prompt: '静物',
      count: 2,
      accountIds: accounts.map((account) => account.id),
      rotateOnQuota: true
    })
    await vi.waitFor(() => expect(store.get(id)?.state).toBe('unconfirmed'))
    expect(attempts).toEqual(['first', 'second'])
    expect(store.get(id)?.attempts.map((attempt) => attempt.state)).toEqual([
      'quota',
      'unconfirmed'
    ])
    expect(store.get(id)?.images).toEqual([])
    const recordedIds = store.get(id)?.attempts.map((attempt) => attempt.id)
    expect(new Set(recordedIds).size).toBe(2)
    expect(store.get(id)?.attempts.map((attempt) => attempt.id)).toEqual(recordedIds)
  } finally {
    db.close()
  }
})

test('legacy attempt identities survive reloads and receipt updates', () => {
  const db = new SyncDatabase(':memory:')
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
    db.prepare('INSERT INTO image_jobs (id, created_at, body) VALUES (?, ?, ?)').run(
      id,
      legacy.createdAt,
      JSON.stringify(legacy)
    )
    const recorded = store.get(id)!
    const expected = [`${id}:attempt:1`, `${id}:attempt:2`]
    expect(recorded.attempts.map((attempt) => attempt.id)).toEqual(expected)
    expect(store.list()[0]?.attempts.map((attempt) => attempt.id)).toEqual(expected)
    store.save({ ...recorded, error: 'Recorded failure detail' })
    expect(store.get(id)?.attempts.map((attempt) => attempt.id)).toEqual(expected)
  } finally {
    db.close()
  }
})

test('a persisted submission keeps its model and rejects reuse with another model', () => {
  const db = new SyncDatabase(':memory:')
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
    new ImageStudioStore(db).save({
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
    expect(studio.list()[0]?.model).toBe('vendor/custom-image-model')
    expect(studio.start(input).state).toBe('failed')
    expect(() => studio.start({ ...input, model: 'another-image-model' })).toThrow(
      '此提交已用于其他生图要求。'
    )
  } finally {
    db.close()
  }
})
