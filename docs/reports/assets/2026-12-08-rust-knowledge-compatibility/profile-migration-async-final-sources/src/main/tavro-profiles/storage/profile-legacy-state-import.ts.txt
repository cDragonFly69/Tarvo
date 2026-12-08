import { mkdir } from 'node:fs/promises'
import {
  getLegacyTavroRootProfileDataFile,
  getTavroRootProfileDataFile
} from '../../../shared/tavro-profiles/profile-state-storage-paths'
import {
  getTavroProfileBrowserSessionMetaFile,
  getTavroProfileDataFile,
  getTavroProfileDirectory,
  getTavroProfileStateDatabaseFile,
  LEGACY_BACKUP_COUNT,
  legacyBackupPath,
  legacyBrowserSessionMetaPath,
  profileBackupPath
} from '../profile-storage-paths'
import {
  profileStateJsonExportPath,
  profileStateJsonExportPathsAsync
} from '../../persistence/profile-state/legacy-json/profile-state-export-path'
import {
  runProfileMigration,
  migrateLegacyProfileStateFileNamesAsync
} from '../../persistence/profile-state/legacy-json/profile-state-legacy-path-migration'
import { DEFAULT_LOCAL_TAVRO_PROFILE_ID } from '../../../shared/tavro-profiles/tavro-profiles'
import { hasProfileStateAuthorityMarkerAsync } from '../../persistence/profile-state/database/profile-state-authority-marker'
import { profileStateDatabaseBackupsAsync } from '../../persistence/profile-state/backup/profile-state-backup-path'
import { profileStateDatabaseFiles } from '../../persistence/profile-state/database/profile-state-storage-classification'
import {
  profileMigrationExists,
  profileMigrationExports,
  publishProfileCopy,
  resolveProfileMigrationSource,
  type ProfileMigrationSteps
} from '../../persistence/profile-state/legacy-json/profile-state-migration-steps'

export async function prepareLegacyProfileState(
  userDataPath: string,
  profileId: string
): Promise<void> {
  await mkdir(getTavroProfileDirectory(profileId, userDataPath), { recursive: true })
  await migrateLegacyProfileStateFileNamesAsync(profileId, userDataPath)
  if (profileId !== DEFAULT_LOCAL_TAVRO_PROFILE_ID) {
    return
  }
  const dataFile = getTavroProfileDataFile(profileId, userDataPath)
  const databaseFile = getTavroProfileStateDatabaseFile(profileId, userDataPath)
  const authorityFiles = [
    ...profileStateDatabaseFiles(databaseFile),
    ...Array.from({ length: LEGACY_BACKUP_COUNT }, (_, index) => profileBackupPath(dataFile, index))
  ]
  if (
    (await hasProfileStateAuthorityMarkerAsync(databaseFile)) ||
    (await profileStateJsonExportPathsAsync(dataFile)).length > 0 ||
    (await profileStateDatabaseBackupsAsync(databaseFile)).length > 0 ||
    (
      await Promise.all(
        authorityFiles.map((path) => runProfileMigration(profileMigrationExists(path)))
      )
    ).some(Boolean)
  ) {
    return
  }
  await runProfileMigration(copyLegacyState(userDataPath, profileId))
}

function* copyLegacyState(userDataPath: string, profileId: string): ProfileMigrationSteps<void> {
  const profileDataFile = getTavroProfileDataFile(profileId, userDataPath)
  const legacyRootDataFile = (yield* profileMigrationExists(profileDataFile))
    ? null
    : yield* resolveProfileMigrationSource(
        getTavroRootProfileDataFile(userDataPath),
        getLegacyTavroRootProfileDataFile(userDataPath)
      )
  for (const rootDataFile of [
    getTavroRootProfileDataFile(userDataPath),
    getLegacyTavroRootProfileDataFile(userDataPath)
  ]) {
    for (const rootExport of yield* profileMigrationExports(rootDataFile)) {
      const match = /\.sqlite-export\.(\d+)\.json$/.exec(rootExport)
      if (match) {
        yield* publishProfileCopy(
          rootExport,
          profileStateJsonExportPath(profileDataFile, Number(match[1]))
        )
      }
    }
  }
  yield* publishProfileCopy(
    legacyBrowserSessionMetaPath(userDataPath),
    getTavroProfileBrowserSessionMetaFile(profileId, userDataPath)
  )
  for (let i = 0; i < LEGACY_BACKUP_COUNT; i++) {
    yield* publishProfileCopy(
      yield* resolveProfileMigrationSource(
        `${getTavroRootProfileDataFile(userDataPath)}.bak.${i}`,
        legacyBackupPath(userDataPath, i)
      ),
      profileBackupPath(profileDataFile, i)
    )
  }
  if (legacyRootDataFile) {
    yield* publishProfileCopy(legacyRootDataFile, profileDataFile)
  }
}
