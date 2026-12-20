import { createHash } from 'node:crypto'
import { lstatSync, readFileSync, readdirSync, rmdirSync, unlinkSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { isDefinitiveAbsence } from '../../../../shared/errors/definitive-filesystem-absence'
import { writeFileAtomically } from '../../../filesystem/atomic-file-publication'

const SYNC_STATE_FILE = 'codex-home-sync-state.json'
const FORBIDDEN_SYMLINK_ENTRIES = new Set([
  'sessions',
  'archived_sessions',
  'history.jsonl',
  'rollout-migrations',
  'logs',
  'log'
])

export type FileSyncDigest = {
  sourceDigest: string
  isolatedDigest: string
}

export type IsolatedHomeSyncState = {
  version: 1
  auth?: FileSyncDigest
  config?: FileSyncDigest
  versionFile?: FileSyncDigest
}

export function digestContents(contents: string): string {
  return createHash('sha256').update(contents).digest('hex')
}

function removeLinkEntrySync(entryPath: string): boolean {
  try {
    unlinkSync(entryPath)
    return true
  } catch {
    if (process.platform !== 'win32') {
      return false
    }
  }
  try {
    rmdirSync(entryPath)
    return true
  } catch {
    return false
  }
}

function isForbiddenStateName(name: string): boolean {
  return (
    FORBIDDEN_SYMLINK_ENTRIES.has(name) ||
    name === 'state.sqlite' ||
    /^state_[^/]+\.sqlite(?:-wal|-shm|-journal)?$/.test(name) ||
    /\.sqlite(?:-wal|-shm|-journal)?$/.test(name) ||
    /^state_[^/]+\.db$/.test(name)
  )
}

/** Remove symlinks that would redirect session, history or state writes into ~/.codex. */
export function removeForbiddenIsolatedSymlinks(homePath: string): void {
  let entries
  try {
    entries = readdirSync(homePath, { withFileTypes: true })
  } catch (error) {
    if (isDefinitiveAbsence(error)) {
      return
    }
    throw error
  }
  for (const entry of entries) {
    if (!isForbiddenStateName(entry.name)) {
      continue
    }
    const entryPath = join(homePath, entry.name)
    try {
      if (lstatSync(entryPath).isSymbolicLink()) {
        removeLinkEntrySync(entryPath)
      }
    } catch (error) {
      if (!isDefinitiveAbsence(error)) {
        console.warn('[codex-isolated-home] Could not remove forbidden symlink:', error)
      }
    }
  }
}

function getSyncStatePath(targetHome: string): string {
  return join(dirname(targetHome), SYNC_STATE_FILE)
}

function isFileSyncDigest(value: unknown): value is FileSyncDigest {
  return (
    typeof value === 'object' &&
    value !== null &&
    'sourceDigest' in value &&
    typeof value.sourceDigest === 'string' &&
    'isolatedDigest' in value &&
    typeof value.isolatedDigest === 'string'
  )
}

export function readSyncState(targetHome: string): IsolatedHomeSyncState {
  try {
    const parsed: unknown = JSON.parse(readFileSync(getSyncStatePath(targetHome), 'utf-8'))
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { version: 1 }
    }
    return {
      version: 1,
      ...('auth' in parsed && isFileSyncDigest(parsed.auth) ? { auth: parsed.auth } : {}),
      ...('config' in parsed && isFileSyncDigest(parsed.config) ? { config: parsed.config } : {}),
      ...('versionFile' in parsed && isFileSyncDigest(parsed.versionFile)
        ? { versionFile: parsed.versionFile }
        : {})
    }
  } catch {
    return { version: 1 }
  }
}

export function writeSyncState(targetHome: string, state: IsolatedHomeSyncState): void {
  try {
    // writeFileAtomically publishes a unique sibling temp file, then renames it over the state file.
    writeFileAtomically(getSyncStatePath(targetHome), `${JSON.stringify(state, null, 2)}\n`, {
      mode: 0o600
    })
  } catch (error) {
    console.warn('[codex-isolated-home] Could not record sync digests:', error)
  }
}

export type RegularSourceFileObservation =
  | { kind: 'present'; contents: string }
  | { kind: 'absent' }
  | { kind: 'indeterminate' }

export function observeRegularSourceFile(filePath: string): RegularSourceFileObservation {
  try {
    const info = lstatSync(filePath)
    if (!info.isFile() || info.isSymbolicLink()) {
      return { kind: 'indeterminate' }
    }
    try {
      return { kind: 'present', contents: readFileSync(filePath, 'utf-8') }
    } catch (error) {
      return isDefinitiveAbsence(error) ? { kind: 'absent' } : { kind: 'indeterminate' }
    }
  } catch (error) {
    return isDefinitiveAbsence(error) ? { kind: 'absent' } : { kind: 'indeterminate' }
  }
}

export function readRegularSourceFile(filePath: string): string | null {
  const observation = observeRegularSourceFile(filePath)
  if (observation.kind === 'present') {
    return observation.contents
  }
  if (observation.kind === 'indeterminate') {
    console.warn('[codex-isolated-home] Could not read shared Codex file:', filePath)
  }
  return null
}

/** Reads a managed file in the isolated home; a symlink there is dropped rather than followed. */
export function readIsolatedManagedFile(filePath: string): string | null {
  let info
  try {
    info = lstatSync(filePath)
  } catch (error) {
    if (isDefinitiveAbsence(error)) {
      return null
    }
    return null
  }
  if (info.isSymbolicLink()) {
    removeLinkEntrySync(filePath)
    return null
  }
  if (!info.isFile()) {
    return null
  }
  try {
    return readFileSync(filePath, 'utf-8')
  } catch {
    return null
  }
}

export function writeIsolatedManagedFile(
  filePath: string,
  contents: string,
  mode: number = 0o600
): boolean {
  try {
    const info = lstatSync(filePath)
    if (info.isSymbolicLink()) {
      removeLinkEntrySync(filePath)
    } else if (!info.isFile()) {
      return false
    }
  } catch (error) {
    if (!isDefinitiveAbsence(error)) {
      return false
    }
  }
  writeFileAtomically(filePath, contents, { mode })
  return true
}

export function removeIsolatedManagedFile(filePath: string): boolean {
  try {
    const info = lstatSync(filePath)
    if (info.isSymbolicLink()) {
      return removeLinkEntrySync(filePath)
    }
    if (!info.isFile()) {
      return false
    }
    unlinkSync(filePath)
    return true
  } catch {
    return false
  }
}
