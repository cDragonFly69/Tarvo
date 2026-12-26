import { stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'

const MAX_CACHE_ENTRIES = 128

export function resolvedCcSwitchDbPath(dbPath?: string): string {
  return dbPath ?? join(homedir(), '.cc-switch', 'cc-switch.db')
}

async function statStamp(path: string): Promise<string | null> {
  try {
    const info = await stat(path)
    return `${info.mtimeMs}:${info.size}`
  } catch {
    return null
  }
}

async function readCcSwitchDbStamp(dbPath?: string): Promise<string | null> {
  const target = resolvedCcSwitchDbPath(dbPath)
  const [main, wal, shm] = await Promise.all([
    statStamp(target),
    statStamp(`${target}-wal`),
    statStamp(`${target}-shm`)
  ])
  return main === null ? null : `${main}|${wal ?? ''}|${shm ?? ''}`
}

/** In-memory cache invalidated whenever the SQLite DB, WAL, or SHM mtime/size changes. */
export class CcSwitchRouteStampCache {
  private readonly entries = new Map<string, { stamp: string; value: unknown }>()
  private epoch = 0

  clear(): void {
    this.epoch += 1
    this.entries.clear()
  }

  async read<T>(
    cacheKey: string,
    dbPath: string | undefined,
    loader: () => Promise<T>
  ): Promise<T> {
    const epochAtStart = this.epoch
    const stamp = await readCcSwitchDbStamp(dbPath)
    if (stamp !== null && this.epoch === epochAtStart) {
      const hit = this.entries.get(cacheKey)
      if (hit && hit.stamp === stamp) {
        return structuredClone(hit.value) as T
      }
    }
    const result = await loader()
    if (stamp !== null && this.epoch === epochAtStart) {
      if (this.entries.size >= MAX_CACHE_ENTRIES && !this.entries.has(cacheKey)) {
        const oldest = this.entries.keys().next().value
        if (oldest !== undefined) {
          this.entries.delete(oldest)
        }
      }
      this.entries.set(cacheKey, { stamp, value: structuredClone(result) })
    }
    return result
  }
}
