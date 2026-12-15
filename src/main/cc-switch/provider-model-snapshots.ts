import { readFile, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { z } from 'zod'
import { lazyZodSchema } from '../../shared/schema/lazy-zod-schema'
import {
  isCcSwitchModelId,
  isCcSwitchEffort,
  type ProviderModelSnapshot,
  type CcSwitchProvider
} from '../../shared/cc-switch/cc-switch-types'
import { AtomicSnapshotWriter } from '../persistence/atomic-snapshot-writer'

const MAX_PROVIDERS = 32
const MAX_BYTES = 16 * 1024 * 1024
const snapshotSchema = lazyZodSchema(() =>
  z.object({
    revision: z.string().regex(/^[a-f0-9]{64}$/),
    checkedAt: z.number().int().nonnegative(),
    models: z
      .array(
        z.object({
          id: z.string().refine(isCcSwitchModelId),
          label: z
            .string()
            .max(512)
            .refine((label) => !/[\p{Cc}]/u.test(label)),
          reasoningLevels: z.array(z.string().refine(isCcSwitchEffort)).max(16),
          reasoningUnavailable: z.literal(true).optional()
        })
      )
      .min(1)
      .max(2048)
  })
)

// A revision binds the execution client, CC Switch row and full configuration.
export function createProviderModelSnapshots(directory: string) {
  const file = join(directory, 'v1.json')
  const entries = new Map<string, ProviderModelSnapshot>()
  let loaded: Promise<void> | undefined
  let writer: AtomicSnapshotWriter | undefined

  async function read() {
    try {
      if ((await stat(file)).size > MAX_BYTES) {
        throw new Error('Catalog snapshot too large')
      }
      const rows: unknown = JSON.parse(await readFile(file, 'utf8'))
      if (!Array.isArray(rows) || rows.length > MAX_PROVIDERS) {
        throw new Error('Invalid catalog snapshot')
      }
      for (const row of rows) {
        const parsed = snapshotSchema.safeParse(row)
        if (parsed.success && parsed.data.checkedAt <= Date.now()) {
          const { revision, ...snapshot } = parsed.data
          entries.set(revision, snapshot)
        }
      }
    } catch (error) {
      if (!(error instanceof Error && 'code' in error && error.code === 'ENOENT')) {
        console.warn('[provider-models] Could not restore model snapshots')
      }
    }
  }

  function serialize() {
    let bytes = 2
    const rows: string[] = []
    for (const [revision, snapshot] of [...entries].toReversed()) {
      const json = JSON.stringify({ revision, ...snapshot })
      bytes += Buffer.byteLength(json) + 1
      if (bytes > MAX_BYTES) {
        break
      }
      rows.push(json)
    }
    return `[${rows.toReversed().join(',')}]`
  }

  function load() {
    return (loaded ??= read())
  }
  return {
    async withSnapshots(providers: Promise<CcSwitchProvider[]>) {
      const [rows] = await Promise.all([providers, load()])
      return rows.map((provider) => {
        const catalogSnapshot = provider.catalogRevision && entries.get(provider.catalogRevision)
        return catalogSnapshot ? { ...provider, catalogSnapshot } : provider
      })
    },
    async get(revision: string) {
      await load()
      return entries.get(revision)
    },
    async save(revision: string, snapshot: ProviderModelSnapshot) {
      const parsed = snapshotSchema.parse({ revision, ...snapshot })
      entries.delete(revision)
      if (entries.size >= MAX_PROVIDERS) {
        entries.delete(entries.keys().next().value!)
      }
      entries.set(revision, { models: parsed.models, checkedAt: parsed.checkedAt })
      writer ??= new AtomicSnapshotWriter(() => file, {
        fileMode: 0o600,
        directoryMode: 0o700,
        skipUnchanged: true
      })
      try {
        await writer.write(serialize)
      } catch {
        console.warn('[provider-models] Could not persist model snapshots')
      }
    }
  }
}
