import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  getActiveProfileStateLocation,
  resolveProfileStateReadLocation
} from './profile-state-active-location'
import { readAgentHookSettingsFromProfileState } from './profile-state-offline-settings'
import {
  getProfileStateExports,
  rollbackProfileState
} from '../recovery/profile-state-recovery-command'
import { acquireProfileStateMaintenance } from '../access/profile-state-access'

let root = ''
let directory = ''
const profileId = 'legacy-profile'

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'tavro-read-only-profile-'))
  directory = join(root, 'profiles', profileId)
  mkdirSync(directory, { recursive: true })
  writeFileSync(
    join(root, 'tavro-profile-index.json'),
    JSON.stringify({ activeProfileId: profileId, profiles: [{ id: profileId }] })
  )
})

afterEach(() => rmSync(root, { recursive: true, force: true }))

function readLocation() {
  const location = getActiveProfileStateLocation(root)
  if (!location) {
    throw new Error('Expected the fixture profile')
  }
  return resolveProfileStateReadLocation(location, root)
}

describe('read-only legacy profile discovery', () => {
  it('reads old hook settings without creating canonical state', () => {
    const legacy = join(directory, 'orca-data.json')
    const raw = '{"settings":{"agentStatusHooksEnabled":false,"disabledTuiAgents":[]}}'
    writeFileSync(legacy, raw)

    expect(readAgentHookSettingsFromProfileState(readLocation())).toEqual({
      agentStatusHooksEnabled: false,
      disabledTuiAgents: []
    })
    expect(readdirSync(directory)).toEqual(['orca-data.json'])
    expect(readFileSync(legacy, 'utf8')).toBe(raw)
  })

  it.each(['tavro-data.json', 'orca-data.json'])(
    'keeps recovery evidence under %s authoritative while reading the other name',
    (evidenceName) => {
      const source = evidenceName === 'tavro-data.json' ? 'orca-data.json' : 'tavro-data.json'
      writeFileSync(join(directory, source), '{"settings":{}}')
      const retained = join(directory, `${evidenceName}.sqlite-export.2.json`)
      writeFileSync(retained, '{"settings":{"agentStatusHooksEnabled":false}}')
      const before = readdirSync(directory).sort()

      expect(() => readAgentHookSettingsFromProfileState(readLocation())).toThrow(
        'retained backup or JSON export'
      )
      expect(getProfileStateExports(root).exportPaths).toEqual([retained])
      expect(readdirSync(directory).sort()).toEqual(before)
    }
  )

  it('rejects missing primary state with only legacy backups instead of returning default hooks', () => {
    writeFileSync(join(directory, 'orca-data.json.bak.0'), '{"settings":{}}')

    expect(() => readAgentHookSettingsFromProfileState(readLocation())).toThrow('backups remain')
    expect(readdirSync(directory)).toEqual(['orca-data.json.bak.0'])
  })

  it('lists old exports without migration and rejects conflicting copies', () => {
    const legacy = join(directory, 'orca-data.json.sqlite-export.4.json')
    const current = join(directory, 'tavro-data.json.sqlite-export.4.json')
    writeFileSync(legacy, '{"revision":4}')
    writeFileSync(join(directory, 'tavro-data.json.sqlite-export.2.json'), '{"revision":2}')

    expect(getProfileStateExports(root).exportPaths).toEqual([
      legacy,
      join(directory, 'tavro-data.json.sqlite-export.2.json')
    ])
    writeFileSync(current, '{"revision":4}')
    expect(getProfileStateExports(root).exportPaths).toEqual([
      current,
      join(directory, 'tavro-data.json.sqlite-export.2.json')
    ])
    writeFileSync(current, '{"revision":"different"}')
    expect(() => getProfileStateExports(root)).toThrow('exist with different contents')
    expect(readFileSync(legacy, 'utf8')).toBe('{"revision":4}')
    expect(readFileSync(current, 'utf8')).toBe('{"revision":"different"}')
  })

  it('requires a live maintenance owner before copying legacy files for rollback', () => {
    writeFileSync(join(directory, 'orca-data.json'), '{"settings":{}}')
    const maintenance = acquireProfileStateMaintenance(root)
    maintenance.release()

    expect(() => rollbackProfileState(root, { kind: 'json', revision: 1 }, maintenance)).toThrow()
    expect(readdirSync(directory)).toEqual(['orca-data.json'])
  })

  it('restores a legacy export into the canonical path under maintenance and preserves its source', () => {
    const legacy = join(directory, 'orca-data.json')
    const retained = `${legacy}.sqlite-export.3.json`
    const original = '{"settings":{"agentStatusHooksEnabled":true}}'
    const restored = '{"settings":{"agentStatusHooksEnabled":false},"extension":{"kept":true}}'
    writeFileSync(legacy, original)
    writeFileSync(retained, restored)
    expect(getProfileStateExports(root).exportPaths).toEqual([retained])
    const maintenance = acquireProfileStateMaintenance(root)
    try {
      const result = rollbackProfileState(root, { kind: 'json', revision: 3 }, maintenance)
      expect(result.restoredPath).toBe(join(directory, 'tavro-data.json'))
      expect(readFileSync(result.restoredPath, 'utf8')).toBe(restored)
      expect(readFileSync(join(result.quarantineDirectory, 'tavro-data.json'), 'utf8')).toBe(
        original
      )
      expect(getProfileStateExports(root).exportPaths).toEqual([])
    } finally {
      maintenance.release()
    }
    expect(readFileSync(legacy, 'utf8')).toBe(original)
    expect(readFileSync(retained, 'utf8')).toBe(restored)
    expect(readAgentHookSettingsFromProfileState(readLocation()).agentStatusHooksEnabled).toBe(
      false
    )
  })

  it('uses the backup index without repairing it during location lookup', () => {
    const primary = join(root, 'tavro-profile-index.json')
    const backup = readFileSync(primary, 'utf8')
    writeFileSync(`${primary}.bak`, backup)
    writeFileSync(primary, '{broken')

    expect(getActiveProfileStateLocation(root)?.profileId).toBe(profileId)
    expect(readFileSync(primary, 'utf8')).toBe('{broken')
    expect(readFileSync(`${primary}.bak`, 'utf8')).toBe(backup)
    rmSync(`${primary}.bak`)
    expect(() => getActiveProfileStateLocation(root)).toThrow('Could not resolve')
    rmSync(primary)
    expect(getActiveProfileStateLocation(root)).toBeUndefined()
  })

  it('honors migration completion and database authority without reviving archived JSON', () => {
    const current = join(directory, 'tavro-data.json')
    writeFileSync(
      join(directory, 'orca-data.json'),
      '{"settings":{"agentStatusHooksEnabled":false}}'
    )
    writeFileSync(join(directory, 'profile-state.db.authority'), 'sqlite\n')
    expect(readLocation().dataFile).toBe(current)
    expect(() => readAgentHookSettingsFromProfileState(readLocation())).toThrow(
      'retained backup or JSON export'
    )
    rmSync(join(directory, 'profile-state.db.authority'))
    writeFileSync(current, '{"settings":{"agentStatusHooksEnabled":true}}')
    writeFileSync(`${current}.name-migrated`, '1\n')

    expect(readAgentHookSettingsFromProfileState(readLocation()).agentStatusHooksEnabled).toBe(true)
    expect(readFileSync(join(directory, 'orca-data.json'), 'utf8')).toContain('false')
  })
})
