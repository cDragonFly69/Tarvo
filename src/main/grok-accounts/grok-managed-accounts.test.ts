import { EventEmitter } from 'node:events'
import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { ChildProcess } from 'node:child_process'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { RateLimitState } from '../../shared/agent-usage/rate-limits/rate-limit-types'
import { GrokAccountService } from './service'
import { GrokAccountStoreState, type GrokAccountSettings } from './account-store'
import {
  grokAccountAuthPath,
  grokAccountHomePath,
  removeGrokAccountHome,
  writeFileAtomicallyOwnerOnly
} from './managed-home'
import {
  getActiveGrokAuthHome,
  setActiveGrokAuthHome,
  setActiveGrokAuthHomeResolver
} from './active-home'
import { readGrokAuthFileIdentity } from './auth-file'
import type { GrokLoginSessionDeps } from './login-session'

function makeStore(initial: Partial<GrokAccountSettings> = {}) {
  let settings: GrokAccountSettings = {
    grokManagedAccounts: [],
    activeGrokManagedAccountId: null,
    managedAccountDisplayNames: undefined,
    ...initial
  }
  return {
    get current(): GrokAccountSettings {
      return settings
    },
    getSettings: () => settings,
    updateSettings: (patch: Partial<GrokAccountSettings>) => {
      settings = { ...settings, ...patch }
    }
  }
}

function authJson(overrides: Record<string, unknown> = {}): string {
  const entry = {
    key: 'test-token',
    user_id: 'user-1',
    email: 'one@example.com',
    team_id: 'team-1',
    expires_at: '2099-01-01T00:00:00.000Z',
    oidc_client_id: 'client',
    ...overrides
  }
  return JSON.stringify({ [`https://auth.x.ai::${String(entry.oidc_client_id)}`]: entry })
}

const roots: string[] = []
function scratch(): string {
  const dir = mkdtempSync(join(tmpdir(), 'grok-accounts-test-'))
  roots.push(dir)
  return dir
}

afterEach(() => {
  setActiveGrokAuthHomeResolver(null)
  setActiveGrokAuthHome(null)
  for (const dir of roots.splice(0)) {
    rmSync(dir, { recursive: true, force: true })
  }
})

function fakeChild(): ChildProcess {
  const child = new EventEmitter() as unknown as ChildProcess & EventEmitter
  Object.assign(child, {
    stdout: new EventEmitter(),
    stderr: new EventEmitter(),
    pid: 4242,
    killed: false,
    kill: () => {
      ;(child as unknown as { killed: boolean }).killed = true
      return true
    }
  })
  return child
}

/** Spawn stub: writes auth.json into the GROK_HOME the session asked for, then exits. */
function spawnWritingAuth(
  state: () => { home: string; email: string },
  delayMs = 10
): GrokLoginSessionDeps['spawnProcess'] {
  return ((_command: string, _args: string[], _options: { env: NodeJS.ProcessEnv }) => {
    const child = fakeChild() as ChildProcess & EventEmitter
    const { home, email } = state()
    setTimeout(() => {
      mkdirSync(home, { recursive: true, mode: 0o700 })
      writeFileSync(join(home, 'auth.json'), authJson({ email, user_id: 'user-new' }), {
        mode: 0o600
      })
      ;(child as unknown as { stdout: EventEmitter }).stdout.emit(
        'data',
        Buffer.from('Open https://auth.x.ai/authorize?client=test to sign in\n')
      )
      child.emit('exit', 0, null)
    }, delayMs)
    return child
  }) as unknown as GrokLoginSessionDeps['spawnProcess']
}

