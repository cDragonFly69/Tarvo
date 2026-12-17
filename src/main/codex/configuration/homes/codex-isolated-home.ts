// Persistent Tavro-owned CODEX_HOME for Codex launches that would otherwise write to ~/.codex.
// Shares auth, config and user resources; never links sessions, history or state databases.

import { chmodSync, lstatSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { isDefinitiveAbsence } from '../../../../shared/errors/definitive-filesystem-absence'
import { normalizeRuntimePathForComparison } from '../../../../shared/file-access/cross-platform-path'
import {
  getSystemCodexHomePath,
  getTavroUserDataPath,
  syncSystemCodexResourcesIntoManagedHome
} from './codex-home-paths'
import { syncIsolatedCodexHomeFiles } from './codex-isolated-home-sync'

/** Path only; callers that must stay side-effect free use this. */
export function resolveTavroIsolatedCodexHomePath(): string {
  return join(getTavroUserDataPath(), 'codex-home')
}

export function isTavroIsolatedCodexHomePath(path: string | null | undefined): boolean {
  const trimmed = path?.trim()
  if (!trimmed) {
    return false
  }
  return (
    normalizeRuntimePathForComparison(trimmed) ===
    normalizeRuntimePathForComparison(resolveTavroIsolatedCodexHomePath())
  )
}

/** Materializes the isolated home with owner-only permissions and refuses a symlinked home. */
export function getTavroIsolatedCodexHomePath(): string {
  const homePath = resolveTavroIsolatedCodexHomePath()
  ensureIsolatedCodexHomeDirectory(homePath)
  return homePath
}

function ensureIsolatedCodexHomeDirectory(homePath: string): void {
  try {
    const info = lstatSync(homePath)
    if (info.isSymbolicLink()) {
      throw new Error('[codex-isolated-home] Refusing to use a symbolic link as CODEX_HOME.')
    }
    if (!info.isDirectory()) {
      throw new Error('[codex-isolated-home] Isolated CODEX_HOME path is not a directory.')
    }
  } catch (error) {
    if (!isDefinitiveAbsence(error)) {
      throw error
    }
    mkdirSync(homePath, { recursive: true, mode: 0o700 })
  }
  if (process.platform !== 'win32') {
    chmodSync(homePath, 0o700)
  }
}

/**
 * Prepares the persistent isolated CODEX_HOME for a system-default Codex launch. It shares the
 * user's Codex login, config and resources, while session files stay in the isolated directory.
 */
export function prepareTavroIsolatedCodexHomeForLaunch(options?: {
  sourceCodexHome?: string
}): string {
  const targetHome = getTavroIsolatedCodexHomePath()
  const sourceHome = options?.sourceCodexHome?.trim() || getSystemCodexHomePath()
  if (
    normalizeRuntimePathForComparison(sourceHome) === normalizeRuntimePathForComparison(targetHome)
  ) {
    return targetHome
  }
  syncIsolatedCodexHomeFiles(sourceHome, targetHome)
  try {
    syncSystemCodexResourcesIntoManagedHome(targetHome, sourceHome)
  } catch (error) {
    console.warn('[codex-isolated-home] Could not sync Codex user resources:', error)
  }
  return targetHome
}
