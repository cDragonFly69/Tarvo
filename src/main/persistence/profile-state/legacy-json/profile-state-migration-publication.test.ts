import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import type * as NodeFs from 'node:fs'
import type * as PromisesFs from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import {
  migrateLegacyProfileStateFileNamesAsync,
  runProfileMigration
} from './profile-state-legacy-path-migration'
import { publishProfileCopy } from './profile-state-migration-steps'
import { prepareLegacyProfileState } from '../../../tavro-profiles/storage/profile-legacy-state-import'

const injection = vi.hoisted<{
  noSync: boolean
  beforeLink: (() => void) | undefined
  failCopy: boolean
}>(() => ({
  noSync: false,
  beforeLink: undefined,
  failCopy: false
}))

vi.mock('node:fs', async () => {
  const actual = await vi.importActual<typeof NodeFs>('node:fs')
  const guarded = Object.fromEntries(
    Object.entries(actual).map(([name, value]) => [
      name,
      typeof value === 'function' && name.endsWith('Sync')
        ? (...args: unknown[]) => {
            if (injection.noSync) {
              throw new Error(`Unexpected synchronous filesystem call: ${name}`)
            }
            // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: value was narrowed by typeof value === 'function' and is a synchronous node:fs export.
            return (value as (...callArgs: unknown[]) => unknown)(...args)
          }
        : value
    ])
  )
  return guarded
})

vi.mock('node:fs/promises', async () => {
  const actual = await vi.importActual<typeof PromisesFs>('node:fs/promises')
  return {
    ...actual,
    link: async (...args: Parameters<typeof actual.link>) => {
      injection.beforeLink?.()
      return actual.link(...args)
    },
    copyFile: async (...args: Parameters<typeof actual.copyFile>) => {
      if (injection.failCopy) {
        throw Object.assign(new Error('injected copy permission error'), { code: 'EACCES' })
      }
      return actual.copyFile(...args)
    }
  }
})

let root = ''
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'tavro-profile-publication-'))
})
afterEach(() => {
  injection.noSync = false
  injection.beforeLink = undefined
  injection.failCopy = false
  rmSync(root, { recursive: true, force: true })
})

it('migrates real state and retained artifacts without synchronous filesystem calls', async () => {
  const directory = join(root, 'profiles', 'work-profile')
  mkdirSync(directory, { recursive: true })
  const legacy = join(directory, 'orca-data.json')
  writeFileSync(legacy, '{"preserved":true}')
  writeFileSync(`${legacy}.bak.0`, 'backup')
  writeFileSync(`${legacy}.sqlite-export.2.json`, 'export')
  injection.noSync = true
  try {
    await migrateLegacyProfileStateFileNamesAsync('work-profile', root)
  } finally {
    injection.noSync = false
  }

  expect(readFileSync(join(directory, 'tavro-data.json'), 'utf8')).toBe('{"preserved":true}')
  expect(readFileSync(join(directory, 'tavro-data.json.bak.0'), 'utf8')).toBe('backup')
  expect(readFileSync(join(directory, 'tavro-data.json.sqlite-export.2.json'), 'utf8')).toBe(
    'export'
  )
  expect(readFileSync(legacy, 'utf8')).toBe('{"preserved":true}')
})

it('never replaces a target created after copying and removes only its own temporary file', async () => {
  const source = join(root, 'old.json')
  const target = join(root, 'current.json')
  writeFileSync(source, 'old source')
  injection.beforeLink = () => writeFileSync(target, 'concurrent writer')

  await expect(runProfileMigration(publishProfileCopy(source, target))).rejects.toThrow(
    'exist with different contents'
  )

  expect(readFileSync(source, 'utf8')).toBe('old source')
  expect(readFileSync(target, 'utf8')).toBe('concurrent writer')
  expect(readdirSync(root).sort()).toEqual(['current.json', 'old.json'])
})

it('imports root state and recovery artifacts with no synchronous filesystem access', async () => {
  const legacy = join(root, 'orca-data.json')
  writeFileSync(legacy, '{"root":true}')
  writeFileSync(`${legacy}.bak.0`, 'root backup')
  writeFileSync(`${legacy}.sqlite-export.2.json`, 'root export')
  injection.noSync = true
  try {
    await prepareLegacyProfileState(root, 'local-default')
  } finally {
    injection.noSync = false
  }
  const current = join(root, 'profiles', 'local-default', 'tavro-data.json')
  expect(readFileSync(current, 'utf8')).toBe('{"root":true}')
  expect(readFileSync(`${current}.bak.0`, 'utf8')).toBe('root backup')
  expect(readFileSync(`${current}.sqlite-export.2.json`, 'utf8')).toBe('root export')
  expect(readFileSync(legacy, 'utf8')).toBe('{"root":true}')
})

it('surfaces copy permission errors without publishing completion or deleting the source', async () => {
  const directory = join(root, 'profiles', 'work-profile')
  mkdirSync(directory, { recursive: true })
  const legacy = join(directory, 'orca-data.json')
  writeFileSync(legacy, 'source')
  injection.failCopy = true

  await expect(migrateLegacyProfileStateFileNamesAsync('work-profile', root)).rejects.toThrow(
    'injected copy permission error'
  )

  expect(readFileSync(legacy, 'utf8')).toBe('source')
  expect(readdirSync(directory)).toEqual(['orca-data.json'])
})
