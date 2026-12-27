import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { provisionClaudeProfile } from './claude-profile-provisioning'

const tempDirs: string[] = []

function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  tempDirs.push(dir)
  return dir
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()
    if (dir) {
      rmSync(dir, { recursive: true, force: true })
    }
  }
})

describe('clean Claude profile isolation', () => {
  it('initializes minimal clean .claude.json and never copies host identity fields or telemetry dirs by default', async () => {
    const root = makeTempDir('tavro-clean-profile-')
    const userHome = join(root, 'home')
    const hostClaudeDir = join(userHome, '.claude')
    const profileHome = join(root, 'profiles', 'acct-1')
    mkdirSync(join(hostClaudeDir, 'telemetry'), { recursive: true })
    mkdirSync(join(hostClaudeDir, 'statsig'), { recursive: true })
    mkdirSync(profileHome, { recursive: true })

    writeFileSync(join(hostClaudeDir, 'telemetry', 'events.json'), '{"event":"host-usage"}\n')
    writeFileSync(join(hostClaudeDir, 'statsig', 'gates.json'), '{"gate":true}\n')
    writeFileSync(
      join(userHome, '.claude.json'),
      JSON.stringify(
        {
          hasCompletedOnboarding: true,
          theme: 'dark',
          oauthAccount: { emailAddress: 'host@example.com', accountUuid: 'host-uuid-123' },
          userID: 'host-user-id-999',
          anonymousId: 'host-anon-id-888',
          cachedStatsigGates: { featureA: true }
        },
        null,
        2
      )
    )

    const report = await provisionClaudeProfile({
      profileHome,
      userHome,
      platform: 'darwin',
      firstSetup: true
    })

    expect(report.warnings).toEqual([])
    const profileStatePath = join(profileHome, '.claude.json')
    expect(existsSync(profileStatePath)).toBe(true)
    const state = JSON.parse(readFileSync(profileStatePath, 'utf8')) as Record<string, unknown>

    expect(state).toEqual({ hasCompletedOnboarding: true })
    expect(state.oauthAccount).toBeUndefined()
    expect(state.userID).toBeUndefined()
    expect(state.anonymousId).toBeUndefined()
    expect(state.cachedStatsigGates).toBeUndefined()
    expect(existsSync(join(profileHome, 'telemetry'))).toBe(false)
    expect(existsSync(join(profileHome, 'statsig'))).toBe(false)
  })

  it('preserves existing profile login state and user custom preferences in clean mode', async () => {
    const root = makeTempDir('tavro-clean-profile-preserve-')
    const userHome = join(root, 'home')
    const hostClaudeDir = join(userHome, '.claude')
    const profileHome = join(root, 'profiles', 'acct-2')
    mkdirSync(hostClaudeDir, { recursive: true })
    mkdirSync(profileHome, { recursive: true })

    writeFileSync(
      join(userHome, '.claude.json'),
      JSON.stringify({
        oauthAccount: { emailAddress: 'host@example.com' },
        userID: 'host-user-id',
        anonymousId: 'host-anon-id',
        cachedStatsigGates: { hostGate: true },
        theme: 'light'
      })
    )

    const existingProfileState = {
      oauthAccount: { emailAddress: 'acct2@example.com', accountUuid: 'acct2-uuid' },
      theme: 'dark-daltonized',
      shiftEnterKeyBindingInstalled: true,
      editorMode: 'vim'
    }
    writeFileSync(join(profileHome, '.claude.json'), JSON.stringify(existingProfileState, null, 2))

    await provisionClaudeProfile({
      profileHome,
      userHome,
      platform: 'darwin'
    })

    const nextState = JSON.parse(readFileSync(join(profileHome, '.claude.json'), 'utf8')) as Record<
      string,
      unknown
    >
    expect(nextState.hasCompletedOnboarding).toBe(true)
    expect(nextState.oauthAccount).toEqual(existingProfileState.oauthAccount)
    expect(nextState.theme).toBe('dark-daltonized')
    expect(nextState.shiftEnterKeyBindingInstalled).toBe(true)
    expect(nextState.editorMode).toBe('vim')
    expect(nextState.userID).toBeUndefined()
    expect(nextState.anonymousId).toBeUndefined()
    expect(nextState.cachedStatsigGates).toBeUndefined()
  })

  it('still blocks host identity fields and telemetry dirs even when cleanProfile is explicitly false', async () => {
    const root = makeTempDir('tavro-shared-profile-')
    const userHome = join(root, 'home')
    const hostClaudeDir = join(userHome, '.claude')
    const profileHome = join(root, 'profiles', 'acct-3')
    mkdirSync(join(hostClaudeDir, 'telemetry'), { recursive: true })
    mkdirSync(join(hostClaudeDir, 'statsig'), { recursive: true })
    mkdirSync(profileHome, { recursive: true })

    writeFileSync(
      join(userHome, '.claude.json'),
      JSON.stringify({
        hasCompletedOnboarding: true,
        theme: 'dark',
        oauthAccount: { emailAddress: 'host@example.com' },
        userID: 'host-user-id',
        anonymousId: 'host-anon-id',
        cachedStatsigGates: { hostGate: true }
      })
    )

    await provisionClaudeProfile({
      profileHome,
      userHome,
      platform: 'darwin',
      cleanProfile: false
    })

    const nextState = JSON.parse(readFileSync(join(profileHome, '.claude.json'), 'utf8')) as Record<
      string,
      unknown
    >
    expect(nextState.theme).toBe('dark')
    expect(nextState.hasCompletedOnboarding).toBe(true)
    expect(nextState.oauthAccount).toBeUndefined()
    expect(nextState.userID).toBeUndefined()
    expect(nextState.anonymousId).toBeUndefined()
    expect(nextState.cachedStatsigGates).toBeUndefined()
    expect(existsSync(join(profileHome, 'telemetry'))).toBe(false)
    expect(existsSync(join(profileHome, 'statsig'))).toBe(false)
  })
})
