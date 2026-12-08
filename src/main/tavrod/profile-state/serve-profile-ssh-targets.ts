import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { DEFAULT_LOCAL_TAVRO_PROFILE_ID } from '../../../shared/tavro-profiles/tavro-profiles'
import { PROFILE_STATE_DATABASE_FILE_NAME } from '../../../shared/tavro-profiles/profile-state-storage-paths'
import {
  getActiveProfileStateLocation,
  resolveProfileStateReadLocation
} from '../../persistence/profile-state/offline-access/profile-state-active-location'
import { readProfileStateDomain } from '../../persistence/profile-state/documents/profile-state-domain-reader'
import { classifyProfileStateStorage } from '../../persistence/profile-state/database/profile-state-storage-classification'
import { resolveLegacyRootProfileStateDataFile } from '../../persistence/profile-state/legacy-json/profile-state-legacy-path-migration'

/** Inspect SSH targets without creating, locking or migrating state owned by the next serve host. */
export function serveProfileHasSshTargets(userDataPath: string): boolean {
  // Before profile indexes existed, state lived at the legacy root paths.
  const active = getActiveProfileStateLocation(userDataPath)
  const location = active
    ? resolveProfileStateReadLocation(active, userDataPath)
    : legacyProfileStateLocation(userDataPath)
  const storage = classifyProfileStateStorage(location.dataFile, location.databaseFile)
  if (storage === 'neither') {
    return false
  }
  if (storage === 'json-only') {
    const parsed: unknown = JSON.parse(readFileSync(location.dataFile, 'utf8'))
    return hasEntries(isRecord(parsed) ? parsed.sshTargets : undefined)
  }
  const result = readProfileStateDomain(location.databaseFile, location.profileId, 'sshTargets')
  if (result.kind === 'unreadable') {
    throw result.error
  }
  return result.kind === 'value' && hasEntries(result.value)
}

function legacyProfileStateLocation(userDataPath: string) {
  return {
    dataFile: resolveLegacyRootProfileStateDataFile(userDataPath),
    databaseFile: join(userDataPath, PROFILE_STATE_DATABASE_FILE_NAME),
    profileId: DEFAULT_LOCAL_TAVRO_PROFILE_ID
  }
}

function hasEntries(value: unknown): boolean {
  return Array.isArray(value) && value.length > 0
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
