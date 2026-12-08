import { afterEach, describe, expect, it } from 'vitest'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  writeFileSync
} from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { removeTreeSync } from '../../../../shared/file-write/windows-transient-lock-removal'
import {
  migrateLegacyProfileStateFileNames,
  migrateLegacyProfileStateFileNamesAsync
} from './profile-state-legacy-path-migration'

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

describe.each<{
  name: string
  migrate: (profileId: string, userDataPath: string) => void | Promise<void>
}>([
  { name: 'sync recovery', migrate: migrateLegacyProfileStateFileNames },
  { name: 'async startup', migrate: migrateLegacyProfileStateFileNamesAsync }
])('profile state filename migration ($name)', ({ migrate }) => {
  it('archives divergent JSON copies once SQLite authority exists', async () => {
    const { userDataPath, profileDirectory } = createProfile()
    const currentFile = join(profileDirectory, 'tavro-data.json')
    const legacyFile = join(profileDirectory, 'orca-data.json')
    writeFileSync(currentFile, '{"theme":"restored"}')
    writeFileSync(legacyFile, '{"theme":"before-restore"}')
    writeFileSync(join(profileDirectory, 'profile-state.db.authority'), 'sqlite\n')

    await migrate('work-profile', userDataPath)
    writeFileSync(currentFile, '{"theme":"next-sqlite-export"}')
    await migrate('work-profile', userDataPath)

    expect(readFileSync(currentFile, 'utf-8')).toBe('{"theme":"next-sqlite-export"}')
    expect(readFileSync(legacyFile, 'utf-8')).toBe('{"theme":"before-restore"}')
    expect(existsSync(`${currentFile}.name-migrated`)).toBe(true)
  })

  it('refuses divergent copies before database authority is established', async () => {
    const { userDataPath, profileDirectory } = createProfile()
    writeFileSync(join(profileDirectory, 'tavro-data.json'), '{"theme":"current"}')
    writeFileSync(join(profileDirectory, 'orca-data.json'), '{"theme":"legacy"}')

    await expect((async () => migrate('work-profile', userDataPath))()).rejects.toThrow(
      'exist with different contents'
    )
    expect(existsSync(join(profileDirectory, 'tavro-data.json.name-migrated'))).toBe(false)
  })

  it('copies all recovery artifacts, preserves old bytes and leaves no staging files', async () => {
    const { userDataPath, profileDirectory } = createProfile()
    const legacy = join(profileDirectory, 'orca-data.json')
    const current = join(profileDirectory, 'tavro-data.json')
    writeFileSync(legacy, '{"settings":{"theme":"dark"}}')
    for (let index = 0; index < 5; index++) {
      writeFileSync(`${legacy}.bak.${index}`, `backup-${index}`)
    }
    writeFileSync(`${legacy}.sqlite-export.7.json`, 'export-seven')

    await migrate('work-profile', userDataPath)
    await migrate('work-profile', userDataPath)

    expect(readFileSync(current, 'utf8')).toBe('{"settings":{"theme":"dark"}}')
    expect(readFileSync(legacy, 'utf8')).toBe('{"settings":{"theme":"dark"}}')
    for (let index = 0; index < 5; index++) {
      expect(readFileSync(`${current}.bak.${index}`, 'utf8')).toBe(`backup-${index}`)
      expect(readFileSync(`${legacy}.bak.${index}`, 'utf8')).toBe(`backup-${index}`)
    }
    expect(readFileSync(`${current}.sqlite-export.7.json`, 'utf8')).toBe('export-seven')
    expect(readFileSync(`${legacy}.sqlite-export.7.json`, 'utf8')).toBe('export-seven')
    expect(readdirSync(profileDirectory).some((entry) => entry.endsWith('.tmp'))).toBe(false)
  })
})
