import { createCipheriv, createDecipheriv, randomBytes, randomUUID } from 'node:crypto'
import { afterEach, expect, test, vi } from 'vitest'
import { imageStudioStartInput } from '../../../shared/tavro-tools/image-studio-contract'
import {
  setSecretStore,
  _resetSecretStoreForTests
} from '../../../shared/secure-storage/secret-store'
import { createToolDatabaseFixture } from '../tavro-tool-database.test-fixture'
import { ImageApiStore, IMAGE_API_SCHEMA } from './image-api-store'
import { ImageStudio } from './image-studio'
import { ImageStudioStore, IMAGE_STUDIO_SCHEMA } from './image-studio-store'
import { runApiStudioImage } from './image-api-transport'

afterEach(_resetSecretStoreForTests)
function encryptedStore() {
  const key = randomBytes(32)
  setSecretStore({
    isEncryptionAvailable: () => true,
    describeProtectionGap: () => null,
    describeSealing: () => ({ kind: 'os-keychain' }),
    encryptString: (text) => {
      const nonce = randomBytes(12)
      const cipher = createCipheriv('aes-256-gcm', key, nonce)
      const content = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()])
      return Buffer.concat([nonce, cipher.getAuthTag(), content])
    },
    decryptString: (sealed) => {
      const cipher = createDecipheriv('aes-256-gcm', key, sealed.subarray(0, 12))
      cipher.setAuthTag(sealed.subarray(12, 28))
      return Buffer.concat([cipher.update(sealed.subarray(28)), cipher.final()]).toString('utf8')
    }
  })
}
const fields = {
  name: 'Images',
  baseUrl: 'https://images.example.test/v1',
  model: 'image-test',
  format: 'gpt-image' as const,
  credential: { kind: 'manual' as const }
}

test('API profile round-trip seals secrets, preserves blank edits, rejects stale changes and changed destinations', async () => {
  encryptedStore()
  const fixture = await createToolDatabaseFixture(`${IMAGE_STUDIO_SCHEMA};${IMAGE_API_SCHEMA}`)
  const { db, inspection } = fixture
  try {
    const store = new ImageApiStore(db, () => {
      throw new Error('not used')
    })
    const first = await store.save({ ...fields, key: 'private-fixture-credential' })
    expect(JSON.stringify(await store.list())).not.toContain('private-fixture')
    const row = inspection.prepare('SELECT * FROM image_api_profiles').get()!
    expect(Buffer.from(row.sealed_key as Uint8Array).includes(Buffer.from('private-fixture'))).toBe(
      false
    )
    const second = await store.save({ ...first, name: 'Renamed' })
    expect((await store.resolve(second)).key).toBe('private-fixture-credential')
    await expect(store.resolve(first)).rejects.toThrow('已变更')
    await expect(store.save({ ...first, name: 'Stale' })).rejects.toThrow('已变更')
    await expect(
      store.save({ ...second, baseUrl: 'https://another.example.test/v1' })
    ).rejects.toThrow('重新输入密钥')
    await expect(store.save({ ...second, model: 'private-fixture-credential' })).rejects.toThrow(
      '密钥字段'
    )
    const concurrent = await Promise.allSettled([
      store.save({ ...second, name: 'One editor' }),
      store.save({ ...second, name: 'Another editor' })
    ])
    expect(concurrent.map((result) => result.status).sort()).toEqual(['fulfilled', 'rejected'])
    const [latest] = await store.list()
    expect(['One editor', 'Another editor']).toContain(latest.name)
    await store.remove(latest)
    expect(await store.list()).toEqual([])
    await expect(store.resolve(second)).rejects.toThrow('已删除')
  } finally {
    await fixture.close()
  }
})

test('API batches freeze their source, persist bytes, and deduplicate a repeated submission', async () => {
  encryptedStore()
  const fixture = await createToolDatabaseFixture(`${IMAGE_STUDIO_SCHEMA};${IMAGE_API_SCHEMA}`)
  const { db } = fixture
  try {
    const apis = new ImageApiStore(db, () => {
      throw new Error('not used')
    })
    const profile = await apis.save({ ...fields, key: 'private-fixture-credential' })
    const receipts = new ImageStudioStore(db)
    const requests: string[] = []
    const studio = new ImageStudio(receipts, '', {
      listAccounts: async () => {
        throw new Error('API must not consult Codex')
      },
      probe: async () => {
        throw new Error('not used')
      },
      run: async () => {
        throw new Error('not used')
      },
      resolveApi: async (ref) => {
        const config = await apis.resolve(ref)
        return {
          name: `${config.name} · ${config.model}`,
          run: (prompt, signal) =>
            runApiStudioImage(
              async (url, init) => {
                requests.push(url)
                expect(JSON.parse(String(init?.body))).toEqual({
                  model: 'image-test',
                  prompt: 'landscape',
                  n: 1
                })
                if (requests.length === 1) {
                  await apis.save({
                    ...profile,
                    baseUrl: 'https://edited.example.test/v1',
                    key: 'different-fixture-key'
                  })
                }
                return Response.json({
                  data: [
                    {
                      b64_json:
                        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aM/0AAAAASUVORK5CYII='
                    }
                  ]
                })
              },
              config,
              prompt,
              signal
            )
        }
      }
    })
    const input = {
      id: randomUUID(),
      prompt: 'landscape',
      count: 2,
      accountIds: [],
      apiProfile: { id: profile.id, revision: profile.revision },
      rotateOnQuota: false
    }
    await studio.start(input)
    await vi.waitFor(async () => expect((await receipts.get(input.id))?.state).toBe('completed'))
    expect(requests).toEqual([
      'https://images.example.test/v1/images/generations',
      'https://images.example.test/v1/images/generations'
    ])
    expect((await studio.start(input)).images).toHaveLength(2)
    expect(requests).toHaveLength(2)
    await expect(studio.start({ ...input, count: 3 })).rejects.toThrow('其他生图要求')
    expect(() => imageStudioStartInput.parse({ ...input, accountIds: ['account'] })).toThrow()
    const image = (await receipts.get(input.id))!.images[0]
    expect((await receipts.file(input.id, image.id, image.sha256)).bytes.byteLength).toBe(
      image.bytes
    )
  } finally {
    await fixture.close()
  }
})

test('CC Switch references never copy keys and refuse a changed endpoint identity', async () => {
  const fixture = await createToolDatabaseFixture(`${IMAGE_STUDIO_SCHEMA};${IMAGE_API_SCHEMA}`)
  const { db, inspection } = fixture
  let identity = 'before'
  const credential = {
    kind: 'cc-switch' as const,
    app: 'codex' as const,
    providerId: `ccs-${'a'.repeat(64)}`,
    model: 'chat-model'
  }
  try {
    const store = new ImageApiStore(db, () => ({
      authentication: 'api',
      app: 'codex',
      providerId: credential.providerId,
      name: 'CCS',
      baseURL: fields.baseUrl,
      model: 'chat-model',
      protocol: 'responses',
      key: 'ccs-fixture-key',
      bearer: true,
      identity: 'key-identity',
      endpointIdentity: identity,
      reasoningLevels: []
    }))
    const profile = await store.save({ ...fields, baseUrl: '', credential })
    expect(
      inspection.prepare('SELECT sealed_key FROM image_api_profiles').get()?.sealed_key
    ).toBeNull()
    expect((await store.resolve(profile)).key).toBe('ccs-fixture-key')
    identity = 'after'
    await expect(store.resolve(profile)).rejects.toThrow('接口已变更')
  } finally {
    await fixture.close()
  }
})
