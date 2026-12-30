import { mkdir, mkdtemp, readFile, realpath, rm, stat, utimes, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import {
  antigravityAccountHome,
  antigravityAccountIdForHome,
  prepareAntigravityAccountHome,
  removeAntigravityAccountHome
} from './antigravity-account-home'
import { agentSessionAccountHomePath } from '../../shared/agent-session/lifecycle/accounts/agent-session-account-home'

const posix = it.skipIf(process.platform === 'win32')
const login = (refresh: string, access = 'access', extra = {}) =>
  JSON.stringify({
    token: { access_token: access, refresh_token: refresh, expiry: '2030-01-01T00:00:00Z' },
    auth_method: 'consumer',
    ...extra
  })

let root: string
let user: string
let state: string
const homeOf = (id: string) => agentSessionAccountHomePath(antigravityAccountHome(state, id))!
const store = (home: string, ...names: string[]) => join(home, 'antigravity-cli', ...names)

beforeEach(async () => {
  root = await realpath(await mkdtemp(join(tmpdir(), 'agy-account-home-')))
  user = join(root, 'user')
  state = join(root, 'state')
  await mkdir(store(join(user, '.gemini'), 'cache'), { recursive: true })
  await writeFile(store(join(user, '.gemini'), 'antigravity-oauth-token'), login('shared'), {
    mode: 0o600
  })
  await writeFile(store(join(user, '.gemini'), 'settings.json'), 'shared-settings')
})
afterEach(() => rm(root, { recursive: true, force: true }))

const prepare = (id: string, contents: string) =>
  prepareAntigravityAccountHome(homeOf(id), user, async () => contents)

posix('keeps two accounts apart while they share conversations', async () => {
  await Promise.all([
    prepare('one', login('r1')),
    prepare('two', login('r2')),
    prepare('one', login('r1'))
  ])

  for (const [id, refresh] of [
    ['one', 'r1'],
    ['two', 'r2']
  ]) {
    const file = store(homeOf(id), 'antigravity-oauth-token')
    expect(JSON.parse(await readFile(file, 'utf8')).token.refresh_token).toBe(refresh)
    expect((await stat(file)).mode & 0o777).toBe(0o600)
  }
  expect(await readFile(store(join(user, '.gemini'), 'antigravity-oauth-token'), 'utf8')).toBe(
    login('shared')
  )
  await writeFile(store(homeOf('one'), 'conversations', 'chat'), 'hello')
  expect(await readFile(store(homeOf('two'), 'conversations', 'chat'), 'utf8')).toBe('hello')
})

posix('keeps the login agy refreshed, and takes one the person signed in again with', async () => {
  await prepare('one', login('r1'))
  const file = store(homeOf('one'), 'antigravity-oauth-token')
  await writeFile(file, login('rotated', 'newer'))
  await prepare('one', login('r1', 'polled'))
  expect(await readFile(file, 'utf8')).toBe(login('rotated', 'newer'))

  await prepare('one', login('r3'))
  expect(await readFile(file, 'utf8')).toBe(login('r3'))

  await prepare('one', login('r4', 'access', { unified: true }))
  expect(await readFile(store(homeOf('one'), 'antigravity-oauth-token-unified'), 'utf8')).toBe(
    login('r4', 'access', { unified: true })
  )
})

posix(
  'saves back settings agy replaced, and removing an account keeps the shared store',
  async () => {
    await prepare('one', login('r1'))
    await rm(store(homeOf('one'), 'settings.json'))
    await writeFile(store(homeOf('one'), 'settings.json'), 'edited-in-chat')
    const later = new Date(Date.UTC(2100, 0, 1))
    await utimes(store(homeOf('one'), 'settings.json'), later, later)
    await prepare('one', login('r1'))
    const shared = store(join(user, '.gemini'), 'settings.json')
    expect(await readFile(shared, 'utf8')).toBe('edited-in-chat')

    await removeAntigravityAccountHome(state, 'one')
    await expect(stat(homeOf('one'))).rejects.toThrow()
    expect(await readFile(shared, 'utf8')).toBe('edited-in-chat')
    expect((await stat(store(join(user, '.gemini'), 'conversations'))).isDirectory()).toBe(true)
  }
)

it('names an account only by a folder Tavro made for it', () => {
  expect(antigravityAccountIdForHome(antigravityAccountHome('/data', 'one'))).toBe('one')
  expect(antigravityAccountIdForHome({ variable: 'GEMINI_HOME', path: '/Users/me/.gemini' })).toBe(
    null
  )
  expect(() => antigravityAccountHome('/data', '../escape')).toThrow()
})
