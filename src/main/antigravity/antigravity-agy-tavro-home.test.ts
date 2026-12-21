import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, it, vi } from 'vitest'
import {
  AntigravityChatAuthConfigSchema,
  type AntigravityChatAuthConfig
} from '../../shared/agent-accounts/antigravity/antigravity-chat-auth-config'
import type { AgentSessionAccountHome } from '../../shared/agent-session/lifecycle/accounts/agent-session-account-home'

// No key is saved in Tavro's store.
vi.mock('./antigravity-chat-api-key-store', () => ({ hasAntigravityChatApiKey: async () => false }))

const { ANTIGRAVITY_LAUNCH_SPEC } = await import('./antigravity-acp-launch-spec')
const { acpLaunchSpecForAccount } = await import('../acp/launch/acp-launch-command')
const { antigravityAgyTavroAccount } = await import('./antigravity-agy-tavro-home')
const { AcpListingRefused } = await import('../acp/discovery/acp-listing-account')

const folders: string[] = []
afterEach(() => {
  folders.splice(0).forEach((path) => rmSync(path, { recursive: true, force: true }))
})

function folder(): string {
  const path = mkdtempSync(join(tmpdir(), 'agy-tavro-home-'))
  folders.push(path)
  return path
}

function parsed(value: unknown): AntigravityChatAuthConfig {
  return AntigravityChatAuthConfigSchema.parse(value)
}

const args = (home: AgentSessionAccountHome) =>
  acpLaunchSpecForAccount(ANTIGRAVITY_LAUNCH_SPEC, home).args({ fullAccess: false, pluginDirs: [] })

it.each([
  ['a Google account', { method: 'oauth-personal' }, 'own'],
  ['Gemini Enterprise', { method: 'oauth-business', gcpProject: 'p', gcpLocation: 'l' }, 'tavro'],
  ['a Gemini API key', { method: 'gemini-api-key' }, 'tavro'],
  ['gcloud', { method: 'agent-platform', gcpProject: 'p' }, 'tavro']
])('runs new %s chats on agy, in the home the method alone picks', async (_case, auth, where) => {
  const homePath = folder()
  const stateDirectory = folder()
  // Nothing is installed or signed in: the answer never waits on agy.
  const home = await ANTIGRAVITY_LAUNCH_SPEC.hostBackend.select({
    command: 'agy',
    env: { PATH: '' },
    envToDelete: [],
    homePath,
    stateDirectory,
    settings: { antigravityChatAuth: parsed(auth) },
    startsProgram: true
  })
  const tavroHome = join(stateDirectory, 'antigravity-agy-chat')
  expect(home).toEqual({
    variable: 'GEMINI_HOME',
    path: where === 'own' ? join(homePath, '.gemini') : tavroHome
  })
  expect(args(home!)).toEqual(
    where === 'own'
      ? ['acp']
      : ['acp', '--gemini-dir', tavroHome, '--app-data-dir', 'antigravity-acp']
  )
})

it("resumes chats Tavro's retired server started on agy, where they are", () => {
  const server = { variable: 'GEMINI_HOME', path: '/data/antigravity-chat' }
  expect(args(server)).toEqual([
    'acp',
    '--gemini-dir',
    '/data/antigravity-chat',
    '--app-data-dir',
    'antigravity-acp'
  ])
})

it("refuses a key chat with no key, and doesn't list for it", async () => {
  const home = folder()
  const env = { GEMINI_HOME: home, HOME: folder() }
  await expect(
    antigravityAgyTavroAccount.prepare!(env, { method: 'gemini-api-key' })
  ).rejects.toMatchObject({
    reason: 'notSignedIn',
    account: 'managed',
    message: expect.stringContaining('No Gemini API key is saved')
  })
  await expect(
    antigravityAgyTavroAccount.prepare!(env, { method: 'gemini-api-key' }, undefined, 'listing')
  ).rejects.toBeInstanceOf(AcpListingRefused)
  expect(existsSync(join(home, 'antigravity-acp', 'settings.json'))).toBe(false)
})

