import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { serveProfileHasSshTargets } from './serve-profile-ssh-targets'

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

    expect(() => serveProfileHasSshTargets(userDataPath)).toThrow(
      'exist with different contents'
    )
  })
})
