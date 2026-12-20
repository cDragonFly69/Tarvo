import { chmodSync, lstatSync, mkdirSync } from 'node:fs'
import { isDefinitiveAbsence } from '../../../../shared/errors/definitive-filesystem-absence'
import { normalizeRuntimePathForComparison } from '../../../../shared/file-access/cross-platform-path'
import { syncSystemCodexResourcesIntoManagedHome } from './codex-managed-home-resources'
import { join } from 'node:path'
import { writeFileAtomicallyIfUnchanged } from '../../../filesystem/atomic-file-publication'
import {
  codexAuthMatchesSystemDefaultIdentity,
  compareCodexAuthFreshness
} from '../../../codex-accounts/credentials/codex-auth-identity'
import {
  digestContents,
  observeRegularSourceFile,
  readIsolatedManagedFile,
  readRegularSourceFile,
  readSyncState,
  removeForbiddenIsolatedSymlinks,
  removeIsolatedManagedFile,
  writeIsolatedManagedFile,
  writeSyncState,
  type IsolatedHomeSyncState
} from './codex-isolated-home-files'

function isAuthJsonObject(contents: string): boolean {
  try {
    const parsed: unknown = JSON.parse(contents)
    return parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)
  } catch {
    return false
  }
}

function isSafeCodexAuthRefresh(candidate: string, baseline: string): boolean {
  if (candidate === baseline) {
    return false
  }
  try {
    JSON.parse(candidate)
    JSON.parse(baseline)
  } catch {
    return false
  }
  if (!codexAuthMatchesSystemDefaultIdentity(candidate, baseline)) {
    return false
  }
  return compareCodexAuthFreshness(candidate, baseline) === 1
}

function promoteIsolatedAuthRefresh(
  sourcePath: string,
  sourceContents: string,
  refreshedContents: string
): boolean {
  try {
    return writeFileAtomicallyIfUnchanged(sourcePath, sourceContents, refreshedContents, {
      mode: 0o600,
      credential: true
    })
  } catch (error) {
    console.warn('[codex-isolated-home] Could not publish refreshed Codex auth:', error)
    return false
  }
}

function syncIsolatedAuth(
  sourceHome: string,
  targetHome: string,
  state: IsolatedHomeSyncState
): void {
  const sourcePath = join(sourceHome, 'auth.json')
  const targetPath = join(targetHome, 'auth.json')
  const sourceObservation = observeRegularSourceFile(sourcePath)
  if (sourceObservation.kind === 'absent') {
    // Official Codex logout deletes ~/.codex/auth.json; drop the isolated credential too.
    removeIsolatedManagedFile(targetPath)
    delete state.auth
    return
  }
  if (sourceObservation.kind === 'indeterminate') {
    return
  }
  const sourceContents = sourceObservation.contents
  const targetContents = readIsolatedManagedFile(targetPath)
  if (targetContents === null) {
    if (writeIsolatedManagedFile(targetPath, sourceContents)) {
      const sourceDigest = digestContents(sourceContents)
      state.auth = { sourceDigest, isolatedDigest: sourceDigest }
    }
    return
  }
  if (targetContents === sourceContents) {
    const sourceDigest = digestContents(sourceContents)
    state.auth = { sourceDigest, isolatedDigest: sourceDigest }
    return
  }
  if (!isAuthJsonObject(targetContents)) {
    // A truncated or otherwise invalid isolated auth file is healed from the source copy.
    if (writeIsolatedManagedFile(targetPath, sourceContents)) {
      const sourceDigest = digestContents(sourceContents)
      state.auth = { sourceDigest, isolatedDigest: sourceDigest }
    }
    return
  }
  const sourceDigest = digestContents(sourceContents)
  const isolatedDigest = digestContents(targetContents)
  const previous = state.auth
  if (!previous) {
    if (
      isSafeCodexAuthRefresh(targetContents, sourceContents) &&
      promoteIsolatedAuthRefresh(sourcePath, sourceContents, targetContents)
    ) {
      state.auth = { sourceDigest: isolatedDigest, isolatedDigest }
      return
    }
    if (writeIsolatedManagedFile(targetPath, sourceContents)) {
      state.auth = { sourceDigest, isolatedDigest: sourceDigest }
    }
    return
  }
  const sourceChanged = sourceDigest !== previous.sourceDigest
  const isolatedChanged = isolatedDigest !== previous.isolatedDigest
  if (sourceChanged) {
    if (
      isolatedChanged &&
      isSafeCodexAuthRefresh(targetContents, sourceContents) &&
      promoteIsolatedAuthRefresh(sourcePath, sourceContents, targetContents)
    ) {
      state.auth = { sourceDigest: isolatedDigest, isolatedDigest }
      return
    }
    if (writeIsolatedManagedFile(targetPath, sourceContents)) {
      state.auth = { sourceDigest, isolatedDigest: sourceDigest }
    }
    return
  }
  if (isolatedChanged) {
    if (
      isSafeCodexAuthRefresh(targetContents, sourceContents) &&
      promoteIsolatedAuthRefresh(sourcePath, sourceContents, targetContents)
    ) {
      state.auth = { sourceDigest: isolatedDigest, isolatedDigest }
      return
    }
    // Keep the isolated refresh; source stays untouched and its baseline still describes it.
    state.auth = { sourceDigest: previous.sourceDigest, isolatedDigest }
  }
}

