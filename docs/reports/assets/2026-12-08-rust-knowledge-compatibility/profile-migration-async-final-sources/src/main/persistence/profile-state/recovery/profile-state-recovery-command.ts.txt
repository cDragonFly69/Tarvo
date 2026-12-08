import { existsSync, readFileSync, rmSync } from 'node:fs'
import {
  ProfileStateRecoveryCommandError,
  type ProfileStateRecoverySelector,
  type ProfileStateExportsResult,
  type ProfileStateRollbackResult
} from '../../../../shared/tavro-profiles/profile-state-recovery-command'
import {
  getActiveProfileStateLocation,
  resolveProfileStateReadLocation
} from '../offline-access/profile-state-active-location'
import {
  migrateLegacyProfileStateFileNames,
  resolveLegacyProfileStateSource
} from '../legacy-json/profile-state-legacy-path-migration'
import {
  profileStateJsonExportPath,
  profileStateJsonExportPaths
} from '../legacy-json/profile-state-export-path'
import { profileStateDatabaseBackups } from '../backup/profile-state-backup-path'
import { restoreProfileStateJsonExport } from '../legacy-json/profile-state-recovery'
import { restoreProfileStateDatabaseBackup } from './profile-state-database-recovery'
import { quarantineProfileStateDatabase } from './profile-state-database-quarantine'
import { ProfileStateSqliteAuthority } from '../profile-state-sqlite-authority'
import { durableWriteTempPath, writeFileDurableSync } from '../../../filesystem/durable-file-write'
import {
  assertProfileStateMaintenance,
  type ProfileStateMaintenance
} from '../access/profile-state-access'
import {
  openProfileStateDatabaseReadOnly,
  openWritableProfileStateDatabase
} from '../database/profile-state-database'
import {
  writeProfileStateAuthorityJsonExport,
  writeProfileStateRecoveryJsonExport
} from '../legacy-json/profile-state-authority-exports'
import { writeVersionedProfileStateExport } from '../legacy-json/profile-state-versioned-export'
import { readProfileStateDomain } from '../documents/profile-state-domain-reader'
import { repairProfileStateSections } from './profile-state-section-repair'
import { isRecord } from '../documents/profile-state-document-validation'
import { profileHasPendingProjectMove } from '../../../tavro-profiles/project-transfer/profile-project-move-record'
import {
  invalidateHttp1CompatibilityMarker,
  writeHttp1CompatibilityMarker
} from '../../../startup/network-compatibility/http1-compatibility-marker'

/** List old exports in place; only maintenance may publish canonical copies. */
export function getProfileStateExports(
  userDataPath: string,
  profileId?: string
): ProfileStateExportsResult {
  const location = getActiveProfileStateLocation(userDataPath, profileId)
  if (location === undefined) {
    throw new ProfileStateRecoveryCommandError(
      'runtime_error',
      'No active profile is available for recovery.'
    )
  }
  const readable = resolveProfileStateReadLocation(location, userDataPath)
  const exports = new Map<number, string>()
  for (const dataFile of readable.recoveryDataFiles ?? [location.dataFile]) {
    for (const path of profileStateJsonExportPaths(dataFile)) {
      const suffix = path.slice(dataFile.length)
      const revision = Number(suffix.slice('.sqlite-export.'.length, -'.json'.length))
      exports.set(revision, resolveLegacyProfileStateSource(`${location.dataFile}${suffix}`, path))
    }
  }
  return {
    ...location,
    exportPaths: [...exports].sort(([left], [right]) => right - left).map(([, path]) => path),
    backups: profileStateDatabaseBackups(location.databaseFile)
  }
}