it('copies only the active unified file and drops both files when leaving Google', async () => {
  const home = folder()
  const user = folder()
  const login = join(user, '.gemini', 'antigravity-cli', 'antigravity-oauth-token')
  mkdirSync(join(user, '.gemini', 'antigravity-cli'), { recursive: true })
  writeFileSync(login, '{"legacy":true}')
  writeFileSync(`${login}-unified`, '{"unified":true}')
  writeFileSync(`${login}-unified-session`, '')
  const copy = join(home, 'antigravity-acp', 'antigravity-oauth-token')
  const env = {
    GEMINI_HOME: home,
    HOME: user,
    AGY_CLI_FORCE_FILE_TOKEN_STORAGE: '1',
    GEMINI_API_KEY: 'k'
  }
  await antigravityAgyTavroAccount.prepare!(
    env,
    parsed({ method: 'oauth-business', gcpProject: 'p', gcpLocation: 'l' })
  )
  expect(existsSync(copy)).toBe(false)
  expect(readFileSync(`${copy}-unified`, 'utf8')).toBe('{"unified":true}')
  expect(existsSync(`${copy}-unified-session`)).toBe(true)
  await antigravityAgyTavroAccount.prepare!(env, { method: 'gemini-api-key' })
  expect(existsSync(`${copy}-unified`)).toBe(false)
  expect(existsSync(`${copy}-unified-session`)).toBe(false)
})

it('repeats the unified login copy idempotently and replaces a linked session flag', async () => {
  const home = folder()
  const user = folder()
  const userFolder = join(user, '.gemini', 'antigravity-cli')
  const login = join(userFolder, 'antigravity-oauth-token-unified')
  mkdirSync(userFolder, { recursive: true })
  writeFileSync(login, '{"unified":true}')
  writeFileSync(join(userFolder, 'antigravity-oauth-token-unified-session'), '')
  const acp = join(home, 'antigravity-acp')
  const copy = join(acp, 'antigravity-oauth-token-unified')
  const flag = join(acp, 'antigravity-oauth-token-unified-session')
  const env = {
    GEMINI_HOME: home,
    HOME: user,
    AGY_CLI_FORCE_FILE_TOKEN_STORAGE: '1',
    GEMINI_API_KEY: 'k'
  }
  const business = parsed({ method: 'oauth-business', gcpProject: 'p', gcpLocation: 'l' })
  const target = join(folder(), 'sentinel')
  writeFileSync(target, 'keep')
  mkdirSync(acp, { recursive: true })
  symlinkSync(target, flag)
  await antigravityAgyTavroAccount.prepare!(env, business)
  await antigravityAgyTavroAccount.prepare!(env, business)
  expect(readFileSync(copy, 'utf8')).toBe('{"unified":true}')
  expect(lstatSync(flag).isFile()).toBe(true)
  expect(lstatSync(flag).mode & 0o777).toBe(0o600)
  expect(readFileSync(target, 'utf8')).toBe('keep')
})

it('copies the unified login for concurrent chat starts sharing one home', async () => {
  const { copyAgyLoginIntoTavroHome } = await import('./agy-login-copy')
  const home = folder()
  const user = folder()
  const userFolder = join(user, '.gemini', 'antigravity-cli')
  mkdirSync(userFolder, { recursive: true })
  writeFileSync(join(userFolder, 'antigravity-oauth-token-unified'), '{"unified":true}')
  writeFileSync(join(userFolder, 'antigravity-oauth-token-unified-session'), '')
  const acp = join(home, 'antigravity-acp')
  const copy = join(acp, 'antigravity-oauth-token-unified')
  const flag = join(acp, 'antigravity-oauth-token-unified-session')
  mkdirSync(acp, { recursive: true })
  const env = { AGY_CLI_FORCE_FILE_TOKEN_STORAGE: '1' }
  await copyAgyLoginIntoTavroHome(home, user, true, env)
  rmSync(flag)
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  try {
    await Promise.all(
      Array.from({ length: 8 }, () => copyAgyLoginIntoTavroHome(home, user, true, env))
    )
  } finally {
    warn.mockRestore()
  }
  expect(warn).not.toHaveBeenCalled()
  expect(readFileSync(copy, 'utf8')).toBe('{"unified":true}')
  expect(lstatSync(flag).isFile()).toBe(true)
  expect(lstatSync(flag).mode & 0o777).toBe(0o600)
})

