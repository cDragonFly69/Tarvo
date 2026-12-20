import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { installFakeAppEnvironment } from '../../../../../config/scripts/test-runtime/environment/vitest-host-ports-setup'
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync
} from 'node:fs'
import { join } from 'node:path'
import type { Store } from '../../../persistence/loading-store/store'
import { getSystemCodexHomePath } from './codex-home-paths'
import {
  prepareTavroIsolatedCodexHomeForLaunch,
  resolveTavroIsolatedCodexHomePath
} from './codex-isolated-home'
import { prepareLegacySharedCodexSessionResume } from '../../history/resume/codex-legacy-session-resume'
import {
  createCodexAuthJson,
  createStore,
  setupRuntimeHomeTest,
  teardownRuntimeHomeTest,
  testState,
  writePaneRegistry
} from '../../../codex-accounts/runtime-home/runtime-home-service-test-harness'
import { createSettings } from '../../../codex-accounts/runtime-home/runtime-home-settings-test-fixtures'

vi.mock('electron', () => ({
  app: {
    getPath: () => testState.userDataDir
  }
}))
beforeEach(() => installFakeAppEnvironment({ getPath: () => testState.userDataDir }))

vi.mock(import('node:os'), async (importOriginal) => {
  const actual = await importOriginal()
  return {
    ...actual,
    homedir: () => testState.fakeHomeDir
  }
})

function isolatedHome(): string {
  return join(testState.userDataDir, 'codex-home')
}

function seedSystemHome(): { auth: string; config: string; version: string } {
  const systemHome = getSystemCodexHomePath()
  mkdirSync(join(systemHome, 'skills', 'demo'), { recursive: true })
  writeFileSync(join(systemHome, 'skills', 'demo', 'SKILL.md'), '# demo skill\n')
  mkdirSync(join(systemHome, 'sessions', '2026', '12', '16'), { recursive: true })
  writeFileSync(
    join(systemHome, 'sessions', '2026', '12', '16', 'rollout-old.jsonl'),
    '{"legacy":true}\n'
  )
  writeFileSync(join(systemHome, 'history.jsonl'), '{"legacy":true}\n')
  writeFileSync(join(systemHome, 'state_5.sqlite'), 'legacy sqlite')
  const auth = createCodexAuthJson('system@example.com', 'acct-system', 'refresh-1', 1_000)
  const config = 'model = "gpt-5.4"\n'
  const version = '{"latest":"0.180.0"}\n'
  writeFileSync(join(systemHome, 'auth.json'), auth)
  writeFileSync(join(systemHome, 'config.toml'), config)
  writeFileSync(join(systemHome, 'version.json'), version)
  writeFileSync(join(systemHome, 'AGENTS.md'), '# Global instructions\n')
  return { auth, config, version }
}

