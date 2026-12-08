import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { installFakeAppEnvironment } from '../../../config/scripts/test-runtime/environment/vitest-host-ports-setup'
import {
  existsSync,
  linkSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
  mkdirSync,
  renameSync
} from 'node:fs'
import { removeTreeSync } from '../../shared/file-write/windows-transient-lock-removal'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { openProfileStateDatabase } from '../persistence/profile-state/database/profile-state-database'
import {
  createDefaultLocalTavroProfile,
  DEFAULT_LOCAL_TAVRO_PROFILE_ID,
  TAVRO_PROFILE_INDEX_SCHEMA_VERSION,
  type TavroProfileIndex
} from '../../shared/tavro-profiles/tavro-profiles'

const testState = { dir: '' }

// Profile resolution uses AppEnvironment; an Electron mock would leave the global fake directory.
installFakeAppEnvironment({ getPath: () => testState.dir })

async function loadProfileIndexStore() {
  vi.resetModules()
  return import('./profile-index-store')
}

function readJson(path: string): unknown {
  return JSON.parse(readFileSync(path, 'utf-8'))
}

describe('profile index store', () => {
  beforeEach(() => {
    testState.dir = mkdtempSync(join(tmpdir(), 'tavro-profile-test-'))
    // Global test setup reinstalls its own fake before each test.
    installFakeAppEnvironment({ getPath: () => testState.dir })
  })

  afterEach(() => {
    removeTreeSync(testState.dir)
  })

  it('uses an existing active profile data file without overwriting it from legacy state', async () => {
    const profileId = 'work-profile'
    const profileDirectory = join(testState.dir, 'profiles', profileId)
    const profileData = { schemaVersion: 1, repos: [{ id: 'profile-repo' }] }
    mkdirSync(profileDirectory, { recursive: true })
    writeFileSync(join(profileDirectory, 'orca-data.json'), JSON.stringify(profileData), 'utf-8')
    writeFileSync(
      join(testState.dir, 'orca-data.json'),
      JSON.stringify({ schemaVersion: 1, repos: [{ id: 'legacy-repo' }] }),
      'utf-8'
    )
    const index: TavroProfileIndex = {
      schemaVersion: TAVRO_PROFILE_INDEX_SCHEMA_VERSION,
      activeProfileId: profileId,
      profiles: [
        {
          id: profileId,
          name: 'Work',
          avatar: { kind: 'initials', initials: 'W', color: 'neutral' },
          kind: 'local',
          createdAt: 1,
          updatedAt: 1,
          lastOpenedAt: 1
        }
      ]
    }
    writeFileSync(join(testState.dir, 'tavro-profile-index.json'), JSON.stringify(index), 'utf-8')

    const { initializeActiveTavroProfile } = await loadProfileIndexStore()
    const activeProfile = await initializeActiveTavroProfile()

    expect(activeProfile.profile.id).toBe(profileId)
    expect(activeProfile.dataFile).toBe(join(profileDirectory, 'tavro-data.json'))
    expect(activeProfile.stateDatabaseFile).toBe(join(profileDirectory, 'profile-state.db'))
    expect(readJson(activeProfile.dataFile)).toEqual(profileData)
    expect(readJson(join(profileDirectory, 'orca-data.json'))).toEqual(profileData)
  })

  it('refuses divergent current and legacy profile JSON before SQLite authority exists', async () => {
    const profileDirectory = join(testState.dir, 'profiles', 'work-profile')
    mkdirSync(profileDirectory, { recursive: true })
    writeFileSync(join(profileDirectory, 'tavro-data.json'), JSON.stringify({ theme: 'light' }))
    writeFileSync(join(profileDirectory, 'orca-data.json'), JSON.stringify({ theme: 'dark' }))

    const { migrateLegacyProfileStateFileNames } =
      await import('../persistence/profile-state/legacy-json/profile-state-legacy-path-migration')

    expect(() => migrateLegacyProfileStateFileNames('work-profile', testState.dir)).toThrow(
      'exist with different contents'
    )
    expect(readJson(join(profileDirectory, 'tavro-data.json'))).toEqual({ theme: 'light' })
    expect(readJson(join(profileDirectory, 'orca-data.json'))).toEqual({ theme: 'dark' })
  })

  it('copies legacy backup and export files to Tavro names without removing the originals', async () => {
    const profileDirectory = join(testState.dir, 'profiles', 'work-profile')
    mkdirSync(profileDirectory, { recursive: true })
    const legacyDataFile = join(profileDirectory, 'orca-data.json')
    const legacyBackup = `${legacyDataFile}.bak.0`
    const legacyExport = `${legacyDataFile}.sqlite-export.3.json`
    writeFileSync(legacyDataFile, '{"theme":"dark"}')
    writeFileSync(legacyBackup, '{"theme":"light"}')
    writeFileSync(legacyExport, '{"theme":"classic"}')

    const { migrateLegacyProfileStateFileNames } =
      await import('../persistence/profile-state/legacy-json/profile-state-legacy-path-migration')
    migrateLegacyProfileStateFileNames('work-profile', testState.dir)

    expect(readJson(join(profileDirectory, 'tavro-data.json'))).toEqual({ theme: 'dark' })
    expect(readFileSync(`${join(profileDirectory, 'tavro-data.json')}.bak.0`, 'utf-8')).toBe(
      '{"theme":"light"}'
    )
    expect(
      readFileSync(`${join(profileDirectory, 'tavro-data.json')}.sqlite-export.3.json`, 'utf-8')
    ).toBe('{"theme":"classic"}')
    expect(readFileSync(legacyDataFile, 'utf-8')).toBe('{"theme":"dark"}')
    expect(readFileSync(legacyBackup, 'utf-8')).toBe('{"theme":"light"}')
    expect(readFileSync(legacyExport, 'utf-8')).toBe('{"theme":"classic"}')
  })

  it('does not copy legacy JSON into a database-only default profile', async () => {
    writeFileSync(
      join(testState.dir, 'orca-data.json'),
      JSON.stringify({ settings: { theme: 'legacy' } }),
      'utf-8'
    )
    const profileDirectory = join(testState.dir, 'profiles', DEFAULT_LOCAL_TAVRO_PROFILE_ID)
    mkdirSync(profileDirectory, { recursive: true })
    const database = openProfileStateDatabase(
      join(profileDirectory, 'profile-state.db'),
      DEFAULT_LOCAL_TAVRO_PROFILE_ID
    )
    database.db.close()

    const { initializeActiveTavroProfile } = await loadProfileIndexStore()
    const activeProfile = await initializeActiveTavroProfile()

    expect(activeProfile.stateDatabaseFile).toBe(join(profileDirectory, 'profile-state.db'))
    expect(existsSync(activeProfile.dataFile)).toBe(false)
    expect(readFileSync(join(testState.dir, 'orca-data.json'), 'utf-8')).toContain('legacy')
  })

  it('imports Tavro-named root JSON and backups into the default profile', async () => {
    const rootDataFile = join(testState.dir, 'tavro-data.json')
    const rootExportFile = `${rootDataFile}.sqlite-export.2.json`
    writeFileSync(rootDataFile, JSON.stringify({ settings: { theme: 'dark' } }))
    writeFileSync(`${rootDataFile}.bak.0`, JSON.stringify({ settings: { theme: 'light' } }))
    writeFileSync(rootExportFile, JSON.stringify({ settings: { theme: 'classic' } }))

    const { initializeActiveTavroProfile } = await loadProfileIndexStore()
    const profile = await initializeActiveTavroProfile()

    expect(readJson(profile.dataFile)).toEqual({ settings: { theme: 'dark' } })
    expect(readFileSync(`${profile.dataFile}.bak.0`, 'utf-8')).toBe(
      JSON.stringify({ settings: { theme: 'light' } })
    )
    expect(readFileSync(rootDataFile, 'utf-8')).toBe(
      JSON.stringify({ settings: { theme: 'dark' } })
    )
    expect(readFileSync(`${profile.dataFile}.sqlite-export.2.json`, 'utf-8')).toBe(
      JSON.stringify({ settings: { theme: 'classic' } })
    )
    expect(readFileSync(rootExportFile, 'utf-8')).toBe(
      JSON.stringify({ settings: { theme: 'classic' } })
    )
  })

  it('rejects diverged Tavro and legacy root JSON before importing either', async () => {
    writeFileSync(join(testState.dir, 'tavro-data.json'), JSON.stringify({ theme: 'dark' }))
    writeFileSync(join(testState.dir, 'orca-data.json'), JSON.stringify({ theme: 'light' }))

    const { initializeActiveTavroProfile } = await loadProfileIndexStore()

    await expect(initializeActiveTavroProfile()).rejects.toThrow('exist with different contents')
    expect(
      existsSync(join(testState.dir, 'profiles', DEFAULT_LOCAL_TAVRO_PROFILE_ID, 'tavro-data.json'))
    ).toBe(false)
  })

  it.each([
    'orca-data.json.sqlite-export.1.json',
    'profile-state.db.backup.1789999999999-00000000-0000-4000-8000-000000000000.db',
    'profile-state.db-wal',
    'profile-state.db-shm',
    'profile-state.db-journal',
    'profile-state.db.authority'
  ])('does not seed a stale mirror when %s exists without the database', async (artifact) => {
    writeFileSync(
      join(testState.dir, 'orca-data.json'),
      JSON.stringify({ settings: { theme: 'legacy' } }),
      'utf-8'
    )
    const profileDirectory = join(testState.dir, 'profiles', DEFAULT_LOCAL_TAVRO_PROFILE_ID)
    mkdirSync(profileDirectory, { recursive: true })
    writeFileSync(
      join(profileDirectory, artifact),
      JSON.stringify({ settings: { theme: 'migrated' } }),
      'utf-8'
    )

    const { initializeActiveTavroProfile } = await loadProfileIndexStore()
    const activeProfile = await initializeActiveTavroProfile()

    expect(existsSync(activeProfile.dataFile)).toBe(false)
    expect(readFileSync(join(testState.dir, 'orca-data.json'), 'utf-8')).toContain('legacy')
  })

  it('supersedes a sign-in still in flight before the switch is published', async () => {
    const { createLocalTavroProfile, setActiveTavroProfile } = await loadProfileIndexStore()
    const attempts = await import('./cloud-auth/profile-cloud-connect-attempts')
    const created = createLocalTavroProfile({ name: 'Work' })
    const attempt = attempts.beginCloudConnectAttempt()

    setActiveTavroProfile(created.profile.id)

    expect(attempts.isCloudConnectAttemptSuperseded(attempt)).toBe(true)
  })

  it('does not import legacy state while discovering profile identity', async () => {
    const store = await loadProfileIndexStore()
    const rootDataFile = join(testState.dir, 'orca-data.json')
    const legacy = '{"settings":{"theme":"legacy"}}'
    writeFileSync(rootDataFile, legacy)

    const active = store.ensureActiveTavroProfile()

    expect(existsSync(active.dataFile)).toBe(false)
    expect(existsSync(active.profileDirectory)).toBe(false)
    expect(readFileSync(rootDataFile, 'utf8')).toBe(legacy)
    expect(store.getTavroProfileListState().activeProfileId).toBe(active.profile.id)
    expect(existsSync(active.profileDirectory)).toBe(false)

    const initialized = await store.initializeActiveTavroProfile()
    expect(readFileSync(initialized.dataFile, 'utf8')).toBe(legacy)
    const nextLegacy = '{"settings":{"theme":"changed-in-older-build"}}'
    writeFileSync(rootDataFile, nextLegacy)
    expect(store.ensureActiveTavroProfile().profile.id).toBe(active.profile.id)
    expect(readFileSync(initialized.dataFile, 'utf8')).toBe(legacy)
    expect(readFileSync(rootDataFile, 'utf8')).toBe(nextLegacy)
  })

  it('rejects an active-profile switch during async preparation without overwriting the new index', async () => {
    const store = await loadProfileIndexStore()
    store.ensureActiveTavroProfile()
    const preparing = store.initializeActiveTavroProfile()
    const created = store.createLocalTavroProfile({ name: 'Next profile' })
    store.setActiveTavroProfile(created.profile.id)

    await expect(preparing).rejects.toThrow('Active profile changed during profile initialization')

    expect(store.ensureActiveTavroProfile().profile.id).toBe(created.profile.id)
    expect(readJson(join(testState.dir, 'tavro-profile-index.json'))).toMatchObject({
      activeProfileId: created.profile.id
    })
  })

  const posixIt = process.platform === 'win32' ? it.skip : it
  posixIt('writes a fresh profile index when umask removes owner-write permission', async () => {
    const store = await loadProfileIndexStore()
    const indexPath = (await import('./profile-storage-paths')).getTavroProfileIndexPath()
    const profile = createDefaultLocalTavroProfile(1)
    const index: TavroProfileIndex = {
      schemaVersion: TAVRO_PROFILE_INDEX_SCHEMA_VERSION,
      activeProfileId: profile.id,
      profiles: [profile]
    }
    const originalUmask = process.umask(0o200)

    try {
      expect(() => store.writeProfileIndex(indexPath, index)).not.toThrow()
    } finally {
      process.umask(originalUmask)
    }

    expect(readJson(indexPath)).toEqual(index)
  })

  it('retains the selected profile when only its backup index remains', async () => {
    const store = await loadProfileIndexStore()
    store.ensureActiveTavroProfile()
    const created = store.createLocalTavroProfile({ name: 'Work' })
    store.setActiveTavroProfile(created.profile.id)
    const indexPath = (await import('./profile-storage-paths')).getTavroProfileIndexPath()
    renameSync(indexPath, `${indexPath}.bak`)

    expect(store.loadOrCreateProfileIndex(testState.dir).activeProfileId).toBe(created.profile.id)
    expect(store.ensureActiveTavroProfile().profile.id).toBe(created.profile.id)
    expect(readJson(indexPath)).toMatchObject({ activeProfileId: created.profile.id })
  })

  it('rejects profile ids that are not safe path segments', async () => {
    const store = await loadProfileIndexStore()
    const indexPath = (await import('./profile-storage-paths')).getTavroProfileIndexPath()
    const index: TavroProfileIndex = {
      schemaVersion: TAVRO_PROFILE_INDEX_SCHEMA_VERSION,
      activeProfileId: '../../escape',
      profiles: [
        {
          id: '../../escape',
          name: 'Evil',
          avatar: { kind: 'initials', initials: 'E', color: 'neutral' },
          kind: 'local',
          createdAt: 1,
          updatedAt: 1,
          lastOpenedAt: 1
        }
      ]
    }
    mkdirSync(testState.dir, { recursive: true })
    writeFileSync(indexPath, JSON.stringify(index), 'utf-8')

    expect(() => store.ensureActiveTavroProfile()).toThrow('Could not read active profile index')
    expect(readJson(indexPath)).toEqual(index)
  })

  it('replaces a hard-linked backup without mutating the unrelated inode', async () => {
    const store = await loadProfileIndexStore()
    const indexPath = (await import('./profile-storage-paths')).getTavroProfileIndexPath()
    const first = createDefaultLocalTavroProfile(1)
    const firstIndex: TavroProfileIndex = {
      schemaVersion: TAVRO_PROFILE_INDEX_SCHEMA_VERSION,
      activeProfileId: first.id,
      profiles: [first]
    }
    store.writeProfileIndex(indexPath, firstIndex)

    const unrelated = join(testState.dir, 'unrelated.json')
    writeFileSync(unrelated, '{"preserve":true}', 'utf-8')
    linkSync(unrelated, `${indexPath}.bak`)

    const second = { ...first, name: 'Updated' }
    const secondIndex: TavroProfileIndex = { ...firstIndex, profiles: [second] }
    store.writeProfileIndex(indexPath, secondIndex)

    expect(readFileSync(unrelated, 'utf-8')).toBe('{"preserve":true}')
    expect(readJson(`${indexPath}.bak`)).toEqual(firstIndex)
    expect(readJson(indexPath)).toEqual(secondIndex)
  })
})
