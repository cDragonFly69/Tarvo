import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { setAppEnvironment } from '../../shared/app-lifecycle/app-environment'
import type { AgentSessionRecord } from '../../shared/agent-session/lifecycle/agent-session-record'
import { installClaudeProfileRouter } from '../claude-accounts/profiles/routing/claude-profile-installed-router'
import { ClaudeProfileRouter } from '../claude-accounts/profiles/routing/claude-profile-router'
import { prepareClaudeLaunchAccount } from '../claude/structured/launch/claude-launch-account'
import { applyAgentSessionRecordCommand } from '../runtime/agent-session/records/agent-session-record-command'
import { chatOwnAccountHome } from './chat-own-account-home'
import type { RouteSettings } from './cc-switch-native-account'

let root: string
const codexHome = (id: string) => join(root, 'codex-accounts', id, 'home')
const home = (path: string) => ({ variable: 'CODEX_HOME', path })

beforeEach(async () => {
  root = await realpath(await mkdtemp(join(tmpdir(), 'chat-own-account-')))
  setAppEnvironment({
    getPath: () => root,
    getAppPath: () => process.cwd(),
    getVersion: () => '0.0.0',
    isPackaged: () => false,
    onWillQuit: () => {},
    exit: () => {},
    getAppMetrics: () => []
  })
  for (const id of ['one', 'two']) {
    await mkdir(codexHome(id), { recursive: true })
    await writeFile(join(codexHome(id), '.tavro-managed-home'), id)
  }
})
afterEach(async () => {
  installClaudeProfileRouter(undefined)
  await rm(root, { recursive: true, force: true })
})

const chat = (over: Partial<AgentSessionRecord> = {}) =>
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: only account fields are read
  ({
    provider: 'codex',
    location: { wslDistro: null },
    accountHome: home(codexHome('one')),
    launchedAccount: { fence: 3, accountHome: home(codexHome('one')) },
    lastTurn: { state: 'settled', at: 1 },
    lease: { runtimeFence: 3 },
    ...over
  }) as AgentSessionRecord

const settings = (...ids: string[]) =>
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: only id and home are read
  ({
    codexManagedAccounts: ids.map((id) => ({ id, email: id, managedHomePath: codexHome(id) }))
  }) as unknown as RouteSettings

const own = (record: AgentSessionRecord, selected: string, saved = settings('one', 'two')) =>
  chatOwnAccountHome(record, saved, async () => home(codexHome(selected)))

it('keeps a started chat on its account when another chat selects a different one', async () => {
  expect(await own(chat(), 'two')).toEqual(home(codexHome('one')))
  expect(await own(chat(), 'one')).toBe(null)
  expect(await own(chat({ lastTurn: undefined }), 'two')).toBe(null)
})

it('moves only when the person moves it, and stays there after its next launch', async () => {
  const { record: released } = applyAgentSessionRecordCommand(chat(), {
    kind: 'follow-selected-account',
    now: 2
  })
  expect(await own(released, 'two')).toBe(null)
  const relaunched = {
    ...released,
    launchedAccount: { fence: 4, accountHome: home(codexHome('two')) }
  }
  expect(await own(relaunched, 'one')).toEqual(home(codexHome('two')))
})

it('follows the selection once its account is removed', async () => {
  expect(await own(chat(), 'two', settings('two'))).toBe(null)
})

it("starts a Claude chat on its own account's folder, not the selected one", async () => {
  const saved = ['one', 'two'].map((id) => ({ id, email: `${id}@example.com` }))
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: routing reads only these settings
  const claudeSettings = {
    claudeManagedAccounts: saved,
    activeClaudeManagedAccountId: 'two'
  } as unknown as ReturnType<ConstructorParameters<typeof ClaudeProfileRouter>[0]['getSettings']>
  const router = new ClaudeProfileRouter({
    getSettings: () => claudeSettings,
    dataRoot: root,
    userHome: root,
    env: {},
    runSetup: async () => {
      throw new Error('setup runs only for the selected account')
    }
  })
  installClaudeProfileRouter(router)
  const [one, two] = ['one', 'two'].map((id) => router.accountHome(id))
  await Promise.all([one, two].map((path) => mkdir(path, { recursive: true })))
  const claudeHome = { variable: 'CLAUDE_CONFIG_DIR', path: one }
  const mine = await chatOwnAccountHome(
    chat({
      provider: 'claude',
      accountHome: claudeHome,
      launchedAccount: { fence: 3, accountHome: claudeHome }
    }),
    claudeSettings,
    async () => ({ variable: 'CLAUDE_CONFIG_DIR', path: two })
  )
  expect(mine).toEqual(claudeHome)

  const env: Record<string, string> = {}
  expect(
    await prepareClaudeLaunchAccount(router, env, { accountHome: claudeHome, ownHome: one })
  ).toEqual({
    route: 'managed',
    accountId: 'one',
    home: one
  })
  expect(env.CLAUDE_CONFIG_DIR).toBe(one)
})
