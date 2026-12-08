import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  getTavroProfileDataFile,
  getLegacyTavroProfileDataFile,
  getTavroProfileStateDatabaseFile
} from '../../../../shared/tavro-profiles/profile-state-storage-paths'
import type { ProfileStateOfflineLocation } from './profile-state-offline-settings'
import { ProfileStateRecoveryCommandError } from '../../../../shared/tavro-profiles/profile-state-recovery-command'
import { resolveLegacyProfileStateSource } from '../legacy-json/profile-state-legacy-path-migration'
import { hasProfileStateAuthorityMarker } from '../database/profile-state-authority-marker'

export function getActiveProfileStateLocation(
  userDataPath: string,
  selectedProfileId?: string
): ProfileStateOfflineLocation | undefined {
  const indexPath = join(userDataPath, 'tavro-profile-index.json')
  let foundIndex = false
  const candidates = [indexPath, `${indexPath}.bak`]
  for (const candidate of candidates) {
    let parsed: unknown
    try {
      parsed = JSON.parse(readFileSync(candidate, 'utf-8'))
      foundIndex = true
    } catch (error) {
      if (!(error instanceof Error && 'code' in error && error.code === 'ENOENT')) {
        foundIndex = true
      }
      // Try the index backup before failing closed.
      continue
    }
    if (!isRecord(parsed) || !Array.isArray(parsed.profiles)) {
      continue
    }
    const profileId = selectedProfileId ?? parsed.activeProfileId
    if (
      typeof profileId !== 'string' ||
      !/^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/.test(profileId) ||
      !parsed.profiles.some((profile) => isRecord(profile) && profile.id === profileId)
    ) {
      continue
    }
    return {
      dataFile: getTavroProfileDataFile(profileId, userDataPath),
      databaseFile: getTavroProfileStateDatabaseFile(profileId, userDataPath),
      profileId
    }
  }
  if (!foundIndex) {
    return undefined
  }
  throw new ProfileStateRecoveryCommandError(
    'runtime_error',
    `Could not resolve ${selectedProfileId ?? 'active'} profile from index ${indexPath}`
  )
}

/** Read old names in place; maintenance and writes always use the canonical location above. */
export function resolveProfileStateReadLocation(
  location: ProfileStateOfflineLocation,
  userDataPath: string
): ProfileStateOfflineLocation {
  if (existsSync(`${location.dataFile}.name-migrated`)) {
    return location
  }
  const legacyDataFile = getLegacyTavroProfileDataFile(location.profileId, userDataPath)
  return {
    ...location,
    dataFile: hasProfileStateAuthorityMarker(location.databaseFile)
      ? location.dataFile
      : resolveLegacyProfileStateSource(location.dataFile, legacyDataFile),
    recoveryDataFiles: [location.dataFile, legacyDataFile]
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
