import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { serveProfileHasSshTargets } from './serve-profile-ssh-targets'
import { getActiveProfileStateLocation } from '../../persistence/profile-state/offline-access/profile-state-active-location'

let userDataPath = ''

describe('serve profile SSH target lookup', () => {
  beforeEach(() => {
    userDataPath = mkdtempSync(join(tmpdir(), 'tavro-serve-profile-'))
  })

  afterEach(() => {
    rmSync(userDataPath, { recursive: true, force: true })
  })

  it.each(['tavro-data.json', 'orca-data.json'])(
    'reads root state from %s before a profile index exists',
    (fileName) => {
      writeFileSync(join(userDataPath, fileName), JSON.stringify({ sshTargets: [{ id: 'host' }] }))

      expect(serveProfileHasSshTargets(userDataPath)).toBe(true)
    }
  )

  it('rejects diverged Tavro and legacy root data instead of choosing either copy', () => {
    writeFileSync(join(userDataPath, 'tavro-data.json'), JSON.stringify({ sshTargets: [] }))
    writeFileSync(
      join(userDataPath, 'orca-data.json'),
      JSON.stringify({ sshTargets: [{ id: 'host' }] })
    )

    expect(() => serveProfileHasSshTargets(userDataPath)).toThrow('exist with different contents')
  })

  it('discovers and reads an indexed legacy profile without migrating any files', () => {
    const profileId = 'work-profile'
    const profileDirectory = join(userDataPath, 'profiles', profileId)
    mkdirSync(profileDirectory, { recursive: true })
    writeFileSync(
      join(userDataPath, 'tavro-profile-index.json'),
      JSON.stringify({ activeProfileId: profileId, profiles: [{ id: profileId }] })
    )
    const legacy = join(profileDirectory, 'orca-data.json')
    const contents = JSON.stringify({ sshTargets: [{ id: 'host' }] })
    writeFileSync(legacy, contents)
    writeFileSync(`${legacy}.bak.0`, 'backup')
    writeFileSync(`${legacy}.sqlite-export.2.json`, 'retained export')
    const entries = readdirSync(profileDirectory).sort()

    expect(getActiveProfileStateLocation(userDataPath)).toEqual({
      profileId,
      dataFile: join(profileDirectory, 'tavro-data.json'),
      databaseFile: join(profileDirectory, 'profile-state.db')
    })
    expect(readdirSync(profileDirectory).sort()).toEqual(entries)
    expect(serveProfileHasSshTargets(userDataPath)).toBe(true)
    expect(readdirSync(profileDirectory).sort()).toEqual(entries)
    expect(readFileSync(legacy, 'utf8')).toBe(contents)
    expect(readFileSync(`${legacy}.bak.0`, 'utf8')).toBe('backup')
    expect(readFileSync(`${legacy}.sqlite-export.2.json`, 'utf8')).toBe('retained export')
  })
})