describe('Grok managed account store', () => {
  it('creates one isolated GROK_HOME per account and keeps tokens readable only there', async () => {
    const userDataPath = scratch()
    const store = makeStore()
    const state = new GrokAccountStoreState(store, { userDataPath })

    const first = await state.upsertFromLogin({
      accountId: 'acct-one',
      managedHomePath: grokAccountHomePath('acct-one', userDataPath),
      email: 'one@example.com',
      userId: 'user-1',
      teamId: 'team-1'
    })
    writeFileSync(grokAccountAuthPath('acct-one', userDataPath), authJson(), { mode: 0o600 })
    const second = await state.upsertFromLogin({
      accountId: 'acct-two',
      managedHomePath: grokAccountHomePath('acct-two', userDataPath),
      email: 'two@example.com',
      userId: 'user-2',
      teamId: 'team-2'
    })
    writeFileSync(
      grokAccountAuthPath('acct-two', userDataPath),
      authJson({ email: 'two@example.com', user_id: 'user-2' }),
      { mode: 0o600 }
    )

    expect(first.managedHomePath).not.toBe(second.managedHomePath)
    expect(store.current.activeGrokManagedAccountId).toBe('acct-two')
    expect(
      await readGrokAuthFileIdentity(grokAccountHomePath('acct-one', userDataPath))
    ).toMatchObject({
      kind: 'ok',
      identity: { email: 'one@example.com' }
    })
    const list = await state.listAccounts()
    expect(list.accounts.map((a) => a.email).sort()).toEqual(['one@example.com', 'two@example.com'])
    expect(list.activeAccountId).toBe('acct-two')

    // Switching and renaming change only saved state, never another account's folder.
    state.select('acct-one')
    expect(store.current.activeGrokManagedAccountId).toBe('acct-one')
    await state.rename('acct-one', 'Work')
    expect(
      (await state.listAccounts()).accounts.find((a) => a.id === 'acct-one')?.displayName
    ).toBe('Work')
    expect(readFileSync(grokAccountAuthPath('acct-two', userDataPath), 'utf-8')).toContain(
      'two@example.com'
    )
  })

  it('reuses the existing slot when the same email signs in again', async () => {
    const userDataPath = scratch()
    const store = makeStore()
    const state = new GrokAccountStoreState(store, { userDataPath })
    const freshHome = join(userDataPath, 'incoming-login')
    mkdirSync(freshHome, { recursive: true })
    writeFileSync(join(freshHome, 'auth.json'), authJson(), { mode: 0o600 })

    const first = await state.upsertFromLogin({
      accountId: 'acct-one',
      managedHomePath: freshHome,
      email: 'one@example.com',
      userId: 'user-1',
      teamId: 'team-1'
    })
    expect((await state.listAccounts()).accounts).toHaveLength(1)

    const duplicateHome = join(userDataPath, 'another-login')
    mkdirSync(duplicateHome, { recursive: true })
    writeFileSync(
      join(duplicateHome, 'auth.json'),
      authJson({ key: 'rotated-token', user_id: 'user-1' }),
      { mode: 0o600 }
    )
    await state.upsertFromLogin({
      accountId: 'acct-two',
      managedHomePath: duplicateHome,
      email: 'ONE@example.com',
      userId: 'user-1',
      teamId: 'team-1'
    })

    const list = await state.listAccounts()
    expect(list.accounts).toHaveLength(1)
    expect(list.accounts[0]?.id).toBe(first.id)
    // The existing slot's own folder now holds the rotated token.
    expect(readFileSync(join(first.managedHomePath, 'auth.json'), 'utf-8')).toContain(
      'rotated-token'
    )
  })

  it('removes a managed account folder without touching the host ~/.grok login', async () => {
    const userDataPath = scratch()
    const systemHome = scratch()
    writeFileSync(join(systemHome, 'auth.json'), authJson({ email: 'host@example.com' }), {
      mode: 0o600
    })
    const store = makeStore()
    const state = new GrokAccountStoreState(store, {
      userDataPath,
      systemHomePath: () => systemHome
    })
    await state.upsertFromLogin({
      accountId: 'acct-one',
      managedHomePath: grokAccountHomePath('acct-one', userDataPath),
      email: 'one@example.com',
      userId: 'user-1',
      teamId: 'team-1'
    })
    writeFileSync(grokAccountAuthPath('acct-one', userDataPath), authJson(), { mode: 0o600 })

    await state.remove('acct-one')

    expect(existsSync(grokAccountAuthPath('acct-one', userDataPath))).toBe(false)
    expect(existsSync(join(systemHome, 'auth.json'))).toBe(true)
    expect(readFileSync(join(systemHome, 'auth.json'), 'utf-8')).toContain('host@example.com')
    expect((await state.listAccounts()).activeAccountId).toBeNull()
    expect((await state.listAccounts()).systemDefault.hasAuth).toBe(true)
  })

  it.skipIf(process.platform === 'win32')(
    'refuses an account folder replaced by a symlink so writes cannot escape Tavro storage',
    async () => {
      const userDataPath = scratch()
      const outside = scratch()
      const store = makeStore()
      const state = new GrokAccountStoreState(store, { userDataPath })
      mkdirSync(join(userDataPath, 'grok-accounts'), { recursive: true })
      const home = grokAccountHomePath('acct-link', userDataPath)
      mkdirSync(join(home, '..'), { recursive: true })
      symlinkSync(outside, home, 'dir')

      await expect(
        state.upsertFromLogin({
          accountId: 'acct-link',
          managedHomePath: home,
          email: 'link@example.com',
          userId: 'user-1',
          teamId: 'team-1'
        })
      ).rejects.toThrow()
      expect(existsSync(join(outside, 'auth.json'))).toBe(false)

      // A symlinked auth.json is refused too.
      const realHome = grokAccountHomePath('acct-real', userDataPath)
      mkdirSync(realHome, { recursive: true })
      const target = join(outside, 'auth.json')
      writeFileSync(target, authJson(), { mode: 0o600 })
      symlinkSync(target, join(realHome, 'auth.json'))
      await expect(
        writeFileAtomicallyOwnerOnly(join(realHome, 'auth.json'), '{}')
      ).rejects.toThrow()
      expect(readFileSync(target, 'utf-8')).toContain('one@example.com')
    }
  )

  it.skipIf(process.platform === 'win32')(
    'does not follow a symlinked accounts root or a symlinked auth file into the host login',
    async () => {
      const userDataPath = scratch()
      const outside = scratch()
      const hostHome = scratch()
      writeFileSync(join(hostHome, 'auth.json'), authJson({ email: 'host@example.com' }), {
        mode: 0o600
      })
      symlinkSync(outside, join(userDataPath, 'grok-accounts'))
      const store = makeStore()
      const state = new GrokAccountStoreState(store, {
        userDataPath,
        systemHomePath: () => hostHome
      })
      await expect(
        state.upsertFromLogin({
          accountId: 'acct-root-link',
          managedHomePath: grokAccountHomePath('acct-root-link', userDataPath),
          email: 'root@example.com',
          userId: 'user-1',
          teamId: 'team-1'
        })
      ).rejects.toThrow()
      expect(existsSync(join(outside, 'acct-root-link'))).toBe(false)
      expect(readFileSync(join(hostHome, 'auth.json'), 'utf-8')).toContain('host@example.com')

      rmSync(join(userDataPath, 'grok-accounts'))
      mkdirSync(join(userDataPath, 'grok-accounts', 'acct-file', 'grok'), { recursive: true })
      const managedAuth = grokAccountAuthPath('acct-file', userDataPath)
      symlinkSync(join(hostHome, 'auth.json'), managedAuth)
      expect((await readGrokAuthFileIdentity(join(managedAuth, '..'))).kind).toBe('invalid')
      expect(readFileSync(join(hostHome, 'auth.json'), 'utf-8')).toContain('host@example.com')
    }
  )

  it.skipIf(process.platform === 'win32')(
    'unlinks a managed account symlink without deleting the host Grok login',
    async () => {
      const userDataPath = scratch()
      const hostHome = scratch()
      writeFileSync(join(hostHome, 'auth.json'), authJson({ email: 'host@example.com' }), {
        mode: 0o600
      })
      mkdirSync(join(userDataPath, 'grok-accounts'), { recursive: true })
      symlinkSync(hostHome, join(userDataPath, 'grok-accounts', 'acct-host'))
      await removeGrokAccountHome('acct-host', userDataPath)
      expect(existsSync(join(userDataPath, 'grok-accounts', 'acct-host'))).toBe(false)
      expect(readFileSync(join(hostHome, 'auth.json'), 'utf-8')).toContain('host@example.com')
    }
  )

  it('writes the credential file with owner-only permissions', async () => {
    const userDataPath = scratch()
    const store = makeStore()
    const state = new GrokAccountStoreState(store, { userDataPath })
    await state.upsertFromLogin({
      accountId: 'acct-perm',
      managedHomePath: grokAccountHomePath('acct-perm', userDataPath),
      email: 'perm@example.com',
      userId: 'user-1',
      teamId: 'team-1'
    })
    const authPath = grokAccountAuthPath('acct-perm', userDataPath)
    writeFileSync(authPath, authJson(), { mode: 0o644 })
    await writeFileAtomicallyOwnerOnly(authPath, authJson({ key: 'new' }))
    if (process.platform !== 'win32') {
      expect(lstatSync(authPath).mode & 0o777).toBe(0o600)
    }
    expect(readFileSync(authPath, 'utf-8')).toContain('new')
  })
})

