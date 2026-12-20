import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import type * as Os from 'node:os'
import { join } from 'node:path'
import { parse } from 'smol-toml'
import { installFakeAppEnvironment } from '../../../../config/scripts/test-runtime/environment/vitest-host-ports-setup'
import { CodexAccountRegistration } from './codex-account-registration'
import { CodexManagedHomePath } from '../managed-homes/codex-managed-home-path'
import { CodexManagedHomeLifecycle } from '../managed-homes/codex-managed-home-lifecycle'
import { CodexConfigMirror } from '../managed-homes/codex-config-mirror'
import { CodexAccountIdentity } from '../credentials/codex-account-identity'
import { createCodexAccountSettings } from './codex-account-settings-fixture'
import { createCodexAuthJson } from '../runtime-home/runtime-home-service-test-harness'
import type { CodexRateLimitAccountsState } from '../../../shared/agent-accounts/managed-account-types'
import { createEmptyRateLimitState } from '../../../shared/agent-usage/rate-limits/rate-limit-state-factory'

const { isolated } = vi.hoisted(() => ({ isolated: { home: '' } }))
vi.mock('node:os', async (original) => ({
  ...(await original<typeof Os>()),
  homedir: () => isolated.home
}))

const systemConfig =
  'model_provider="custom"\nforced_login_method="api"\ncli_auth_credentials_store="keyring"\n[model_providers.custom]\nbase_url="https://fixture.invalid/v1"\nwire_api="responses"\n'
const systemAuth = '{"OPENAI_API_KEY":"synthetic-system-key"}\n'
let root: string
let profile: string
let system: string

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'codex-account-login-'))
  isolated.home = join(root, 'user')
  profile = join(root, 'profile')
  system = join(isolated.home, '.codex')
  mkdirSync(system, { recursive: true })
  mkdirSync(profile)
  installFakeAppEnvironment({ getPath: () => profile })
  writeFileSync(join(system, 'config.toml'), systemConfig)
  writeFileSync(join(system, 'auth.json'), systemAuth)
})

afterEach(() => rmSync(root, { recursive: true, force: true }))

function registration(login: (home: string) => Promise<void>) {
  let settings = createCodexAccountSettings(isolated.home)
  const store = { getSettings: () => settings }
  const paths = new CodexManagedHomePath()
  const identity = new CodexAccountIdentity((home, id) => paths.assert(home, id))
  const snapshot = async (): Promise<CodexRateLimitAccountsState> => ({
    accounts: settings.codexManagedAccounts,
    activeAccountId: settings.activeCodexManagedAccountId,
    activeAccountIdsByRuntime: settings.activeCodexManagedAccountIdsByRuntime,
    systemDefault: await identity.resolveSystemDefault('custom')
  })
  return {
    store,
    service: new CodexAccountRegistration({
      store,
      rateLimits: { refreshForCodexAccountChange: async () => createEmptyRateLimitState() },
      runtimeHome: { clearLastWrittenAuthJson: () => {}, syncForCurrentSelection: () => {} },
      selection: {
        requireAccount: (id) => {
          const account = settings.codexManagedAccounts.find((row) => row.id === id)
          if (!account) {
            throw new Error('Missing fixture account')
          }
          return account
        },
        saveSettings: (patch) => {
          settings = { ...settings, ...patch }
        },
        snapshot
      },
      configMirror: new CodexConfigMirror(store, (home, id) => paths.assert(home, id)),
      managedHomePaths: paths,
      managedHomes: new CodexManagedHomeLifecycle(paths),
      readIdentityFromHome: (home, id) => identity.readFromHome(home, id),
      login
    })
  }
}

function expectSystemUnchanged(): void {
  expect(readFileSync(join(system, 'config.toml'), 'utf8')).toBe(systemConfig)
  expect(readFileSync(join(system, 'auth.json'), 'utf8')).toBe(systemAuth)
}

test('adds an independent OAuth identity while the system keeps its custom API provider and credentials', async () => {
  const auth = createCodexAuthJson('new@example.test', 'new-account', 'synthetic-refresh')
  const { service, store } = registration(async (home) => {
    expect(home).not.toBe(system)
    writeFileSync(join(home, 'auth.json'), auth)
  })
  const state = await service.add({ runtime: 'host' })
  expect(state.accounts).toHaveLength(1)
  expect(state.accounts[0]?.email).toBe('new@example.test')
  const account = store.getSettings().codexManagedAccounts[0]!
  expect(state.activeAccountId).toBe(account.id)
  expect(readFileSync(join(account.managedHomePath, 'auth.json'), 'utf8')).toBe(auth)
  expect(parse(readFileSync(join(account.managedHomePath, 'config.toml'), 'utf8'))).toMatchObject({
    model_provider: 'openai',
    cli_auth_credentials_store: 'file',
    model_providers: { custom: { base_url: 'https://fixture.invalid/v1' } }
  })
  expectSystemUnchanged()
})

test.each(['Codex login cancelled.', 'Synthetic login refused'])(
  'failed addition leaves no account or credential home: %s',
  async (message) => {
    const { service, store } = registration(async () => {
      throw new Error(message)
    })
    await expect(service.add()).rejects.toThrow(message)
    expect(store.getSettings().codexManagedAccounts).toEqual([])
    expect(readdirSync(join(profile, 'codex-accounts'))).toEqual([])
    expectSystemUnchanged()
  }
)

test('reauthentication preserves the existing credential on cancellation and replaces it only after success', async () => {
  const initial = createCodexAuthJson('first@example.test', 'first', 'synthetic-first')
  const replacement = createCodexAuthJson('second@example.test', 'second', 'synthetic-second')
  const { service, store } = registration(async (home) => {
    writeFileSync(join(home, 'auth.json'), initial)
  })
  await service.add()
  const account = store.getSettings().codexManagedAccounts[0]!
  const authPath = join(account.managedHomePath, 'auth.json')
  await expect(
    service.reauthenticate(account.id, undefined, async (staging) => {
      expect(staging).not.toBe(account.managedHomePath)
      expect(existsSync(join(staging, 'auth.json'))).toBe(false)
      throw new Error('Cancelled fixture login')
    })
  ).rejects.toThrow('Cancelled fixture login')
  expect(readFileSync(authPath, 'utf8')).toBe(initial)
  expect(existsSync(join(account.managedHomePath, '.tavro-reauth-login'))).toBe(false)
  const state = await service.reauthenticate(account.id, undefined, async (staging) => {
    writeFileSync(join(staging, 'auth.json'), replacement)
  })
  expect(state.accounts[0]?.email).toBe('second@example.test')
  expect(readFileSync(authPath, 'utf8')).toBe(replacement)
  expect(existsSync(join(account.managedHomePath, '.tavro-reauth-login'))).toBe(false)
  expectSystemUnchanged()
})
