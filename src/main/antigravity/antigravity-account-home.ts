// A chat on a saved Google account runs agy in a folder of its own: that account's login file, and
// links to everything else in `~/.gemini`. Two chats can then use two accounts at once, and both
// still share agy's conversations, skills and settings.

import { createHash } from 'node:crypto'
import { copyFile, lstat, mkdir, readdir, readFile, readlink, rm, symlink } from 'node:fs/promises'
import { join } from 'node:path'
import {
  isLegacyAgentSessionAccountHome,
  pinnedAgentSessionAccountHome,
  type AgentSessionAccountHome
} from '../../shared/agent-session/lifecycle/accounts/agent-session-account-home'
import type { AgentSessionRecord } from '../../shared/agent-session/lifecycle/agent-session-record'
import { writeCredentialFileAtomic } from '../credentials/integration-credential-file'
import type { AcpAccountBinding } from '../acp/launch/acp-account-binding'
import type { AcpHostBackendSettings } from '../acp/launch/acp-launch-contract'
import { savedChatAuthIsPersonal } from './antigravity-chat-route'
import { antigravityUserHome } from './antigravity-chat-user-skills'
import { envValue } from './antigravity-chat-credential'
import { isAntigravityHostAccountHome } from './antigravity-host-acp'
import { getAntigravityAccountService, getAntigravityAccountVaultPath } from './native-account-host'
import { createEncryptedAntigravityAccountStore } from './native-account-store'
import { createAntigravityFileLoginBackend } from './native-credential-backend'
import { parseAntigravityNativeCredential } from './native-credential-codec'

const ACCOUNT_HOMES_FOLDER = 'antigravity-account-homes'
const VARIABLE = 'GEMINI_HOME'
const APP_DATA = 'antigravity-cli'
const SEEDED_LOGIN = 'seeded-login'
const LOGIN_READ_TIMEOUT_MS = 10_000

// Each account's own: logins, caches that name a project or sign-in, and per-process state.
const PRIVATE_HOME_ENTRY =
  /^(?:antigravity-cli|antigravity-unified-session|oauth_creds\.json|google_accounts\.json|cache|logs)$/
const PRIVATE_APP_DATA_ENTRY =
  /^(?:antigravity-oauth-token.*|cache|crashes|daemon|log|cli\.log|presence|persistent_terminals|updater|last_check\.timestamp|.*\.(?:db-wal|db-shm|tmp|lock))$/
const SHARED_FOLDERS = ['annotations', 'brain', 'conversations', 'implicit']
const SHARED_DATABASE = 'conversation_summaries.db'

const ACCOUNT_ID = /^[A-Za-z0-9_-]{1,128}$/

export function antigravityAccountHome(
  stateDirectory: string,
  accountId: string
): AgentSessionAccountHome {
  if (!ACCOUNT_ID.test(accountId)) {
    throw new Error('Invalid Antigravity account.')
  }
  return {
    variable: VARIABLE,
    path: join(stateDirectory, ACCOUNT_HOMES_FOLDER, accountId, '.gemini')
  }
}

/** The saved account whose folder `home` is; null for agy's own home and any other. */
export function antigravityAccountIdForHome(home: AgentSessionAccountHome | null): string | null {
  if (!home || !isLegacyAgentSessionAccountHome(home) || home.variable !== VARIABLE) {
    return null
  }
  const [folder, id, name] = home.path
    .split(/[\\/]+/)
    .filter(Boolean)
    .slice(-3)
  return folder === ACCOUNT_HOMES_FOLDER && name === '.gemini' && ACCOUNT_ID.test(id) ? id : null
}

/** `current` while it stays saved, else the selected account, else the one agy is signed in to. */
async function chatAccountId(current: string | null): Promise<string | null> {
  const vault = createEncryptedAntigravityAccountStore(getAntigravityAccountVaultPath())
  const { accounts, selectedAccountId } = await vault.read()
  if (current && accounts.some((account) => account.id === current)) {
    return current
  }
  if (selectedAccountId || accounts.length === 0) {
    return selectedAccountId
  }
  const service = await getAntigravityAccountService({ runtime: 'host' })
  return (await service.listAccounts()).activeAccountId ?? null
}

/** The saved account a start of this chat runs on: the one it is on, else the selected one. Null
 *  where agy's shared login serves it: no saved account, another sign-in method, or Windows. */
export async function antigravitySavedAccountHome(
  record: Pick<
    AgentSessionRecord,
    'accountHome' | 'accountReleasedAtFence' | 'ccSwitch' | 'launchedAccount' | 'lastTurn'
  >,
  host: {
    stateDirectory: string
    env: Readonly<Record<string, string | undefined>>
    settings: AcpHostBackendSettings
  }
): Promise<AgentSessionAccountHome | null> {
  if (
    process.platform === 'win32' ||
    record.ccSwitch ||
    !isAntigravityHostAccountHome(record.accountHome) ||
    !savedChatAuthIsPersonal(host.settings.antigravityChatAuth) ||
    envValue(host.env, 'AGY_LLM_GATEWAY_URL')?.trim() ||
    envValue(host.env, 'AGY_ADC_AUTH')?.trim()
  ) {
    return null
  }
  const accountId = await chatAccountId(
    antigravityAccountIdForHome(pinnedAgentSessionAccountHome(record))
  )
  return accountId ? antigravityAccountHome(host.stateDirectory, accountId) : null
}

