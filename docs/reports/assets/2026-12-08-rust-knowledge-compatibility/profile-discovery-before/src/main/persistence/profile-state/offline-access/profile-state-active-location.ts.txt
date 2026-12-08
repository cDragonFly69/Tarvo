import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  getTavroProfileDataFile,
  getTavroProfileStateDatabaseFile
} from '../../../../shared/tavro-profiles/profile-state-storage-paths'
import type { ProfileStateOfflineLocation } from './profile-state-offline-settings'
import { ProfileStateRecoveryCommandError } from '../../../../shared/tavro-profiles/profile-state-recovery-command'
import { migrateLegacyProfileStateFileNames } from '../legacy-json/profile-state-legacy-path-migration'

export function getActiveProfileStateLocation(
  userDataPath: string,
  selectedProfileId?: string
): ProfileStateOfflineLocation | undefined {
  const indexPath = join(userDataPath, 'tavro-profile-index.json')
  const candidates = [indexPath, `${indexPath}.bak`].filter(existsSync)
  if (candidates.length === 0) {
    return undefined
  }
  for (const candidate of candidates) {
    let parsed: unknown
    try {
      parsed = JSON.parse(readFileSync(candidate, 'utf-8'))
    } catch {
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
    migrateLegacyProfileStateFileNames(profileId, userDataPath)
    return {
      dataFile: getTavroProfileDataFile(profileId, userDataPath),
      databaseFile: getTavroProfileStateDatabaseFile(profileId, userDataPath),
      profileId
    }
  }
  throw new ProfileStateRecoveryCommandError(
    'runtime_error',
    `Could not resolve ${selectedProfileId ?? 'active'} profile from index ${indexPath}`
  )
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
