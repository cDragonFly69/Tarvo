import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { installFakeAppEnvironment } from '../../../../../config/scripts/test-runtime/environment/vitest-host-ports-setup'
import { existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Store } from '../../../persistence/loading-store/store'
import { getSystemCodexHomePath } from './codex-home-paths'
import {
  prepareTavroIsolatedCodexHomeForLaunch,
  resolveTavroIsolatedCodexHomePath
} from './codex-isolated-home'
import { subscriptionHomeForAccount } from '../../../cc-switch/cc-switch-subscription-home'
import { accountSource } from '../../../cc-switch/cc-switch-native-account'
import { agentModelCatalogFingerprint } from '../../../native-chat/agent-model-catalog/agent-model-catalog-fingerprint'
import { agentSessionAccountHome } from '../../../../shared/agent-session/lifecycle/accounts/agent-session-account-home'
import { CODEX_STRUCTURED_AGENT } from '../../structured/launch/codex-structured-agent-definition'
import { migrateLegacyCodexResumeIntoIsolatedHome } from '../../history/resume/codex-isolated-session-resume'
import { prepareLegacySharedCodexSessionResume } from '../../history/resume/codex-legacy-session-resume'
import { createCodexSessionResumeLaunchPreparation } from '../../history/resume/codex-session-resume-launch-preparation'
import { prepareCodexAiVaultSessionResume } from '../../history/resume/codex-ai-vault-session-resume'
import {
  createCodexAccountRecord,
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

function createRuntimeService(settingsOverrides?: Parameters<typeof createSettings>[0]) {
  const settings = createSettings({ realHomeRoutable: true, ...settingsOverrides })
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the runtime-home service reads only getSettings and updateSettings from the fake store.
  const store = createStore(settings) as unknown as Store
  return { settings, store }
}

describe('Codex isolation review hardening', () => {
  beforeEach(() => {
    setupRuntimeHomeTest()
    writePaneRegistry({})
    mkdirSync(getSystemCodexHomePath(), { recursive: true })
    writeFileSync(join(getSystemCodexHomePath(), 'config.toml'), 'model = "gpt-5.4"\n')
  })

  afterEach(() => {
    teardownRuntimeHomeTest()
  })

  it('routes CC Switch codex/system through the isolated home for prepared and catalog paths', async () => {
    const catalogHome = await subscriptionHomeForAccount('codex', 'system', {
      codexManagedAccounts: []
    })
    expect(catalogHome).toEqual({
      variable: 'CODEX_HOME',
      path: resolveTavroIsolatedCodexHomePath()
    })
    expect(catalogHome.path).toBe(isolatedHome())

    const preparedHome = await subscriptionHomeForAccount(
      'codex',
      'system',
      { codexManagedAccounts: [] },
      true
    )
    expect(preparedHome).toEqual({ variable: 'CODEX_HOME', path: isolatedHome() })
    expect(existsSync(isolatedHome())).toBe(true)
    expect(accountSource('codex', catalogHome.path, { codexManagedAccounts: [] }).providerId).toBe(
      'account:system'
    )
    expect(
      agentModelCatalogFingerprint({
        agent: 'codex',
        accountHome: catalogHome,
        wslDistro: null
      })
    ).toBe(
      agentModelCatalogFingerprint({
        agent: 'codex',
        accountHome: agentSessionAccountHome(CODEX_STRUCTURED_AGENT, preparedHome.path),
        wslDistro: null
      })
    )
  })

  it('never hijacks a managed account or WSL session into the system-default isolated home', async () => {
    const managedHome = join(testState.userDataDir, 'codex-accounts', 'account-1', 'home')
    const relativePath = join('2026', '05', '01', 'rollout-managed.jsonl')
    const managedRollout = join(managedHome, 'sessions', relativePath)
    mkdirSync(join(managedHome, 'sessions', '2026', '05', '01'), { recursive: true })
    writeFileSync(managedRollout, '{"managed":true}\n')

    const managedResult = await prepareLegacySharedCodexSessionResume(
      {
        agent: 'codex',
        filePath: managedRollout,
        codexHome: managedHome,
        executionHostId: 'local'
      },
      {
        isHostSystemDefaultRealHomeSelected: () => true,
        systemCodexHomePath: getSystemCodexHomePath()
      }
    )
    expect(managedResult).toEqual({ useRealCodexHome: false })
    expect(existsSync(join(isolatedHome(), 'sessions', relativePath))).toBe(false)

    const wslHome = '\\\\wsl.localhost\\Ubuntu\\home\\user\\.codex'
    const wslResult = await migrateLegacyCodexResumeIntoIsolatedHome(
      {
        agent: 'codex',
        filePath: managedRollout,
        codexHome: wslHome,
        executionHostId: 'local'
      },
      { systemCodexHomePath: getSystemCodexHomePath() }
    )
    expect(wslResult).toBeNull()
    expect(existsSync(join(isolatedHome(), 'sessions', relativePath))).toBe(false)
    expect(readFileSync(managedRollout, 'utf8')).toBe('{"managed":true}\n')
  })

  it('fails closed when legacy migration throws or cannot prepare the isolated home', async () => {
    const sourcePath = join(
      getSystemCodexHomePath(),
      'sessions',
      '2026',
      '05',
      '01',
      'rollout-legacy-fail.jsonl'
    )
    mkdirSync(join(getSystemCodexHomePath(), 'sessions', '2026', '05', '01'), {
      recursive: true
    })
    writeFileSync(sourcePath, '{"legacy":true}\n')
    const targetPath = join(
      isolatedHome(),
      'sessions',
      '2026',
      '05',
      '01',
      'rollout-legacy-fail.jsonl'
    )
    mkdirSync(join(isolatedHome(), 'sessions', '2026', '05', '01'), { recursive: true })
    symlinkSync(sourcePath, targetPath)

    const { settings, store } = createRuntimeService()
    const { CodexRuntimeHomeService } = await import('../../../codex-accounts/runtime-home-service')
    const service = new CodexRuntimeHomeService(store)
    const prep = createCodexSessionResumeLaunchPreparation({
      getRuntimeHome: () => service,
      getSettings: () => settings
    })
    await expect(
      prep.prepareCodexSessionResumeForLaunch({
        providerSession: { key: 'session_id', id: 'legacy-fail', transcriptPath: sourcePath },
        target: { runtime: 'host' }
      })
    ).rejects.toThrow(/symbolic link/i)

    await expect(
      prepareCodexAiVaultSessionResume(
        {
          agent: 'codex',
          codexHome: null,
          filePath: join(testState.userDataDir, 'unmapped-rollout.jsonl'),
          executionHostId: 'local'
        },
        {
          runtimeHome: service,
          systemCodexHomePath: getSystemCodexHomePath(),
          preparePinnedLaunchHome: async () => undefined
        }
      )
    ).rejects.toThrow(/isolated home/i)
    expect(readFileSync(sourcePath, 'utf8')).toBe('{"legacy":true}\n')
  })

  it('predicts the isolated home instead of null when a managed account home is untrusted', async () => {
    const { settings, store } = createRuntimeService({
      codexManagedAccounts: [],
      activeCodexManagedAccountId: null,
      activeCodexManagedAccountIdsByRuntime: { host: null, wsl: {} }
    })
    const { CodexRuntimeHomeService } = await import('../../../codex-accounts/runtime-home-service')
    const service = new CodexRuntimeHomeService(store)
    const untrustedHome = join(testState.userDataDir, 'codex-accounts', 'account-bad', 'home')
    const account = createCodexAccountRecord(
      'account-bad',
      'bad@example.com',
      'acct-bad',
      untrustedHome
    )
    settings.codexManagedAccounts = [account]
    settings.activeCodexManagedAccountId = account.id
    settings.activeCodexManagedAccountIdsByRuntime = { host: account.id, wsl: {} }

    expect(service.resolveHostCodexHomePathForLaunchReadOnly({})).toBe(isolatedHome())
    expect((await prepareTavroIsolatedCodexHomeForLaunch()).length).toBeGreaterThan(0)
  })
})
vi.mock('../../trust/project-trust/codex-project-trust-worker-spawn', async () => ({
  spawnCodexProjectTrustWorker: (
    await import('../../trust/project-trust/codex-project-trust-worker.test-fixture')
  ).codexProjectTrustTestWorker.factory
}))
