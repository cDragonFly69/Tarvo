import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { dirname } from 'node:path'
import { writeRollingFileBackup } from '../filesystem/rolling-file-backup'
import {
  bestEffortFsyncDirectorySync,
  fsyncFileSync
} from '../../shared/secure-storage/secure-file'
import {
  createDefaultLocalTavroProfile,
  DEFAULT_LOCAL_TAVRO_PROFILE_ID,
  DEFAULT_LOCAL_TAVRO_PROFILE_NAME,
  TAVRO_PROFILE_INDEX_SCHEMA_VERSION,
  type CreateLocalTavroProfileArgs,
  type CreateLocalTavroProfileResult,
  type TavroProfileIndex,
  type TavroProfileListState,
  type TavroProfileSummary
} from '../../shared/tavro-profiles/tavro-profiles'
import {
  getTavroProfileDataFile,
  getTavroProfileDirectory,
  getTavroProfileIndexPath,
  getTavroProfileStateDatabaseFile,
  getProfileUserDataPath
} from './profile-storage-paths'
import { prepareLegacyProfileState } from './storage/profile-legacy-state-import'
import { supersedeCloudConnectAttempts } from './cloud-auth/profile-cloud-connect-attempts'
import { observeActiveTeamProfile } from './cloud-auth/active-team-capabilities'