const missing = (error: unknown): null => {
  if (error instanceof Error && 'code' in error && error.code === 'ENOENT') {
    return null
  }
  throw error
}

/** Links `name` to the shared entry. agy may replace a linked file with a new one, so a newer file
 *  here is saved back first; a folder of its own stays. */
async function linkShared(folder: string, shared: string, name: string): Promise<void> {
  const link = join(folder, name)
  const target = join(shared, name)
  const entry = await lstat(link).catch(missing)
  if (entry?.isSymbolicLink()) {
    if ((await readlink(link)) === target) {
      return
    }
  } else if (entry) {
    if (!entry.isFile()) {
      return
    }
    const saved = await lstat(target).catch(missing)
    if (!saved || (saved.isFile() && entry.mtimeMs > saved.mtimeMs)) {
      await copyFile(link, target)
    }
  }
  await rm(link, { force: true })
  await symlink(target, link)
}

async function linkSharedStore(home: string, userGemini: string): Promise<void> {
  const appData = join(home, APP_DATA)
  const sharedAppData = join(userGemini, APP_DATA)
  await mkdir(appData, { recursive: true, mode: 0o700 })
  await mkdir(join(userGemini, 'config'), { recursive: true })
  for (const name of SHARED_FOLDERS) {
    await mkdir(join(sharedAppData, name), { recursive: true })
  }
  for (const name of await readdir(userGemini)) {
    if (!PRIVATE_HOME_ENTRY.test(name)) {
      await linkShared(home, userGemini, name)
    }
  }
  // Linked before agy first creates it, so a new host's conversation list is shared too.
  const names = new Set([...(await readdir(sharedAppData)), SHARED_DATABASE])
  for (const name of names) {
    if (!PRIVATE_APP_DATA_ENTRY.test(name)) {
      await linkShared(appData, sharedAppData, name)
    }
  }
}

/** agy refreshes the login here itself, so only a login newly saved in Tavro replaces it. */
async function writeAccountLogin(root: string, contents: string): Promise<void> {
  const { refreshToken, accessToken } = parseAntigravityNativeCredential(contents)
  const seed = createHash('sha256')
    .update(refreshToken ?? accessToken)
    .digest('hex')
  const marker = join(root, SEEDED_LOGIN)
  const backend = createAntigravityFileLoginBackend(root)
  const current = await backend.read()
  if (current && (await readFile(marker, 'utf8').catch(missing)) === seed) {
    return
  }
  if (current?.contents !== contents) {
    await backend.write(contents, current?.contents ?? null)
  }
  await writeCredentialFileAtomic(marker, Buffer.from(seed, 'utf8'), undefined, true)
}

const preparing = new Map<string, Promise<void>>()

/** Chats of one account starting together prepare its folder one at a time. */
export function prepareAntigravityAccountHome(
  home: string,
  userHome: string,
  readLogin: () => Promise<string>
): Promise<void> {
  const run = (preparing.get(home) ?? Promise.resolve())
    .catch(() => undefined)
    .then(async () => {
      await mkdir(home, { recursive: true, mode: 0o700 })
      await linkSharedStore(home, join(userHome, '.gemini'))
      await writeAccountLogin(join(home, '..'), await readLogin())
    })
  preparing.set(home, run)
  const settled = () => {
    if (preparing.get(home) === run) {
      preparing.delete(home)
    }
  }
  void run.then(settled, settled)
  return run
}

/** Forgets a removed account's login; the shared entries are links and stay. */
export async function removeAntigravityAccountHome(
  stateDirectory: string,
  accountId: string
): Promise<void> {
  await rm(join(stateDirectory, ACCOUNT_HOMES_FOLDER, accountId), { recursive: true, force: true })
}

/** agy in one account's folder, reading its login from the file there, never the keychain. */
export function antigravityAccountLaunch(home: AgentSessionAccountHome): {
  args: string[]
  env: Record<string, string>
  account: AcpAccountBinding
} | null {
  const accountId = antigravityAccountIdForHome(home)
  if (!accountId || !isLegacyAgentSessionAccountHome(home)) {
    return null
  }
  return {
    args: ['--gemini-dir', home.path],
    env: { AGY_CLI_FORCE_FILE_TOKEN_STORAGE: 'true' },
    account: {
      pin: { accountHomeVariable: VARIABLE },
      resolve: async () => home,
      environment: (_, env) => env,
      prepare: async (env) => {
        const service = await getAntigravityAccountService({ runtime: 'host' })
        await prepareAntigravityAccountHome(home.path, antigravityUserHome(env), () =>
          service.withSavedAccountCredential(
            accountId,
            AbortSignal.timeout(LOGIN_READ_TIMEOUT_MS),
            async ({ contents }) => ({ value: contents, contents })
          )
        )
      }
    }
  }
}