describe('Tavro isolated system-default CODEX_HOME', () => {
  beforeEach(() => {
    setupRuntimeHomeTest()
    writePaneRegistry({})
  })

  afterEach(() => {
    teardownRuntimeHomeTest()
  })

  it('routes system-default launches into an owner-only isolated home without sharing session files', async () => {
    const { auth, config, version } = seedSystemHome()
    const settings = createSettings({ realHomeRoutable: true })
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the runtime-home service reads only getSettings and updateSettings from the fake store.
    const store = createStore(settings) as unknown as Store
    const { CodexRuntimeHomeService } = await import('../../../codex-accounts/runtime-home-service')
    const service = new CodexRuntimeHomeService(store)
    const deferred: { runtimeHomePath: string; systemHomePath: string }[] = []

    const launchHome = await service.prepareForCodexLaunch(
      undefined,
      {},
      {
        deferConfigSync: (homes) => deferred.push(homes)
      }
    )

    expect(launchHome).toBe(isolatedHome())
    expect(service.resolveHostCodexHomePathForLaunchReadOnly()).toBe(isolatedHome())
    expect(service.getHostCodexHomePathsForSessionDiscovery()).toEqual(
      expect.arrayContaining([isolatedHome(), getSystemCodexHomePath()])
    )
    expect(deferred).toEqual([
      { runtimeHomePath: isolatedHome(), systemHomePath: getSystemCodexHomePath() }
    ])
    if (process.platform !== 'win32') {
      expect(statSync(isolatedHome()).mode & 0o777).toBe(0o700)
    }
    expect(readFileSync(join(isolatedHome(), 'auth.json'), 'utf8')).toBe(auth)
    expect(readFileSync(join(isolatedHome(), 'config.toml'), 'utf8')).toBe(config)
    expect(readFileSync(join(isolatedHome(), 'version.json'), 'utf8')).toBe(version)
    expect(readFileSync(join(isolatedHome(), 'AGENTS.md'), 'utf8')).toBe('# Global instructions\n')
    expect(readFileSync(join(isolatedHome(), 'skills', 'demo', 'SKILL.md'), 'utf8')).toBe(
      '# demo skill\n'
    )
    expect(existsSync(join(isolatedHome(), 'sessions'))).toBe(false)
    expect(existsSync(join(isolatedHome(), 'history.jsonl'))).toBe(false)
    expect(existsSync(join(isolatedHome(), 'state_5.sqlite'))).toBe(false)
    expect(
      readFileSync(
        join(getSystemCodexHomePath(), 'sessions', '2026', '12', '16', 'rollout-old.jsonl'),
        'utf8'
      )
    ).toBe('{"legacy":true}\n')
  })

  it('propagates a valid isolated token refresh back to ~/.codex but never corrupts its auth.json', async () => {
    const { auth } = seedSystemHome()
    await prepareTavroIsolatedCodexHomeForLaunch()
    expect(readFileSync(join(isolatedHome(), 'auth.json'), 'utf8')).toBe(auth)

    const refreshed = createCodexAuthJson('system@example.com', 'acct-system', 'refresh-2', 2_000)
    writeFileSync(join(isolatedHome(), 'auth.json'), refreshed)
    await prepareTavroIsolatedCodexHomeForLaunch()
    expect(readFileSync(join(getSystemCodexHomePath(), 'auth.json'), 'utf8')).toBe(refreshed)
    expect(readFileSync(join(isolatedHome(), 'auth.json'), 'utf8')).toBe(refreshed)

    writeFileSync(join(isolatedHome(), 'auth.json'), '{not valid json')
    await prepareTavroIsolatedCodexHomeForLaunch()
    expect(readFileSync(join(getSystemCodexHomePath(), 'auth.json'), 'utf8')).toBe(refreshed)
    expect(readFileSync(join(isolatedHome(), 'auth.json'), 'utf8')).toBe(refreshed)
  })

  it('clears isolated auth after ~/.codex logout and restores it on the next login', async () => {
    seedSystemHome()
    await prepareTavroIsolatedCodexHomeForLaunch()
    expect(existsSync(join(isolatedHome(), 'auth.json'))).toBe(true)

    rmSync(join(getSystemCodexHomePath(), 'auth.json'), { force: true })
    await prepareTavroIsolatedCodexHomeForLaunch()
    expect(existsSync(join(isolatedHome(), 'auth.json'))).toBe(false)

    const relogin = createCodexAuthJson('system@example.com', 'acct-system', 'refresh-3', 3_000)
    writeFileSync(join(getSystemCodexHomePath(), 'auth.json'), relogin)
    await prepareTavroIsolatedCodexHomeForLaunch()
    expect(readFileSync(join(isolatedHome(), 'auth.json'), 'utf8')).toBe(relogin)
  })

  it('uses options.sourceCodexHome for shared files and resources', async () => {
    seedSystemHome()
    const sourceHome = join(testState.userDataDir, 'alternate-codex')
    mkdirSync(join(sourceHome, 'skills', 'alt'), { recursive: true })
    writeFileSync(join(sourceHome, 'skills', 'alt', 'SKILL.md'), '# alt skill\n')
    const altAuth = createCodexAuthJson('alt@example.com', 'acct-alt', 'alt-refresh', 5_000)
    writeFileSync(join(sourceHome, 'auth.json'), altAuth)
    writeFileSync(join(sourceHome, 'config.toml'), 'model = "alt-model"\n')
    writeFileSync(join(sourceHome, 'AGENTS.md'), '# Alt instructions\n')

    await prepareTavroIsolatedCodexHomeForLaunch({ sourceCodexHome: sourceHome })

    expect(readFileSync(join(isolatedHome(), 'auth.json'), 'utf8')).toBe(altAuth)
    expect(readFileSync(join(isolatedHome(), 'config.toml'), 'utf8')).toBe('model = "alt-model"\n')
    expect(readFileSync(join(isolatedHome(), 'AGENTS.md'), 'utf8')).toBe('# Alt instructions\n')
    expect(readFileSync(join(isolatedHome(), 'skills', 'alt', 'SKILL.md'), 'utf8')).toBe(
      '# alt skill\n'
    )
    expect(existsSync(join(isolatedHome(), 'skills', 'demo'))).toBe(false)
  })

  it('removes forbidden session symlinks and refuses to follow a symlinked auth target', async () => {
    const { auth } = seedSystemHome()
    const home = isolatedHome()
    mkdirSync(home, { recursive: true })
    mkdirSync(join(getSystemCodexHomePath(), 'sessions', '2026', '12', '16'), { recursive: true })
    symlinkSync(
      join(getSystemCodexHomePath(), 'sessions'),
      join(home, 'sessions'),
      process.platform === 'win32' ? 'junction' : 'dir'
    )
    symlinkSync(join(getSystemCodexHomePath(), 'history.jsonl'), join(home, 'history.jsonl'))
    symlinkSync(join(getSystemCodexHomePath(), 'auth.json'), join(home, 'auth.json'))

    await prepareTavroIsolatedCodexHomeForLaunch()

    expect(() => lstatSync(join(home, 'sessions'))).toThrow()
    expect(() => lstatSync(join(home, 'history.jsonl'))).toThrow()
    expect(lstatSync(join(home, 'auth.json')).isSymbolicLink()).toBe(false)
    expect(readFileSync(join(home, 'auth.json'), 'utf8')).toBe(auth)
  })

  it('refuses a symlinked isolated home path', async () => {
    const target = join(testState.userDataDir, 'elsewhere')
    mkdirSync(target, { recursive: true })
    symlinkSync(target, isolatedHome(), process.platform === 'win32' ? 'junction' : 'dir')
    expect(resolveTavroIsolatedCodexHomePath()).toBe(isolatedHome())
    await expect(prepareTavroIsolatedCodexHomeForLaunch()).rejects.toThrow(/symbolic link/i)
  })

  it('copies a legacy ~/.codex rollout into the isolated home before resume without hardlinking it', async () => {
    seedSystemHome()
    const sourceHome = getSystemCodexHomePath()
    const relativePath = join('2026', '12', '16', 'rollout-legacy-resume.jsonl')
    const sourcePath = join(sourceHome, 'sessions', relativePath)
    mkdirSync(join(sourceHome, 'sessions', '2026', '12', '16'), { recursive: true })
    writeFileSync(sourcePath, '{"legacy":true}\n')

    const result = await prepareLegacySharedCodexSessionResume(
      {
        agent: 'codex',
        filePath: sourcePath,
        codexHome: null,
        executionHostId: 'local'
      },
      {
        isHostSystemDefaultRealHomeSelected: () => true,
        systemCodexHomePath: sourceHome
      }
    )

    expect(result).toEqual({
      useRealCodexHome: false,
      substituteCodexHome: isolatedHome()
    })
    const targetPath = join(isolatedHome(), 'sessions', relativePath)
    expect(readFileSync(targetPath, 'utf8')).toBe('{"legacy":true}\n')
    expect(readFileSync(sourcePath, 'utf8')).toBe('{"legacy":true}\n')
    expect(statSync(targetPath).ino).not.toBe(statSync(sourcePath).ino)

    const withoutIsolation = await prepareLegacySharedCodexSessionResume(
      {
        agent: 'codex',
        filePath: sourcePath,
        codexHome: null,
        executionHostId: 'local'
      },
      {
        isHostSystemDefaultRealHomeSelected: () => false,
        systemCodexHomePath: sourceHome
      }
    )
    expect(withoutIsolation).toEqual({ useRealCodexHome: false })
  })
})

// Keep filesystem cleanup deterministic if a test throws between setup and teardown.
afterEach(() => {
  rmSync(join(testState.fakeHomeDir, '.codex'), { recursive: true, force: true })
})
vi.mock('../../trust/project-trust/codex-project-trust-worker-spawn', async () => ({
  spawnCodexProjectTrustWorker: (
    await import('../../trust/project-trust/codex-project-trust-worker.test-fixture')
  ).codexProjectTrustTestWorker.factory
}))
