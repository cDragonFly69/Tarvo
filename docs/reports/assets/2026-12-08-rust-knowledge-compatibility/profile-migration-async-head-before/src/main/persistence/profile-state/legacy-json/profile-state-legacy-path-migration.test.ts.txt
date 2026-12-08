import { afterEach, describe, expect, it } from 'vitest'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { removeTreeSync } from '../../../../shared/file-write/windows-transient-lock-removal'
import { migrateLegacyProfileStateFileNames } from './profile-state-legacy-path-migration'

const roots: string[] = []

function createProfile(): { userDataPath: string; profileDirectory: string } {
  const userDataPath = mkdtempSync(join(tmpdir(), 'tavro-profile-name-migration-'))
  roots.push(userDataPath)
  const profileDirectory = join(userDataPath, 'profiles', 'work-profile')
  mkdirSync(profileDirectory, { recursive: true })
  return { userDataPath, profileDirectory }
}

afterEach(() => {
  for (const root of roots.splice(0)) {
    removeTreeSync(root)
  }
})

describe('profile state filename migration', () => {
  it('archives divergent JSON copies once SQLite authority exists', () => {
    const { userDataPath, profileDirectory } = createProfile()
    const currentFile = join(profileDirectory, 'tavro-data.json')
    const legacyFile = join(profileDirectory, 'orca-data.json')
    writeFileSync(currentFile, '{"theme":"restored"}')
    writeFileSync(legacyFile, '{"theme":"before-restore"}')
    writeFileSync(join(profileDirectory, 'profile-state.db.authority'), 'sqlite\n')

    migrateLegacyProfileStateFileNames('work-profile', userDataPath)
    writeFileSync(currentFile, '{"theme":"next-sqlite-export"}')
    expect(() => migrateLegacyProfileStateFileNames('work-profile', userDataPath)).not.toThrow()

    expect(readFileSync(currentFile, 'utf-8')).toBe('{"theme":"next-sqlite-export"}')
    expect(readFileSync(legacyFile, 'utf-8')).toBe('{"theme":"before-restore"}')
    expect(existsSync(`${currentFile}.name-migrated`)).toBe(true)
  })

  it('refuses divergent copies before database authority is established', () => {
    const { userDataPath, profileDirectory } = createProfile()
    writeFileSync(join(profileDirectory, 'tavro-data.json'), '{"theme":"current"}')
    writeFileSync(join(profileDirectory, 'orca-data.json'), '{"theme":"legacy"}')

    expect(() => migrateLegacyProfileStateFileNames('work-profile', userDataPath)).toThrow(
      'exist with different contents'
    )
  })
})
