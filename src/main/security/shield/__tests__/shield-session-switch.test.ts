import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { shieldAccountHomeEnv } from '../shield-account-isolation'
import { PROVIDER_ALLOWED_ENV_KEYS, scrubShieldEnvironment } from '../shield-environment-scrubber'
import {
  bumpShieldIsolationGeneration,
  currentShieldIsolationGeneration,
  resetShieldIsolationGenerationForTests
} from '../shield-isolation-generation'
import { syncShieldVmCredentials } from '../vm/shield-vm-credential-sync'
import { releaseIdleChatsOnShieldModeChange } from '../../../native-chat/agent-session-wire/host/structured-agent-session-shield-switch'

describe('Shield Grok isolation and session environment switching', () => {
  const tempDirs: string[] = []

  afterEach(() => {
    resetShieldIsolationGenerationForTests()
    for (const dir of tempDirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('preserves Grok home and API env keys and maps GROK_HOME + XDG dirs to writable profile', () => {
    expect(PROVIDER_ALLOWED_ENV_KEYS.grok).toContain('GROK_HOME')
    expect(PROVIDER_ALLOWED_ENV_KEYS.grok).toContain('XAI_API_KEY')
    const homeEnv = shieldAccountHomeEnv('grok', '/tmp/shield-grok-profile')
    expect(homeEnv).toEqual({
      GROK_HOME: '/tmp/shield-grok-profile',
      XDG_CONFIG_HOME: '/tmp/shield-grok-profile',
      XDG_DATA_HOME: '/tmp/shield-grok-profile',
      XDG_CACHE_HOME: '/tmp/shield-grok-profile'
    })
    const scrubbed = scrubShieldEnvironment(
      {
        PATH: '/usr/bin',
        GROK_HOME: '/tmp/shield-grok-profile',
        XAI_API_KEY: 'xai-secret',
        AWS_SECRET_ACCESS_KEY: 'must-drop'
      },
      { provider: 'grok' }
    )
    expect(scrubbed.GROK_HOME).toBe('/tmp/shield-grok-profile')
    expect(scrubbed.XAI_API_KEY).toBe('xai-secret')
    expect(scrubbed.AWS_SECRET_ACCESS_KEY).toBeUndefined()
  })

  it('syncs Grok auth.json into both profile root and .grok subdirectory', async () => {
    const base = mkdtempSync(join(tmpdir(), 'tavro-grok-sync-'))
    tempDirs.push(base)
    const sourceHome = join(base, 'source')
    const profileDir = join(base, 'profile')
    mkdirSync(sourceHome, { recursive: true })
    mkdirSync(profileDir, { recursive: true })
    writeFileSync(join(sourceHome, 'auth.json'), '{"token":"grok-ok"}', 'utf8')

    const result = await syncShieldVmCredentials('grok', profileDir, { sourceHome })
    expect(result.copied.some((p) => p.endsWith('auth.json'))).toBe(true)
    expect(readFileSync(join(profileDir, 'auth.json'), 'utf8')).toBe('{"token":"grok-ok"}')
    expect(readFileSync(join(profileDir, '.grok', 'auth.json'), 'utf8')).toBe('{"token":"grok-ok"}')
  })

  it('syncs Antigravity credentials from managed sourceHome when provided', async () => {
    const base = mkdtempSync(join(tmpdir(), 'tavro-agy-sync-'))
    tempDirs.push(base)
    const sourceHome = join(base, 'antigravity-agy-chat')
    const profileDir = join(base, 'profile')
    mkdirSync(join(sourceHome, 'antigravity-cli'), { recursive: true })
    mkdirSync(profileDir, { recursive: true })
    writeFileSync(join(sourceHome, 'antigravity-cli', 'settings.json'), '{"model":"pro"}', 'utf8')
    writeFileSync(join(sourceHome, 'settings.json'), '{"auth":"managed"}', 'utf8')

    const result = await syncShieldVmCredentials('antigravity', profileDir, { sourceHome })
    expect(result.copied.some((p) => p.endsWith('settings.json'))).toBe(true)
    expect(
      readFileSync(join(profileDir, '.gemini', 'antigravity-cli', 'settings.json'), 'utf8')
    ).toBe('{"model":"pro"}')
    expect(readFileSync(join(profileDir, '.gemini', 'settings.json'), 'utf8')).toBe(
      '{"auth":"managed"}'
    )
  })

  it('recycles idle sessions and defers busy sessions when isolation mode changes', async () => {
    const gen1 = currentShieldIsolationGeneration()
    const gen2 = bumpShieldIsolationGeneration()
    expect(gen2).toBe(gen1 + 1)

    const releaseOffShieldMode = vi.fn(async (id: string) => {
      if (id === 'idle-1') {
        return 'recycled' as const
      }
      if (id === 'busy-1') {
        return 'deferred' as const
      }
      return 'unchanged' as const
    })

    const summary = await releaseIdleChatsOnShieldModeChange(
      {
        loadedSessionIds: () => ['idle-1', 'busy-1', 'fresh-1'],
        releaseOffShieldMode
      },
      () => currentShieldIsolationGeneration() === gen2
    )

    expect(releaseOffShieldMode).toHaveBeenCalledTimes(3)
    expect(summary).toEqual({ recycledCount: 1, deferredCount: 1 })
  })
})
