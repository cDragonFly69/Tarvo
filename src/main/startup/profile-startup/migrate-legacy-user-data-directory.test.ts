import { lstatSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { migrateLegacyUserDataDirectory } from '../../../shared/product/migrate-product-data-directory'

const temporaryRoots: string[] = []

function createRoot(): string {
  const root = mkdtempSync(join(tmpdir(), 'tavro-user-data-migration-'))
  temporaryRoots.push(root)
  return root
}

afterEach(() => {
  for (const root of temporaryRoots.splice(0)) {
    rmSync(root, { recursive: true, force: true })
  }
})

describe('migrateLegacyUserDataDirectory', () => {
  it('moves the existing profile and leaves a working alias for the previous app', () => {
    const appDataPath = createRoot()
    const legacyPath = join(appDataPath, 'Dravion')
    mkdirSync(join(legacyPath, 'profiles'), { recursive: true })
    writeFileSync(join(legacyPath, 'profiles', 'active.json'), '{"profile":"kept"}')

    const userDataPath = migrateLegacyUserDataDirectory({
      appDataPath,
      directoryName: 'Tavro',
      legacyDirectoryNames: ['Dravion', 'tavro'],
      platform: process.platform
    })

    expect(readFileSync(join(userDataPath, 'profiles', 'active.json'), 'utf8')).toBe(
      '{"profile":"kept"}'
    )
    expect(readFileSync(join(legacyPath, 'profiles', 'active.json'), 'utf8')).toBe(
      '{"profile":"kept"}'
    )
  })

  it('moves data into an empty directory created by an earlier Electron lookup', () => {
    const appDataPath = createRoot()
    const legacyPath = join(appDataPath, 'Dravion')
    mkdirSync(join(appDataPath, 'Tavro'))
    mkdirSync(legacyPath)
    writeFileSync(join(legacyPath, 'state.db'), 'profile-data')

    const userDataPath = migrateLegacyUserDataDirectory({
      appDataPath,
      directoryName: 'Tavro',
      legacyDirectoryNames: ['Dravion', 'tavro'],
      platform: process.platform
    })

    expect(readFileSync(join(userDataPath, 'state.db'), 'utf8')).toBe('profile-data')
  })

  it('uses the populated target directory without modifying sibling legacy data', () => {
    const appDataPath = createRoot()
    const legacyPath = join(appDataPath, 'orca')
    const targetPath = join(appDataPath, 'Tavro')
    mkdirSync(legacyPath)
    mkdirSync(targetPath)
    writeFileSync(join(legacyPath, 'legacy.db'), 'orca-data')
    writeFileSync(join(targetPath, 'current.db'), 'tavro-data')

    const userDataPath = migrateLegacyUserDataDirectory({
      appDataPath,
      directoryName: 'Tavro',
      legacyDirectoryNames: ['Dravion', 'orca'],
      platform: process.platform
    })

    expect(userDataPath).toBe(targetPath)
    expect(readFileSync(join(legacyPath, 'legacy.db'), 'utf8')).toBe('orca-data')
    expect(readFileSync(join(targetPath, 'current.db'), 'utf8')).toBe('tavro-data')
    expect(lstatSync(legacyPath).isSymbolicLink()).toBe(false)
  })

  it('does not choose one of two populated legacy profile directories', () => {
    const appDataPath = createRoot()
    const dravionPath = join(appDataPath, 'Dravion')
    const tavroPath = join(appDataPath, 'orca')
    mkdirSync(dravionPath)
    mkdirSync(tavroPath)
    writeFileSync(join(dravionPath, 'dravion.db'), 'first')
    writeFileSync(join(tavroPath, 'orca.db'), 'second')

    expect(() =>
      migrateLegacyUserDataDirectory({
        appDataPath,
        directoryName: 'Tavro',
        legacyDirectoryNames: ['Dravion', 'orca'],
        platform: process.platform
      })
    ).toThrow('multiple legacy directories contain data')
    expect(readFileSync(join(dravionPath, 'dravion.db'), 'utf8')).toBe('first')
    expect(readFileSync(join(tavroPath, 'orca.db'), 'utf8')).toBe('second')
  })

  it('aliases an additional empty legacy directory to the migrated profile', () => {
    const appDataPath = createRoot()
    const dravionPath = join(appDataPath, 'Dravion')
    const tavroPath = join(appDataPath, 'orca')
    mkdirSync(dravionPath)
    mkdirSync(tavroPath)
    writeFileSync(join(dravionPath, 'state.db'), 'profile-data')

    const userDataPath = migrateLegacyUserDataDirectory({
      appDataPath,
      directoryName: 'Tavro',
      legacyDirectoryNames: ['Dravion', 'orca'],
      platform: process.platform
    })

    expect(readFileSync(join(tavroPath, 'state.db'), 'utf8')).toBe('profile-data')
    expect(readFileSync(join(userDataPath, 'state.db'), 'utf8')).toBe('profile-data')
  })

  it('is idempotent after the legacy alias is created', () => {
    const appDataPath = createRoot()
    const legacyPath = join(appDataPath, 'Dravion')
    mkdirSync(legacyPath)
    writeFileSync(join(legacyPath, 'state.db'), 'profile-data')
    const options = {
      appDataPath,
      directoryName: 'Tavro',
      legacyDirectoryNames: ['Dravion', 'tavro'],
      platform: process.platform
    }

    const first = migrateLegacyUserDataDirectory(options)
    const second = migrateLegacyUserDataDirectory(options)

    expect(second).toBe(first)
    expect(readFileSync(join(legacyPath, 'state.db'), 'utf8')).toBe('profile-data')
  })
})
