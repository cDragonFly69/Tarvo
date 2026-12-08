import { randomUUID } from 'node:crypto'
import { dirname } from 'node:path'
import {
  getLegacyTavroProfileDataFile,
  getTavroProfileDataFile,
  getTavroProfileStateDatabaseFile
} from '../../../../shared/tavro-profiles/profile-state-storage-paths'
import { profileStateJsonExportPath } from './profile-state-export-path'
import {
  profileStateLegacyBackupPath,
  PROFILE_STATE_LEGACY_BACKUP_COUNT
} from './profile-state-legacy-backup-path'

export type ProfileMigrationStep =
  | {
      kind: 'exists' | 'read' | 'exports' | 'authority' | 'mkdir' | 'remove' | 'marker'
      path: string
    }
  | { kind: 'copy' | 'publish'; source: string; target: string }
export type ProfileMigrationResult = boolean | Buffer | readonly string[] | undefined
export type ProfileMigrationSteps<T> = Generator<ProfileMigrationStep, T, ProfileMigrationResult>

export function* profileMigrationExists(path: string): ProfileMigrationSteps<boolean> {
  return yield* booleanStep({ kind: 'exists', path })
}

export function* profileMigrationExports(path: string): ProfileMigrationSteps<readonly string[]> {
  const result = yield { kind: 'exports', path }
  if (!Array.isArray(result)) {
    throw new TypeError('Expected profile export paths')
  }
  return result
}

function* booleanStep(step: ProfileMigrationStep): ProfileMigrationSteps<boolean> {
  const result = yield step
  if (typeof result !== 'boolean') {
    throw new TypeError(`Expected boolean result for profile migration ${step.kind}`)
  }
  return result
}

function* readBytes(path: string): ProfileMigrationSteps<Buffer> {
  const result = yield { kind: 'read', path }
  if (!Buffer.isBuffer(result)) {
    throw new TypeError('Expected profile migration file bytes')
  }
  return result
}

export function* resolveProfileMigrationSource(
  currentPath: string,
  legacyPath: string
): ProfileMigrationSteps<string> {
  const currentExists = yield* profileMigrationExists(currentPath)
  const legacyExists = yield* profileMigrationExists(legacyPath)
  if (currentExists && legacyExists) {
    yield* assertSameFileContents(legacyPath, currentPath)
  }
  return currentExists || !legacyExists ? currentPath : legacyPath
}

/** Both execution modes use the same authority, conflict and recovery decisions. */
export function* migrateProfileStateNames(
  profileId: string,
  userDataPath: string
): ProfileMigrationSteps<void> {
  const dataFile = getTavroProfileDataFile(profileId, userDataPath)
  const legacyDataFile = getLegacyTavroProfileDataFile(profileId, userDataPath)
  const migrationMarker = `${dataFile}.name-migrated`
  if (yield* profileMigrationExists(migrationMarker)) {
    return
  }
  const hasDatabaseAuthority = yield* booleanStep({
    kind: 'authority',
    path: getTavroProfileStateDatabaseFile(profileId, userDataPath)
  })
  const legacyExports = yield* profileMigrationExports(legacyDataFile)
  const legacyBackups: { path: string; index: number }[] = []
  for (let index = 0; index < PROFILE_STATE_LEGACY_BACKUP_COUNT; index++) {
    const path = profileStateLegacyBackupPath(legacyDataFile, index)
    if (yield* profileMigrationExists(path)) {
      legacyBackups.push({ path, index })
    }
  }
  if (
    !(yield* profileMigrationExists(legacyDataFile)) &&
    legacyExports.length === 0 &&
    legacyBackups.length === 0
  ) {
    return
  }
  if (!hasDatabaseAuthority) {
    yield* publishProfileCopy(legacyDataFile, dataFile)
  }
  for (const { path, index } of legacyBackups) {
    yield* publishProfileCopy(path, profileStateLegacyBackupPath(dataFile, index))
  }
  for (const legacyExport of legacyExports) {
    const match = /\.sqlite-export\.(\d+)\.json$/.exec(legacyExport)
    if (match) {
      yield* publishProfileCopy(
        legacyExport,
        profileStateJsonExportPath(dataFile, Number(match[1]))
      )
    }
  }
  yield { kind: 'marker', path: migrationMarker }
}

export function* publishProfileCopy(source: string, target: string): ProfileMigrationSteps<void> {
  if (!(yield* profileMigrationExists(source))) {
    return
  }
  if (yield* profileMigrationExists(target)) {
    yield* assertSameFileContents(source, target)
    return
  }
  yield { kind: 'mkdir', path: dirname(target) }
  const temporary = `${target}.migration.${process.pid}.${randomUUID()}.tmp`
  try {
    yield { kind: 'copy', source, target: temporary }
    if (!(yield* booleanStep({ kind: 'publish', source: temporary, target }))) {
      yield* assertSameFileContents(source, target)
    }
  } finally {
    yield { kind: 'remove', path: temporary }
  }
}

function* assertSameFileContents(source: string, target: string): ProfileMigrationSteps<void> {
  if (!(yield* readBytes(source)).equals(yield* readBytes(target))) {
    throw new Error(`Both ${target} and its legacy source ${source} exist with different contents.`)
  }
}
