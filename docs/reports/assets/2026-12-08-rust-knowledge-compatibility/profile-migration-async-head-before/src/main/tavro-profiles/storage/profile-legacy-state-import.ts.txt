import { existsSync } from 'node:fs'
import {
  getLegacyTavroRootProfileDataFile,
  getTavroRootProfileDataFile
} from '../../../shared/tavro-profiles/profile-state-storage-paths'
import {
  getTavroProfileBrowserSessionMetaFile,
  getTavroProfileDataFile,
  LEGACY_BACKUP_COUNT,
  legacyBackupPath,
  legacyBrowserSessionMetaPath,
  profileBackupPath
} from '../profile-storage-paths'
import {
  profileStateJsonExportPath,
  profileStateJsonExportPaths
} from '../../persistence/profile-state/legacy-json/profile-state-export-path'
import {
  publishProfileMigrationCopy,
  resolveLegacyProfileStateSource,
  resolveLegacyRootProfileStateDataFile
} from '../../persistence/profile-state/legacy-json/profile-state-legacy-path-migration'

export function copyLegacyStateToProfile(userDataPath: string, profileId: string): void {
  const profileDataFile = getTavroProfileDataFile(profileId, userDataPath)
  const legacyRootDataFile = existsSync(profileDataFile)
    ? null
    : resolveLegacyRootProfileStateDataFile(userDataPath)
  for (const rootDataFile of [
    getTavroRootProfileDataFile(userDataPath),
    getLegacyTavroRootProfileDataFile(userDataPath)
  ]) {
    for (const rootExport of profileStateJsonExportPaths(rootDataFile)) {
      const match = /\.sqlite-export\.(\d+)\.json$/.exec(rootExport)
      if (match) {
        publishProfileMigrationCopy(
          rootExport,
          profileStateJsonExportPath(profileDataFile, Number(match[1]))
        )
      }
    }
  }
  publishProfileMigrationCopy(
    legacyBrowserSessionMetaPath(userDataPath),
    getTavroProfileBrowserSessionMetaFile(profileId, userDataPath)
  )
  for (let i = 0; i < LEGACY_BACKUP_COUNT; i++) {
    publishProfileMigrationCopy(
      resolveLegacyProfileStateSource(
        `${getTavroRootProfileDataFile(userDataPath)}.bak.${i}`,
        legacyBackupPath(userDataPath, i)
      ),
      profileBackupPath(profileDataFile, i)
    )
  }
  if (legacyRootDataFile) {
    publishProfileMigrationCopy(legacyRootDataFile, profileDataFile)
  }
}
