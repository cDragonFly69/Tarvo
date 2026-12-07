import { createCipheriv, createDecipheriv, randomBytes, randomUUID } from 'node:crypto'
import { afterEach, expect, test, vi } from 'vitest'
import { imageStudioStartInput } from '../../../shared/dravion-tools/image-studio-contract'
import {
  setSecretStore,
  _resetSecretStoreForTests
} from '../../../shared/secure-storage/secret-store'
import SyncDatabase from '../../sqlite/sync-database'
import { ImageApiStore } from './image-api-store'
import { ImageStudio } from './image-studio'
import { ImageStudioStore } from './image-studio-store'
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

test('API profile round-trip seals secrets, preserves blank edits, rejects stale changes and changed destinations', () => {
  encryptedStore()
  const db = new SyncDatabase(':memory:')
  try {
    const store = new ImageApiStore(db, () => {
      throw new Error('not used')
    })
    const first = store.save({ ...fields, key: 'private-fixture-credential' })
    expect(JSON.stringify(store.list())).not.toContain('private-fixture')
    const row = db.prepare('SELECT * FROM image_api_profiles').get()!
    expect(Buffer.from(row.sealed_key as Uint8Array).includes(Buffer.from('private-fixture'))).toBe(
      false
    )
    const second = store.save({ ...first, name: 'Renamed' })
    expect(store.resolve(second).key).toBe('private-fixture-credential')
    expect(() => store.resolve(first)).toThrow('已变更')
    expect(() => store.save({ ...first, name: 'Stale' })).toThrow('已变更')
    expect(() => store.save({ ...second, baseUrl: 'https://another.example.test/v1' })).toThrow(
      '重新输入密钥'
    )
    expect(() => store.save({ ...second, model: 'private-fixture-credential' })).toThrow('密钥字段')
    store.remove(second)
    expect(store.list()).toEqual([])
    expect(() => store.resolve(second)).toThrow('已删除')
  } finally {
    db.close()
  }
})

test('API batches freeze their source, persist bytes, and deduplicate a repeated submission', async () => {
  encryptedStore()
  const db = new SyncDatabase(':memory:')
  try {
    const apis = new ImageApiStore(db, () => {
      throw new Error('not used')
    })
    const profile = apis.save({ ...fields, key: 'private-fixture-credential' })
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
      resolveApi: (ref) => {
        const config = apis.resolve(ref)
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
                  apis.save({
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
    studio.start(input)
    await vi.waitFor(() => expect(receipts.get(input.id)?.state).toBe('completed'))
    expect(requests).toEqual([
      'https://images.example.test/v1/images/generations',
      'https://images.example.test/v1/images/generations'
    ])
    expect(studio.start(input).images).toHaveLength(2)
    expect(requests).toHaveLength(2)
    expect(() => studio.start({ ...input, count: 3 })).toThrow('其他生图要求')
    expect(() => imageStudioStartInput.parse({ ...input, accountIds: ['account'] })).toThrow()
    const image = receipts.get(input.id)!.images[0]
    expect(receipts.file(input.id, image.id, image.sha256).bytes.byteLength).toBe(image.bytes)
  } finally {
    db.close()
  }
})

test('CC Switch references never copy keys and refuse a changed endpoint identity', () => {
  const db = new SyncDatabase(':memory:')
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
    const profile = store.save({ ...fields, baseUrl: '', credential })
    expect(db.prepare('SELECT sealed_key FROM image_api_profiles').get()?.sealed_key).toBeNull()
    expect(store.resolve(profile).key).toBe('ccs-fixture-key')
    identity = 'after'
    expect(() => store.resolve(profile)).toThrow('接口已变更')
  } finally {
    db.close()
  }
})
