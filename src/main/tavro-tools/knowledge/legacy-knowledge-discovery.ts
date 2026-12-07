import { lstat } from 'node:fs/promises'
import { join } from 'node:path'
import type { KnowledgeImportResult } from '../../../shared/tavro-tools/knowledge-contract'
import type SyncDatabase from '../../sqlite/sync-database'
import { importLegacyKnowledge } from './legacy-knowledge-import'

const LEGACY_ACCOUNT = 'local'
const AUTO_IMPORT_META_KEY = 'legacy_auto_import_source'
const LEGACY_APP_DIRECTORIES = ['RelayNative', 'Dravion'] as const

export async function discoverLegacyKnowledgeCandidates(
  appDataDirectory: string
): Promise<string[]> {
  const candidates: string[] = []
  for (const appName of LEGACY_APP_DIRECTORIES) {
    const appDir = join(appDataDirectory, appName)
    for (const file of [
      join(appDir, 'workspace.sqlite'),
      join(appDir, 'knowledge', LEGACY_ACCOUNT, 'index.sqlite')
    ]) {
      const stats = await lstat(file).catch(() => null)
      if (stats && stats.isFile() && !stats.isSymbolicLink()) {
        candidates.push(file)
      }
    }
  }
  return candidates
}

export type LegacyKnowledgeAutoImportResult = KnowledgeImportResult & { source: string }

export async function autoImportLegacyKnowledgeIfEmpty(
  target: SyncDatabase,
  appDataDirectory: string
): Promise<LegacyKnowledgeAutoImportResult | null> {
  target.exec(
    'CREATE TABLE IF NOT EXISTS knowledge_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)'
  )
  if (target.prepare('SELECT 1 FROM knowledge_cards LIMIT 1').get() !== undefined) {
    return null
  }
  if (
    target.prepare('SELECT 1 FROM knowledge_meta WHERE key = ?').get(AUTO_IMPORT_META_KEY) !==
    undefined
  ) {
    return null
  }
  const candidates = await discoverLegacyKnowledgeCandidates(appDataDirectory)
  for (const candidate of candidates) {
    try {
      const result = await importLegacyKnowledge(candidate, target)
      if (result.imported > 0) {
        target
          .prepare('INSERT OR REPLACE INTO knowledge_meta (key, value) VALUES (?, ?)')
          .run(AUTO_IMPORT_META_KEY, candidate)
        return { source: candidate, ...result }
      }
    } catch {
      // Try next candidate if this legacy index is unreadable or inconsistent.
    }
  }
  return null
}
