import { lstat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { KnowledgeImportResult } from '../../../shared/tavro-tools/knowledge-contract'
import type { RustKnowledgeRuntime } from './rust-knowledge-runtime'

const LEGACY_ACCOUNT = 'local'
const AUTO_IMPORT_MARKER = '.legacy-knowledge-auto-imported'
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
  runtime: Pick<RustKnowledgeRuntime, 'search' | 'importLegacy'>,
  toolRootDirectory: string,
  appDataDirectory: string
): Promise<LegacyKnowledgeAutoImportResult | null> {
  const existing = await runtime.search({ query: '' })
  if (existing.total > 0) {
    return null
  }
  const markerPath = join(toolRootDirectory, AUTO_IMPORT_MARKER)
  const markerStats = await lstat(markerPath).catch(() => null)
  if (markerStats) {
    return null
  }
  const candidates = await discoverLegacyKnowledgeCandidates(appDataDirectory)
  for (const candidate of candidates) {
    try {
      const result = await runtime.importLegacy(candidate)
      if (result.imported > 0) {
        await writeFile(markerPath, `${candidate}\n`, { encoding: 'utf8', mode: 0o600 }).catch(
          () => {}
        )
        return { source: candidate, ...result }
      }
    } catch {
      // Try next candidate if this legacy index is unreadable or inconsistent.
    }
  }
  return null
}
