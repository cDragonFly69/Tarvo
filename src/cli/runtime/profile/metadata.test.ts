import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { getLegacyRuntimeMetadataPaths } from '../../../shared/remote-runtime/bootstrap/runtime-bootstrap'
import { getDefaultUserDataPath, getPlatformUserDataPath, readMetadata } from './metadata'

const temporaryRoots: string[] = []

function createUserDataPath(): string {
  const path = mkdtempSync(join(tmpdir(), 'tavro-cli-metadata-'))
  temporaryRoots.push(path)
  return path
}

afterEach(() => {
  vi.unstubAllEnvs()
  for (const root of temporaryRoots.splice(0)) {
    rmSync(root, { recursive: true, force: true })
  }
})

describe('Tavro CLI profile identity', () => {
  it('uses Tavro directories on each platform', () => {
    vi.stubEnv('APPDATA', 'C:/Users/test/AppData/Roaming')
    vi.stubEnv('XDG_CONFIG_HOME', '/home/test/.config')

    expect(getPlatformUserDataPath('darwin', '/Users/test')).toBe(
      '/Users/test/Library/Application Support/Tavro'
    )
    expect(getPlatformUserDataPath('win32', '/Users/test')).toBe(
      'C:/Users/test/AppData/Roaming/Tavro'
    )
    expect(getPlatformUserDataPath('linux', '/home/test')).toBe('/home/test/.config/Tavro')
  })

  it("follows Tavro's own override and ignores the one an Orca shell carries", () => {
    vi.stubEnv('TAVRO_USER_DATA_PATH', '')
    vi.stubEnv('ORCA_USER_DATA_PATH', '/orca/profile')
    expect(getDefaultUserDataPath('darwin', '/Users/test')).toBe(
      '/Users/test/Library/Application Support/Tavro'
    )

    vi.stubEnv('TAVRO_USER_DATA_PATH', '/explicit/tavro')
    expect(getDefaultUserDataPath('darwin', '/Users/test')).toBe('/explicit/tavro')
  })

  it('reads old runtime metadata filenames under an explicitly selected profile', () => {
    const userDataPath = createUserDataPath()
    const [legacyPath] = getLegacyRuntimeMetadataPaths(userDataPath)
    if (!legacyPath) {
      throw new Error('Expected a legacy metadata filename')
    }
    writeFileSync(
      legacyPath,
      JSON.stringify({
        runtimeId: 'runtime-old',
        pid: 7,
        transports: [{ kind: 'unix', endpoint: '/tmp/old.sock' }],
        authToken: 'old-token',
        startedAt: 1
      })
    )

    expect(readMetadata(userDataPath).runtimeId).toBe('runtime-old')
  })
})
