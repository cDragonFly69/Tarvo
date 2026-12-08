import { build } from 'esbuild'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import SyncDatabase from '../sqlite/sync-database'
import { spawnWorkerThread } from '../worker-threads/worker-thread-spawn'
import { ToolDatabase } from './tavro-tool-db'

export async function createToolDatabaseFixture(schema: string, filename = 'image-studio.sqlite') {
  const directory = await mkdtemp(join(tmpdir(), 'tavro-tools-worker-'))
  const entry = join(directory, 'worker.cjs')
  let db: ToolDatabase | undefined
  let inspection: SyncDatabase | undefined
  try {
    await build({
      entryPoints: [resolve('src/main/tavro-tools/tavro-tool-database-worker-entry.ts')],
      outfile: entry,
      bundle: true,
      platform: 'node',
      format: 'cjs',
      logLevel: 'silent'
    })
    db = new ToolDatabase(directory, filename, schema, () =>
      spawnWorkerThread(entry, { name: 'tavro-tool-database' })
    )
    await db.all('SELECT 1')
    inspection = new SyncDatabase(join(directory, 'tavro-tools', filename))
    const opened = { db, inspection }
    return {
      ...opened,
      directory,
      async close() {
        try {
          await opened.db.close()
        } finally {
          opened.inspection.close()
          await rm(directory, { recursive: true, force: true })
        }
      }
    }
  } catch (error) {
    await db?.close()
    inspection?.close()
    await rm(directory, { recursive: true, force: true })
    throw error
  }
}
