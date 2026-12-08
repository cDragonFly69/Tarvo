import { randomUUID } from 'node:crypto'
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs'
import { dirname } from 'node:path'
import {
  getLegacyTavroProfileDataFile,
  getLegacyTavroRootProfileDataFile,
  getTavroProfileDataFile,
  getTavroProfileStateDatabaseFile,
  getTavroRootProfileDataFile
} from '../../../../shared/tavro-profiles/profile-state-storage-paths'
import {
  profileStateJsonExportPath,
  profileStateJsonExportPaths
} from './profile-state-export-path'
import {
  publishFileWithoutOverwrite,
  writeFileAtomically
} from '../../../filesystem/atomic-file-publication'
import { hasProfileStateAuthorityMarker } from '../database/profile-state-authority-marker'
import {
  profileStateLegacyBackupPath,
  PROFILE_STATE_LEGACY_BACKUP_COUNT
} from './profile-state-legacy-backup-path'

export function resolveLegacyProfileStateSource(currentPath: string, legacyPath: string): string {
  if (existsSync(currentPath) && existsSync(legacyPath)) {
    if (!readFileSync(currentPath).equals(readFileSync(legacyPath))) {
      throw new Error(`Both ${currentPath} and legacy ${legacyPath} exist with different contents.`)
    }
  }
  return existsSync(currentPath) || !existsSync(legacyPath) ? currentPath : legacyPath
}

export function resolveLegacyRootProfileStateDataFile(userDataPath: string): string {
  return resolveLegacyProfileStateSource(
    getTavroRootProfileDataFile(userDataPath),
    getLegacyTavroRootProfileDataFile(userDataPath)
  )
}

/** Copies old JSON and recovery artifacts to Tavro names without removing or replacing either source. */
export function migrateLegacyProfileStateFileNames(profileId: string, userDataPath: string): void {
  const dataFile = getTavroProfileDataFile(profileId, userDataPath)
  const legacyDataFile = getLegacyTavroProfileDataFile(profileId, userDataPath)
  const migrationMarker = `${dataFile}.name-migrated`
  if (existsSync(migrationMarker)) {
    return
  }
  const hasDatabaseAuthority = hasProfileStateAuthorityMarker(
    getTavroProfileStateDatabaseFile(profileId, userDataPath)
  )
  const legacyExports = profileStateJsonExportPaths(legacyDataFile)
  const legacyBackups = Array.from({ length: PROFILE_STATE_LEGACY_BACKUP_COUNT }, (_, index) =>
    profileStateLegacyBackupPath(legacyDataFile, index)
  ).filter(existsSync)
  const hasLegacyArtifacts =
    existsSync(legacyDataFile) || legacyExports.length > 0 || legacyBackups.length > 0
  if (!hasLegacyArtifacts) {
    return
  }

  if (!hasDatabaseAuthority) {
    publishProfileMigrationCopy(legacyDataFile, dataFile)
  }
  for (const legacyBackup of legacyBackups) {
    const index = Number(legacyBackup.slice(legacyDataFile.length + '.bak.'.length))
    publishProfileMigrationCopy(legacyBackup, profileStateLegacyBackupPath(dataFile, index))
  }
  for (const legacyExport of legacyExports) {
    const match = /\.sqlite-export\.(\d+)\.json$/.exec(legacyExport)
    if (match) {
      publishProfileMigrationCopy(
        legacyExport,
        profileStateJsonExportPath(dataFile, Number(match[1]))
      )
    }
  }
  // Recovery can replace the canonical JSON with a newer revision; the old file stays archived.
  writeFileAtomically(migrationMarker, '1\n', { mode: 0o600 })
}

export function publishProfileMigrationCopy(source: string, target: string): void {
  if (!existsSync(source)) {
    return
  }
  if (existsSync(target)) {
    assertSameFileContents(source, target)
    return
  }
  mkdirSync(dirname(target), { recursive: true, mode: 0o700 })
  const temporary = `${target}.migration.${process.pid}.${randomUUID()}.tmp`
  try {
    copyFileSync(source, temporary)
    // Never replace a concurrently created target; use the filesystem's supported atomic strategy.
    if (!publishFileWithoutOverwrite(temporary, target)) {
      assertSameFileContents(source, target)
    }
  } finally {
    rmSync(temporary, { force: true })
  }
}

function assertSameFileContents(source: string, target: string): void {
  if (!readFileSync(source).equals(readFileSync(target))) {
    throw new Error(`Both ${target} and its legacy source ${source} exist with different contents.`)
  }
}