it("gives a Google method agy's login file and every other method none", async () => {
  const home = folder()
  const user = folder()
  const login = join(user, '.gemini', 'antigravity-cli', 'antigravity-oauth-token')
  mkdirSync(join(user, '.gemini', 'antigravity-cli'), { recursive: true })
  writeFileSync(login, '{"refresh_token":"r"}')
  const copy = join(home, 'antigravity-acp', 'antigravity-oauth-token')
  const env = { GEMINI_HOME: home, HOME: user, GEMINI_API_KEY: 'k' }
  const enterprise = parsed({ method: 'oauth-business', gcpProject: 'p', gcpLocation: 'l' })
  await antigravityAgyTavroAccount.prepare!(env, enterprise)
  expect(readFileSync(copy, 'utf8')).toBe('{"refresh_token":"r"}')
  expect(readFileSync(join(home, 'antigravity-acp', 'settings.json'), 'utf8')).toBe(
    '{"auth":{"type":"oauth-business"},"gcp":{"project":"p","location":"l"}}'
  )
  await antigravityAgyTavroAccount.prepare!(env, { method: 'gemini-api-key' })
  expect(existsSync(copy)).toBe(false)
  expect(readFileSync(login, 'utf8')).toBe('{"refresh_token":"r"}')
})

it("brings the user's ~/.gemini rules and skills to agy's layout in the home", async () => {
  const home = folder()
  const user = folder()
  for (const skills of [['config', 'skills'], ['skills'], ['antigravity-cli', 'skills']]) {
    mkdirSync(join(user, '.gemini', ...skills, 'mine'), { recursive: true })
  }
  writeFileSync(join(user, '.gemini', 'GEMINI.md'), 'be brief')
  const env = { GEMINI_HOME: home, HOME: user, GEMINI_API_KEY: 'k' }
  await antigravityAgyTavroAccount.prepare!(env, { method: 'gemini-api-key' })
  expect(readFileSync(join(home, 'GEMINI.md'), 'utf8')).toBe('be brief')
  expect(realpathSync(join(home, 'config', 'skills'))).toBe(
    realpathSync(join(user, '.gemini', 'config', 'skills'))
  )
  expect(realpathSync(join(home, 'skills'))).toBe(realpathSync(join(user, '.gemini', 'skills')))
  // agy's app data folder here is antigravity-acp, where ~/.gemini's is antigravity-cli.
  expect(realpathSync(join(home, 'antigravity-acp', 'skills'))).toBe(
    realpathSync(join(user, '.gemini', 'antigravity-cli', 'skills'))
  )
  rmSync(join(user, '.gemini', 'GEMINI.md'))
  await antigravityAgyTavroAccount.prepare!(env, { method: 'gemini-api-key' })
  expect(existsSync(join(home, 'GEMINI.md'))).toBe(false)
})

it("removes only a model listing's own session, and only from agy's homes", async () => {
  const { discardAgyListingSession } = await import('./agy-listing-session-discard')
  const id = '1b17d8f7-7efa-4b20-8476-7d9ce7b27848'
  const other = '2c28e9f8-8fc0-4c31-9587-8e0df38c3959'
  const runAgent = async () => ''
  const make = (root: string, appData: string, session = id) => {
    mkdirSync(join(root, appData, 'conversations'), { recursive: true })
    writeFileSync(join(root, appData, 'conversations', `${session}.db`), '')
    return join(root, appData, 'conversations', `${session}.db`)
  }
  const tavroHome = join(folder(), 'antigravity-agy-chat')
  const ownHome = join(folder(), '.gemini')
  const legacy = join(folder(), 'antigravity-chat')
  const elsewhere = join(folder(), 'not-an-agy-home')
  const listed = [
    make(tavroHome, 'antigravity-acp'),
    make(ownHome, 'antigravity-cli'),
    make(legacy, 'antigravity-acp')
  ]
  const kept = [make(ownHome, 'antigravity-cli', other), make(elsewhere, 'antigravity-acp')]
  for (const accountHomePath of [tavroHome, ownHome, legacy, elsewhere]) {
    await discardAgyListingSession({ sessionId: id, cwd: '/tmp', accountHomePath, runAgent })
  }
  for (const path of listed) {
    expect(() => readFileSync(path)).toThrow()
  }
  for (const path of kept) {
    expect(readFileSync(path, 'utf8')).toBe('')
  }
})