function syncIsolatedConfig(
  sourceHome: string,
  targetHome: string,
  state: IsolatedHomeSyncState
): void {
  const sourcePath = join(sourceHome, 'config.toml')
  const targetPath = join(targetHome, 'config.toml')
  const sourceContents = readRegularSourceFile(sourcePath)
  if (sourceContents === null) {
    return
  }
  const targetContents = readIsolatedManagedFile(targetPath)
  if (targetContents === null) {
    if (writeIsolatedManagedFile(targetPath, sourceContents)) {
      const sourceDigest = digestContents(sourceContents)
      state.config = { sourceDigest, isolatedDigest: sourceDigest }
    }
    return
  }
  const sourceDigest = digestContents(sourceContents)
  const isolatedDigest = digestContents(targetContents)
  if (sourceDigest === isolatedDigest) {
    state.config = { sourceDigest, isolatedDigest: sourceDigest }
    return
  }
  const previous = state.config
  const sourceChanged = previous === undefined || sourceDigest !== previous.sourceDigest
  if (sourceChanged) {
    if (writeIsolatedManagedFile(targetPath, sourceContents)) {
      state.config = { sourceDigest, isolatedDigest: sourceDigest }
    }
    return
  }
  // Hook/config passes rewrote the isolated copy; keep them until the user's source config changes.
  state.config = { sourceDigest: previous.sourceDigest, isolatedDigest }
}

function syncIsolatedVersionFile(
  sourceHome: string,
  targetHome: string,
  state: IsolatedHomeSyncState
): void {
  const sourcePath = join(sourceHome, 'version.json')
  const targetPath = join(targetHome, 'version.json')
  const sourceContents = readRegularSourceFile(sourcePath)
  if (sourceContents === null) {
    return
  }
  const targetContents = readIsolatedManagedFile(targetPath)
  const sourceDigest = digestContents(sourceContents)
  if (targetContents === sourceContents) {
    state.versionFile = { sourceDigest, isolatedDigest: sourceDigest }
    return
  }
  if (writeIsolatedManagedFile(targetPath, sourceContents)) {
    state.versionFile = { sourceDigest, isolatedDigest: sourceDigest }
  }
}

/** Shares auth, config and version metadata; never copies sessions, history or state databases. */
function syncIsolatedCodexHomeFiles(sourceHome: string, targetHome: string): void {
  removeForbiddenIsolatedSymlinks(targetHome)
  const state = readSyncState(targetHome)
  try {
    syncIsolatedAuth(sourceHome, targetHome, state)
    syncIsolatedConfig(sourceHome, targetHome, state)
    syncIsolatedVersionFile(sourceHome, targetHome, state)
  } finally {
    removeForbiddenIsolatedSymlinks(targetHome)
    writeSyncState(targetHome, state)
  }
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

export function prepareIsolatedHome(targetHome: string, sourceHome?: string): void {
  ensureIsolatedCodexHomeDirectory(targetHome)
  if (
    !sourceHome ||
    normalizeRuntimePathForComparison(sourceHome) === normalizeRuntimePathForComparison(targetHome)
  ) {
    return
  }
  syncIsolatedCodexHomeFiles(sourceHome, targetHome)
  try {
    syncSystemCodexResourcesIntoManagedHome(targetHome, sourceHome)
  } catch (error) {
    console.warn('[codex-isolated-home] Could not sync Codex user resources:', error)
  }
}