export function rollbackProfileState(
  userDataPath: string,
  selector: ProfileStateRecoverySelector,
  maintenance: ProfileStateMaintenance,
  profileId?: string
): ProfileStateRollbackResult {
  let result = getProfileStateExports(userDataPath, profileId)
  assertProfileStateMaintenance(maintenance, {
    ...result,
    databasePath: result.databaseFile
  })
  if (profileHasPendingProjectMove(result.profileId, userDataPath)) {
    throw new ProfileStateRecoveryCommandError(
      'runtime_error',
      'This profile has a pending project move. Resolve the move with both profiles preserved before restoring a single profile.'
    )
  }
  migrateLegacyProfileStateFileNames(result.profileId, userDataPath)
  result = getProfileStateExports(userDataPath, profileId)
  if (selector.kind === 'sqlite') {
    return restoreDatabaseBackup(userDataPath, result, selector.backupId, maintenance)
  }
  if (selector.kind === 'current-sqlite') {
    return adoptCurrentDatabase(userDataPath, result)
  }
  if (selector.kind === 'repair') {
    const repaired = repairProfileStateSections({
      maintenance,
      location: { ...result, userDataPath },
      approved: selector.sections,
      beforeRepair: () => invalidateActiveProfileMarker(userDataPath, result.profileId)
    })
    syncHttp1CompatibilityMarkerFromDatabase(userDataPath, result)
    return {
      ...result,
      storage: 'sqlite',
      restoredPath: result.databaseFile,
      revision: repaired.revision,
      quarantineDirectory: repaired.quarantineDirectory,
      removedDatabaseFiles: [],
      repairedSections: repaired.sections
    }
  }
  const revision =
    selector.kind === 'latest-json'
      ? exportLatestProfileStateJson(result)
      : selector.kind === 'json'
        ? selector.revision
        : null
  if (selector.kind === 'latest-json') {
    result = getProfileStateExports(userDataPath, profileId)
  }
  const exportPath =
    revision === null ? result.dataFile : profileStateJsonExportPath(result.dataFile, revision)
  if (revision !== null && !result.exportPaths.includes(exportPath)) {
    throw new ProfileStateRecoveryCommandError(
      'invalid_argument',
      `Profile-state export revision ${revision} is unavailable. Use profile state exports to inspect retained revisions.`
    )
  }
  const recovered = restoreProfileStateJsonExport({
    maintenance,
    databasePath: result.databaseFile,
    dataFile: result.dataFile,
    exportPath,
    profileId: result.profileId,
    ...(revision === null ? { reason: 'profile-state-adopt-current-json' } : {}),
    beforeRestore: () => invalidateActiveProfileMarker(userDataPath, result.profileId)
  })
  syncHttp1CompatibilityMarkerAfterRollback(userDataPath, result.dataFile, result.profileId)
  return {
    ...result,
    storage: 'json',
    restoredPath: result.dataFile,
    revision,
    quarantineDirectory: recovered.quarantine.directory,
    removedDatabaseFiles: recovered.removedDatabaseFiles
  }
}

function exportLatestProfileStateJson(profile: ProfileStateExportsResult): number {
  const opened = openProfileStateDatabaseReadOnly(profile.databaseFile, profile.profileId)
  try {
    const revision = writeVersionedProfileStateExport(
      profile.dataFile,
      (targetPath) => writeProfileStateAuthorityJsonExport(opened.db, targetPath),
      { retainAllExports: true }
    )
    if (revision === undefined) {
      throw new ProfileStateRecoveryCommandError(
        'runtime_error',
        'The SQLite profile has no persisted state to export.'
      )
    }
    return revision
  } finally {
    opened.db.close()
  }
}

function restoreDatabaseBackup(
  userDataPath: string,
  result: ProfileStateExportsResult,
  backupId: string,
  maintenance: ProfileStateMaintenance
): ProfileStateRollbackResult {
  const backup = result.backups.find((entry) => entry.id === backupId)
  if (!backup) {
    throw new ProfileStateRecoveryCommandError(
      'invalid_argument',
      'Profile-state backup is unavailable. Use profile state exports to inspect retained backups.'
    )
  }
  const recovered = restoreProfileStateDatabaseBackup({
    maintenance,
    databasePath: result.databaseFile,
    dataFile: result.dataFile,
    backupPath: backup.path,
    profileId: result.profileId,
    beforeRestore: () => invalidateActiveProfileMarker(userDataPath, result.profileId)
  })
  syncHttp1CompatibilityMarkerFromDatabase(userDataPath, result)
  return {
    ...result,
    storage: 'sqlite',
    restoredPath: result.databaseFile,
    backupId: backup.id,
    revision: recovered.revision,
    quarantineDirectory: recovered.quarantine.directory,
    removedDatabaseFiles: recovered.removedDatabaseFiles
  }
}

