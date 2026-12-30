import { afterEach, describe, expect, it } from 'vitest'
import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  symlinkSync,
  writeFileSync
} from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { removeTreeSync } from '../file-write/windows-transient-lock-removal'
import { migrateLegacyUserDataDirectory } from './migrate-product-data-directory'

const roots: string[] = []

function appDataDirectory(): string {
  const path = mkdtempSync(join(tmpdir(), 'tavro-user-data-migration-'))
  roots.push(path)
  return path
}

afterEach(() => {
  for (const root of roots.splice(0)) {
    removeTreeSync(root)
  }
})

describe('Tavro user-data directory migration', () => {
  it('moves legacy data before startup selects the Tavro path and leaves a readable alias', () => {
    const appDataPath = appDataDirectory()
    const oldDirectory = join(appDataPath, 'Dravion')
    mkdirSync(oldDirectory)
    writeFileSync(join(oldDirectory, 'accounts.json'), '{"account":"retained"}')

    const target = migrateLegacyUserDataDirectory({
      appDataPath,
      directoryName: 'Tavro',
      legacyDirectoryNames: ['Dravion', 'orca'],
      platform: process.platform
    })

    expect(readFileSync(join(target, 'accounts.json'), 'utf-8')).toBe('{"account":"retained"}')
    expect(realpathSync(oldDirectory)).toBe(realpathSync(target))
    expect(readFileSync(join(oldDirectory, 'accounts.json'), 'utf-8')).toBe(
      '{"account":"retained"}'
    )
  })

  it('keeps populated Tavro data and leaves sibling legacy directories untouched', () => {
    const appDataPath = appDataDirectory()
    const target = join(appDataPath, 'Tavro')
    const oldDirectory = join(appDataPath, 'Dravion')
    const orcaDirectory = join(appDataPath, 'orca')
    mkdirSync(target)
    mkdirSync(oldDirectory)
    mkdirSync(orcaDirectory)
    writeFileSync(join(target, 'settings.json'), '{"theme":"new"}')
    writeFileSync(join(oldDirectory, 'settings.json'), '{"theme":"old"}')
    writeFileSync(join(orcaDirectory, 'settings.json'), '{"theme":"orca"}')

    const selected = migrateLegacyUserDataDirectory({
      appDataPath,
      directoryName: 'Tavro',
      legacyDirectoryNames: ['Dravion', 'orca'],
      platform: process.platform
    })

    expect(selected).toBe(target)
    expect(readFileSync(join(target, 'settings.json'), 'utf-8')).toBe('{"theme":"new"}')
    expect(readFileSync(join(oldDirectory, 'settings.json'), 'utf-8')).toBe('{"theme":"old"}')
    expect(readFileSync(join(orcaDirectory, 'settings.json'), 'utf-8')).toBe('{"theme":"orca"}')
    expect(existsSync(oldDirectory)).toBe(true)
    expect(lstatSync(orcaDirectory).isSymbolicLink()).toBe(false)
  })
})

describe('separating Tavro from Orca', () => {
  const linkType = process.platform === 'win32' ? 'junction' : 'dir'
  const release = (parentPath: string) =>
    migrateLegacyUserDataDirectory({
      appDataPath: parentPath,
      directoryName: '.tavro',
      retiredAliasNames: ['.orca'],
      platform: process.platform
    })

  it('removes the link into Tavro data so a later Orca install writes only to its own folder', () => {
    const home = appDataDirectory()
    const tavro = join(home, '.tavro')
    const orca = join(home, '.orca')
    mkdirSync(tavro)
    writeFileSync(join(tavro, 'hook.sh'), 'tavro')
    symlinkSync(tavro, orca, linkType)

    release(home)
    release(home)
    mkdirSync(orca)
    writeFileSync(join(orca, 'hook.sh'), 'orca')

    expect(readFileSync(join(tavro, 'hook.sh'), 'utf-8')).toBe('tavro')
  })

  it("leaves Orca's own folder, and a link the user pointed elsewhere, untouched", () => {
    const home = appDataDirectory()
    mkdirSync(join(home, '.tavro'))
    mkdirSync(join(home, '.orca'))
    writeFileSync(join(home, '.orca', 'state.db'), 'orca')
    release(home)
    expect(readFileSync(join(home, '.orca', 'state.db'), 'utf-8')).toBe('orca')

    const otherHome = appDataDirectory()
    const elsewhere = join(otherHome, 'elsewhere')
    mkdirSync(join(otherHome, '.tavro'))
    mkdirSync(elsewhere)
    symlinkSync(elsewhere, join(otherHome, '.orca'), linkType)
    release(otherHome)
    expect(realpathSync(join(otherHome, '.orca'))).toBe(realpathSync(elsewhere))
  })
})
