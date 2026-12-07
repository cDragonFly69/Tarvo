import { chmod } from 'node:fs/promises'
import { join } from 'node:path'
import SyncDatabase from '../sqlite/sync-database'
import { assertRegularToolFile, privateToolDirectory } from './dravion-tool-files'

export async function openToolDatabase(
  inProfile: string,
  filename: string
): Promise<{ db: SyncDatabase; path: string; root: string }> {
  const root = await privateToolDirectory(join(inProfile, 'dravion-tools'))
  const path = join(root, filename)
  await Promise.all(
    ['', '-wal', '-shm', '-journal'].map((suffix) => assertRegularToolFile(path + suffix, true))
  )
  const db = new SyncDatabase(path)
  try {
    await chmod(path, 0o600)
    db.exec(
      'PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA synchronous = FULL; PRAGMA trusted_schema = OFF'
    )
    return { db, path, root }
  } catch (error) {
    db.close()
    throw error
  }
}
