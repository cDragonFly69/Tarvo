import { readFile, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { z } from 'zod'
import { lazyZodSchema } from '../../shared/schema/lazy-zod-schema'
import { isCcSwitchModelId } from '../../shared/cc-switch/cc-switch-types'
import { AtomicSnapshotWriter } from '../persistence/atomic-snapshot-writer'
import type { OfficialCatalogPersistence } from './cc-switch-official-catalog-cache'

const MAX_FILE_BYTES = 16 * 1024 * 1024
const schema = lazyZodSchema(() =>
  z.object({
    version: z.literal(1),
    nextCheckAt: z.number().finite().nonnegative(),
    error: z.enum(['unavailable', 'network', 'invalid', 'storage']).nullable(),
    models: z
      .array(
        z.object({
          id: z.string().refine(isCcSwitchModelId),
          label: z
            .string()
            .max(512)
            .refine((label) => !/\p{Cc}/u.test(label)),
          reasoningLevels: z.array(z.string().regex(/^[a-z0-9_-]{1,32}$/i)).max(16),
          reasoningUnavailable: z.literal(true).optional(),
          catalogSource: z.object({
            kind: z.literal('official-public'),
            url: z.string().url().max(2048),
            fetchedAt: z.number().finite().nonnegative()
          })
        })
      )
      .max(2048),
    documents: z
      .array(
        z.object({
          url: z.string().url().max(2048),
          body: z.string().max(2 * 1024 * 1024),
          etag: z
            .string()
            .regex(/^[\x20-\x7e]{1,1024}$/)
            .optional(),
          lastModified: z
            .string()
            .regex(/^[\x20-\x7e]{1,128}$/)
            .optional()
        })
      )
      .max(4)
  })
)

export function createOfficialCatalogFileStore(directory: string): OfficialCatalogPersistence {
  const writers = new Map<string, AtomicSnapshotWriter>()
  const filename = (brand: string) => {
    if (!/^[a-z][a-z0-9-]{0,31}$/.test(brand)) {
      throw new Error('Invalid official catalog cache key.')
    }
    return join(directory, `${brand}.json`)
  }
  return {
    async read(brand) {
      const file = filename(brand)
      try {
        if ((await stat(file)).size > MAX_FILE_BYTES) {
          throw new Error('The official catalog cache exceeds its size limit.')
        }
        return schema.parse(JSON.parse(await readFile(file, 'utf8')))
      } catch (error) {
        if (error instanceof Error && 'code' in error && error.code === 'ENOENT') {
          return null
        }
        throw error
      }
    },
    async write(brand, catalog) {
      const file = filename(brand)
      let writer = writers.get(brand)
      if (!writer) {
        writer = new AtomicSnapshotWriter(() => file, {
          fileMode: 0o600,
          directoryMode: 0o700,
          skipUnchanged: true
        })
        writers.set(brand, writer)
      }
      await writer.write(() => JSON.stringify({ version: 1, ...catalog }))
    }
  }
}