export type ActiveTavroProfileState = {
  index: TavroProfileIndex
  profile: TavroProfileSummary
  dataFile: string
  stateDatabaseFile: string
  profileDirectory: string
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isProfileSummary(value: unknown): value is TavroProfileSummary {
  if (!isObject(value)) {
    return false
  }
  const avatar = value.avatar
  const cloud = value.cloud
  return (
    typeof value.id === 'string' &&
    // Index IDs become path segments; reject traversal outside the profile directory.
    /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/.test(value.id) &&
    typeof value.name === 'string' &&
    value.name.length > 0 &&
    (value.kind === 'local' || value.kind === 'cloud-linked') &&
    typeof value.createdAt === 'number' &&
    typeof value.updatedAt === 'number' &&
    typeof value.lastOpenedAt === 'number' &&
    isObject(avatar) &&
    avatar.kind === 'initials' &&
    typeof avatar.initials === 'string' &&
    avatar.color === 'neutral' &&
    (cloud === undefined || isObject(cloud))
  )
}

function normalizeProfileIndex(raw: unknown): TavroProfileIndex | null {
  if (!isObject(raw) || !Array.isArray(raw.profiles)) {
    return null
  }
  const profiles = raw.profiles.filter(isProfileSummary)
  const activeProfileId =
    typeof raw.activeProfileId === 'string' &&
    profiles.some((profile) => profile.id === raw.activeProfileId)
      ? raw.activeProfileId
      : profiles[0]?.id
  if (!activeProfileId) {
    return null
  }
  return {
    schemaVersion: TAVRO_PROFILE_INDEX_SCHEMA_VERSION,
    activeProfileId,
    profiles
  }
}

function sanitizeProfileName(value: unknown): string {
  const trimmed = typeof value === 'string' ? value.trim() : ''
  return trimmed.length > 0 ? trimmed.slice(0, 80) : 'New Profile'
}

function readProfileIndexFile(indexPath: string): TavroProfileIndex | null {
  try {
    return normalizeProfileIndex(JSON.parse(readFileSync(indexPath, 'utf-8')))
  } catch {
    return null
  }
}

export function readProfileIndex(indexPath: string): TavroProfileIndex | null {
  // Recover from backup rather than orphan other profiles by resetting a corrupt index.
  return readProfileIndexFile(indexPath) ?? readProfileIndexFile(`${indexPath}.bak`)
}

function readExistingProfileIndex(indexPath: string): TavroProfileIndex | null {
  const index = readProfileIndex(indexPath)
  if (!index && (existsSync(indexPath) || existsSync(`${indexPath}.bak`))) {
    throw new Error(`Could not read active profile index ${indexPath}`)
  }
  return index
}

export function writeProfileIndex(indexPath: string, index: TavroProfileIndex): void {
  mkdirSync(dirname(indexPath), { recursive: true })
  // Never replace the recovery backup with a corrupt primary index.
  if (existsSync(indexPath) && readProfileIndexFile(indexPath)) {
    try {
      writeRollingFileBackup(indexPath, `${indexPath}.bak`)
    } catch {
      // Backup failure must not block the primary write.
    }
  }
  const tmpPath = `${indexPath}.tmp`
  writeFileSync(tmpPath, JSON.stringify(index, null, 2), 'utf-8')
  fsyncFileSync(tmpPath)
  renameSync(tmpPath, indexPath)
  const active = index.profiles.find((profile) => profile.id === index.activeProfileId)
  if (active) {
    observeActiveTeamProfile(dirname(indexPath), active)
  }
  bestEffortFsyncDirectorySync(dirname(indexPath))
}

function createInitialProfileIndex(now = Date.now()): TavroProfileIndex {
  const profile = createDefaultLocalTavroProfile(now)
  return {
    schemaVersion: TAVRO_PROFILE_INDEX_SCHEMA_VERSION,
    activeProfileId: profile.id,
    profiles: [profile]
  }
}

export function loadOrCreateProfileIndex(userDataPath: string): TavroProfileIndex {
  const indexPath = getTavroProfileIndexPath(userDataPath)
  const index = readExistingProfileIndex(indexPath)
  if (index) {
    return index
  }
  const nextIndex = createInitialProfileIndex()
  writeProfileIndex(indexPath, nextIndex)
  return nextIndex
}

function getActiveProfile(index: TavroProfileIndex): TavroProfileSummary {
  return (
    index.profiles.find((profile) => profile.id === index.activeProfileId) ??
    index.profiles[0] ??
    createDefaultLocalTavroProfile(Date.now())
  )
}

function resolveActiveProfile(userDataPath: string): {
  active: ActiveTavroProfileState
  shouldWriteIndex: boolean
} {
  const indexPath = getTavroProfileIndexPath(userDataPath)
  let index = readExistingProfileIndex(indexPath)
  let shouldWriteIndex = !existsSync(indexPath)

  if (!index) {
    index = createInitialProfileIndex()
    shouldWriteIndex = true
  }

  const activeProfile = getActiveProfile(index)
  if (activeProfile.id !== index.activeProfileId) {
    index = { ...index, activeProfileId: activeProfile.id }
    shouldWriteIndex = true
  }

  const profileDirectory = getTavroProfileDirectory(activeProfile.id, userDataPath)
  return {
    active: {
      index,
      profile: activeProfile,
      dataFile: getTavroProfileDataFile(activeProfile.id, userDataPath),
      stateDatabaseFile: getTavroProfileStateDatabaseFile(activeProfile.id, userDataPath),
      profileDirectory
    },
    shouldWriteIndex
  }
}

/** Identity lookup must not import or rewrite the active profile's state. */
export function ensureActiveTavroProfile(
  userDataPath = getProfileUserDataPath()
): ActiveTavroProfileState {
  const { active, shouldWriteIndex } = resolveActiveProfile(userDataPath)
  if (shouldWriteIndex) {
    writeProfileIndex(getTavroProfileIndexPath(userDataPath), active.index)
  }
  return active
}

/** Prepare state only while startup admission or offline maintenance is held. */
export async function initializeActiveTavroProfile(
  userDataPath = getProfileUserDataPath()
): Promise<ActiveTavroProfileState> {
  const { active, shouldWriteIndex } = resolveActiveProfile(userDataPath)
  const { profile } = active
  await prepareLegacyProfileState(userDataPath, profile.id)

  const indexPath = getTavroProfileIndexPath(userDataPath)
  const index = readExistingProfileIndex(indexPath) ?? active.index
  if (index.activeProfileId !== profile.id) {
    throw new Error('Active profile changed during profile initialization. Retry startup.')
  }
  if (shouldWriteIndex && !existsSync(indexPath)) {
    writeProfileIndex(indexPath, index)
  }
  return { ...active, index, profile: getActiveProfile(index) }
}

export function isDefaultLocalTavroProfileId(profileId: string): boolean {
  return profileId === DEFAULT_LOCAL_TAVRO_PROFILE_ID
}

export function getTavroProfileListState(
  userDataPath = getProfileUserDataPath()
): TavroProfileListState {
  const { index } = ensureActiveTavroProfile(userDataPath)
  return {
    activeProfileId: index.activeProfileId,
    profiles: index.profiles
  }
}

export function createLocalTavroProfile(
  args: CreateLocalTavroProfileArgs = {},
  userDataPath = getProfileUserDataPath()
): CreateLocalTavroProfileResult {
  const index = loadOrCreateProfileIndex(userDataPath)
  const now = Date.now()
  const name = sanitizeProfileName(args.name)
  const profile: TavroProfileSummary = {
    id: `local-${randomUUID()}`,
    name,
    avatar: {
      kind: 'initials',
      initials: (
        name.match(/[A-Za-z0-9]/)?.[0] ?? DEFAULT_LOCAL_TAVRO_PROFILE_NAME[0]
      ).toUpperCase(),
      color: 'neutral'
    },
    kind: 'local',
    createdAt: now,
    updatedAt: now,
    lastOpenedAt: now
  }
  const nextIndex: TavroProfileIndex = {
    ...index,
    profiles: [...index.profiles, profile]
  }
  mkdirSync(getTavroProfileDirectory(profile.id, userDataPath), { recursive: true })
  writeProfileIndex(getTavroProfileIndexPath(userDataPath), nextIndex)
  return {
    activeProfileId: nextIndex.activeProfileId,
    profiles: nextIndex.profiles,
    profile
  }
}

export function setActiveTavroProfile(
  profileId: string,
  userDataPath = getProfileUserDataPath()
): TavroProfileListState {
  const index = loadOrCreateProfileIndex(userDataPath)
  const now = Date.now()
  let found = false
  const profiles = index.profiles.map((profile) => {
    if (profile.id !== profileId) {
      return profile
    }
    found = true
    return {
      ...profile,
      updatedAt: now,
      lastOpenedAt: now
    }
  })
  if (!found) {
    throw new Error('unknown_tavro_profile')
  }
  const nextIndex: TavroProfileIndex = {
    ...index,
    activeProfileId: profileId,
    profiles
  }
  mkdirSync(getTavroProfileDirectory(profileId, userDataPath), { recursive: true })
  // A sign-in still in flight belongs to the profile being left.
  supersedeCloudConnectAttempts()
  writeProfileIndex(getTavroProfileIndexPath(userDataPath), nextIndex)
  return {
    activeProfileId: nextIndex.activeProfileId,
    profiles: nextIndex.profiles
  }
}