/** Keep SQLite authoritative by replacing diverged legacy JSON with its accepted export. */
function adoptCurrentDatabase(
  userDataPath: string,
  result: ProfileStateExportsResult
): ProfileStateRollbackResult {
  const authority = new ProfileStateSqliteAuthority(result.databaseFile, result.profileId)
  try {
    // Validate first so unreadable authority leaves both copies untouched.
    authority.readInitialState()
    if (authority.revision === 0) {
      throw new ProfileStateRecoveryCommandError(
        'runtime_error',
        'SQLite profile state is empty. Keep the current JSON instead.'
      )
    }
    const quarantine = quarantineProfileStateDatabase(
      result.databaseFile,
      result.profileId,
      undefined,
      'profile-state-adopt-current-sqlite',
      existsSync(result.dataFile) ? [result.dataFile] : []
    )
    invalidateActiveProfileMarker(userDataPath, result.profileId)
    // Unaccepted retained JSON would fail the compatibility export fence.
    const divergedJson = existsSync(result.dataFile) ? readFileSync(result.dataFile) : undefined
    rmSync(result.dataFile, { force: true })
    let revision: number
    try {
      revision = republishCurrentDatabaseJson(result, authority.revision)
    } catch (error) {
      if (divergedJson !== undefined && !existsSync(result.dataFile)) {
        writeFileDurableSync(durableWriteTempPath(result.dataFile), result.dataFile, divergedJson)
      }
      throw error
    }
    syncHttp1CompatibilityMarkerFromDatabase(userDataPath, result)
    return {
      ...result,
      storage: 'sqlite',
      restoredPath: result.databaseFile,
      revision,
      quarantineDirectory: quarantine.directory,
      removedDatabaseFiles: []
    }
  } finally {
    authority.close()
  }
}

function syncHttp1CompatibilityMarkerFromDatabase(
  userDataPath: string,
  result: ProfileStateExportsResult
): void {
  if (getActiveProfileStateLocation(userDataPath)?.profileId !== result.profileId) {
    return
  }
  const settings = readProfileStateDomain(result.databaseFile, result.profileId, 'settings')
  if (settings.kind !== 'unreadable') {
    const enabled =
      settings.kind === 'value' &&
      isRecord(settings.value) &&
      settings.value.electronHttp1CompatibilityMode === true
    writeHttp1CompatibilityMarker(userDataPath, enabled, result.profileId)
  }
}

function syncHttp1CompatibilityMarkerAfterRollback(
  userDataPath: string,
  dataFile: string,
  profileId: string
): void {
  if (getActiveProfileStateLocation(userDataPath)?.profileId !== profileId) {
    return
  }
  let enabled = false
  try {
    const parsed: unknown = JSON.parse(readFileSync(dataFile, 'utf8'))
    if (isRecord(parsed) && isRecord(parsed.settings)) {
      enabled = parsed.settings.electronHttp1CompatibilityMode === true
    }
  } catch {
    // Keep the marker absent so startup reads the restored JSON.
    return
  }
  writeHttp1CompatibilityMarker(userDataPath, enabled, profileId)
}

function invalidateActiveProfileMarker(userDataPath: string, profileId: string): void {
  if (getActiveProfileStateLocation(userDataPath)?.profileId === profileId) {
    invalidateHttp1CompatibilityMarker(userDataPath)
  }
}

function republishCurrentDatabaseJson(
  profile: ProfileStateExportsResult,
  revision: number
): number {
  const opened = openWritableProfileStateDatabase(profile.databaseFile, profile.profileId)
  try {
    return writeProfileStateRecoveryJsonExport(opened.db, profile.dataFile, revision)
  } finally {
    opened.db.close()
  }
}