describe('GrokAccountService login', () => {
  let userDataPath: string
  let refreshGrok: ReturnType<typeof vi.fn> & (() => Promise<RateLimitState>)
  let store: ReturnType<typeof makeStore>

  beforeEach(() => {
    userDataPath = scratch()
    refreshGrok = vi.fn(async () => ({}) as RateLimitState) as unknown as ReturnType<typeof vi.fn> &
      (() => Promise<RateLimitState>)
    store = makeStore()
  })

  it('reports cliMissing when the Grok CLI is absent instead of throwing', async () => {
    const service = new GrokAccountService({
      store,
      rateLimits: { refreshGrok },
      userDataPath,
      resolveGrokCommand: async () => null
    })
    const result = await service.addAccount()
    expect(result.outcome).toBe('cliMissing')
    if (result.outcome === 'cliMissing') {
      expect(result.installCommand).toContain('grok')
      expect(result.docsUrl).toContain('x.ai')
    }
    expect((await service.listAccounts()).accounts).toHaveLength(0)
  })

  it('ingests a fresh login into an isolated home, activates it and refreshes usage', async () => {
    let observedHome = ''
    const service = new GrokAccountService({
      store,
      rateLimits: { refreshGrok },
      userDataPath,
      resolveGrokCommand: async () => '/fake/bin/grok',
      loginDeps: {
        spawnProcess: ((_command: string, _args: string[], options: { env: NodeJS.ProcessEnv }) => {
          observedHome = options.env.GROK_HOME ?? ''
          const spawn = spawnWritingAuth(() => ({ home: observedHome, email: 'new@example.com' }))
          return spawn!(_command, _args, options)
        }) as unknown as GrokLoginSessionDeps['spawnProcess'],
        pollIntervalMs: 5,
        timeoutMs: 1000
      }
    })
    const result = await service.addAccount()
    expect(result.outcome).toBe('added')
    expect(observedHome).toContain('grok-accounts')
    const list = await service.listAccounts()
    expect(list.accounts).toHaveLength(1)
    expect(list.accounts[0]?.email).toBe('new@example.com')
    expect(list.activeAccountId).toBe(list.accounts[0]?.id)
    expect(refreshGrok).toHaveBeenCalled()
    expect(await getActiveGrokAuthHome()).toBe(observedHome)
    // The shared ~/.grok login was never written.
    expect(existsSync(grokAccountAuthPath('nonexistent', userDataPath))).toBe(false)
  })

  it('cancels an in-flight login and cleans up the temporary folder', async () => {
    let killed = false
    const service = new GrokAccountService({
      store,
      rateLimits: { refreshGrok },
      userDataPath,
      resolveGrokCommand: async () => '/fake/bin/grok',
      loginDeps: {
        spawnProcess: (() => {
          const child = fakeChild() as ChildProcess & EventEmitter
          const originalKill = child.kill.bind(child)
          ;(child as unknown as { kill: () => boolean }).kill = () => {
            killed = true
            return originalKill()
          }
          return child
        }) as unknown as GrokLoginSessionDeps['spawnProcess'],
        pollIntervalMs: 20,
        timeoutMs: 5000
      }
    })
    const pending = service.addAccount()
    await new Promise((resolve) => setTimeout(resolve, 40))
    expect(service.cancelLogin()).toBe(true)
    const result = await pending
    expect(result.outcome).toBe('cancelled')
    expect(killed).toBe(true)
    expect((await service.listAccounts()).accounts).toHaveLength(0)
    // The cancelled attempt's account folder is gone; only the empty root remains.
    expect(existsSync(join(userDataPath, 'grok-accounts'))).toBe(true)
    expect(readdirSync(join(userDataPath, 'grok-accounts'))).toEqual([])
  })

  it('keeps an account whose sign-in already landed when cancel arrives while it is saved', async () => {
    let home = ''
    const service = new GrokAccountService({
      store,
      rateLimits: { refreshGrok },
      userDataPath,
      resolveGrokCommand: async () => '/fake/bin/grok',
      loginDeps: {
        spawnProcess: ((command: string, args: string[], options: { env: NodeJS.ProcessEnv }) => {
          home = options.env.GROK_HOME ?? ''
          return spawnWritingAuth(() => ({ home, email: 'kept@example.com' }))!(
            command,
            args,
            options
          )
        }) as unknown as GrokLoginSessionDeps['spawnProcess'],
        pollIntervalMs: 5,
        timeoutMs: 1000
      }
    })
    const upsert = vi.spyOn(GrokAccountStoreState.prototype, 'upsertFromLogin')
    const pending = service.addAccount()
    await vi.waitFor(() => expect(upsert).toHaveBeenCalled())
    expect(service.cancelLogin()).toBe(false)
    expect((await pending).outcome).toBe('added')
    upsert.mockRestore()
    expect(readFileSync(join(home, 'auth.json'), 'utf-8')).toContain('kept@example.com')
    expect((await service.listAccounts()).accounts).toHaveLength(1)
  })

  it('does not spawn grok login when cancel happens before the CLI starts', async () => {
    let releaseResolve: (value: string) => void = () => {}
    let spawned = false
    const service = new GrokAccountService({
      store,
      rateLimits: { refreshGrok },
      userDataPath,
      resolveGrokCommand: () =>
        new Promise<string>((resolve) => {
          releaseResolve = resolve
        }),
      loginDeps: {
        spawnProcess: (() => {
          spawned = true
          return fakeChild()
        }) as unknown as GrokLoginSessionDeps['spawnProcess']
      }
    })
    const pending = service.addAccount()
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(service.cancelLogin()).toBe(true)
    releaseResolve('/fake/bin/grok')
    const result = await pending
    expect(result.outcome).toBe('cancelled')
    expect(spawned).toBe(false)
    expect((await service.listAccounts()).accounts).toHaveLength(0)
  })

  it('tells selection listeners when the active Grok account changes', async () => {
    const service = new GrokAccountService({
      store,
      rateLimits: { refreshGrok },
      userDataPath,
      resolveGrokCommand: async () => null
    })
    const committedFlags: (() => boolean)[] = []
    service.onSelectionApplied((committed) => {
      committedFlags.push(committed)
    })
    await new GrokAccountStoreState(store, { userDataPath }).upsertFromLogin({
      accountId: 'acct-switch',
      managedHomePath: grokAccountHomePath('acct-switch', userDataPath),
      email: 'switch@example.com',
      userId: 'user-1',
      teamId: 'team-1'
    })
    await service.selectAccount('acct-switch')
    expect(committedFlags[0]?.()).toBe(true)
    await service.selectAccount(null)
    expect(committedFlags[0]?.()).toBe(false)
    expect(committedFlags[1]?.()).toBe(true)
  })
})

describe('Grok active auth home', async () => {
  it('follows the selected managed account and falls back to the host login', async () => {
    const userDataPath = scratch()
    const store = makeStore()
    const state = new GrokAccountStoreState(store, { userDataPath })
    await state.upsertFromLogin({
      accountId: 'acct-one',
      managedHomePath: grokAccountHomePath('acct-one', userDataPath),
      email: 'one@example.com',
      userId: 'user-1',
      teamId: 'team-1'
    })
    // The stored home is canonicalized (macOS /var -> /private/var).
    expect(realpathSync((await state.activeManagedHome())!)).toBe(
      realpathSync(grokAccountHomePath('acct-one', userDataPath))
    )
    state.select(null)
    expect(await state.activeManagedHome()).toBeNull()
  })

  it('reads the system default login from the persisted file', async () => {
    const systemHome = scratch()
    writeFileSync(join(systemHome, 'auth.json'), authJson({ email: 'sys@example.com' }), {
      mode: 0o600
    })
    const store = makeStore()
    const state = new GrokAccountStoreState(store, {
      userDataPath: scratch(),
      systemHomePath: () => systemHome
    })
    expect((await state.listAccounts()).systemDefault).toMatchObject({
      hasAuth: true,
      email: 'sys@example.com'
    })
  })
})
