import { chmodSync, lstatSync, mkdirSync, realpathSync, rmSync, unlinkSync } from 'node:fs'
import { isAbsolute, join, relative, resolve, sep } from 'node:path'
import { getAppEnvironment } from '../../shared/app-lifecycle/app-environment'
import { isDefinitiveAbsence } from '../../shared/errors/definitive-filesystem-absence'
import { resolveGrokHomeDir } from '../../shared/agent-hook-listener/providers/grok/grok-session-paths'
import {
  GROK_ACCOUNTS_DIR_NAME,
  GROK_ACCOUNT_ID_PATTERN
} from '../../shared/agent-accounts/grok/grok-managed-accounts'
import {
  UntrustedGrokAccountPathError,
  assertSafeGrokAuthFile,
  readRegularFileTextNoFollow,
  writeFileAtomicallyOwnerOnly
} from './grok-credential-file'

export { UntrustedGrokAccountPathError, writeFileAtomicallyOwnerOnly } from './grok-credential-file'

const AUTH_FILE = 'auth.json'
const MARKER_FILE = '.tavro-managed-grok-account'

function assertAccountId(accountId: string): void {
  if (!GROK_ACCOUNT_ID_PATTERN.test(accountId)) {
    throw new Error('Invalid Grok account id')
  }
}

function userDataAnchor(userDataPath?: string): string {
  const userData = userDataPath ?? getAppEnvironment().getPath('userData')
  return realpathSync(userData)
}

/** Root for Tavro-managed Grok account homes. Never created from a symlinked component. */
export function grokAccountsRoot(userDataPath = getAppEnvironment().getPath('userData')): string {
  return join(userDataPath, GROK_ACCOUNTS_DIR_NAME)
}

export function grokAccountHomePath(accountId: string, userDataPath?: string): string {
  assertAccountId(accountId)
  return join(grokAccountsRoot(userDataPath), accountId, 'grok')
}

export function grokAccountAuthPath(accountId: string, userDataPath?: string): string {
  return join(grokAccountHomePath(accountId, userDataPath), AUTH_FILE)
}

/** The host's own Grok home, i.e. ~/.grok or an explicit GROK_HOME override. */
export function systemGrokHomePath(env: NodeJS.ProcessEnv = process.env): string {
  return resolveGrokHomeDir(env)
}

export function systemGrokAuthPath(env: NodeJS.ProcessEnv = process.env): string {
  return join(systemGrokHomePath(env), AUTH_FILE)
}

function isPathWithin(root: string, candidate: string): boolean {
  const rel = relative(resolve(root), resolve(candidate))
  return rel.length > 0 && rel !== '..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel)
}

/** One real directory directly inside an already-canonical parent. Symlinks are refused. */
function ensureRealChildDir(parentCanonical: string, name: string, create: boolean): string {
  if (
    name.length === 0 ||
    name === '.' ||
    name === '..' ||
    name.includes('/') ||
    name.includes('\\')
  ) {
    throw new UntrustedGrokAccountPathError('Grok account path is not a real directory')
  }
  const next = join(parentCanonical, name)
  let stat: ReturnType<typeof lstatSync> | null = null
  try {
    stat = lstatSync(next)
  } catch (error) {
    if (!isDefinitiveAbsence(error)) {
      throw error
    }
  }
  if (!stat) {
    if (!create) {
      const missing = new Error('ENOENT') as NodeJS.ErrnoException
      missing.code = 'ENOENT'
      throw missing
    }
    mkdirSync(next, { mode: 0o700 })
    stat = lstatSync(next)
  }
  if (stat.isSymbolicLink() || !stat.isDirectory()) {
    throw new UntrustedGrokAccountPathError('Grok account path is a symbolic link')
  }
  const resolved = realpathSync(next)
  if (resolved !== next) {
    throw new UntrustedGrokAccountPathError('Grok account path is a symbolic link')
  }
  chmodSync(next, 0o700)
  return resolved
}

function canonicalManagedRoot(userDataPath: string | undefined, create: boolean): string {
  return ensureRealChildDir(userDataAnchor(userDataPath), GROK_ACCOUNTS_DIR_NAME, create)
}

/**
 * Validates that `accountId`'s home is a real directory under the Tavro root and that
 * the auth file is a regular file owned by this account. Returns the canonical home.
 */
export function assertOwnedGrokAccountHome(
  accountId: string,
  options: { userDataPath?: string; create?: boolean } = {}
): string {
  assertAccountId(accountId)
  const create = options.create === true
  const root = canonicalManagedRoot(options.userDataPath, create)
  const accountDir = ensureRealChildDir(root, accountId, create)
  const home = ensureRealChildDir(accountDir, 'grok', create)
  if (!isPathWithin(root, home)) {
    throw new UntrustedGrokAccountPathError('Grok account home is outside Tavro storage')
  }
  if (create) {
    writeMarker(home, accountId)
  } else {
    const marker = readMarker(home)
    if (marker !== null && marker !== accountId) {
      throw new UntrustedGrokAccountPathError('Grok account home belongs to another account')
    }
  }
  assertSafeGrokAuthFile(home)
  return home
}

/** The directory `grok login` is about to use must already be a real folder, not a link. */
export function assertRealGrokLoginHome(home: string): void {
  const stat = lstatSync(home)
  if (stat.isSymbolicLink() || !stat.isDirectory()) {
    throw new UntrustedGrokAccountPathError('Grok account home is not a real directory')
  }
}

function writeMarker(home: string, accountId: string): void {
  try {
    if (readMarker(home) === accountId) {
      return
    }
  } catch {
    // Rewrite the marker below; a wrong owner still fails the read.
  }
  writeFileAtomicallyOwnerOnly(join(home, MARKER_FILE), `${accountId}\n`)
}

function readMarker(home: string): string | null {
  try {
    return readRegularFileTextNoFollow(join(home, MARKER_FILE))?.trim() ?? null
  } catch (error) {
    if (error instanceof UntrustedGrokAccountPathError) {
      throw error
    }
    if (isDefinitiveAbsence(error)) {
      return null
    }
    throw error
  }
}

/** Read a credential file only if it is a regular file inside an owned home. */
export function readAuthFileText(home: string): string | null {
  assertRealGrokLoginHome(home)
  assertSafeGrokAuthFile(home)
  return readRegularFileTextNoFollow(join(home, AUTH_FILE))
}

function refuseIfTouchesHostGrok(targetDir: string, env: NodeJS.ProcessEnv = process.env): void {
  let hostHome: string
  try {
    hostHome = realpathSync(systemGrokHomePath(env))
  } catch (error) {
    if (isDefinitiveAbsence(error)) {
      return
    }
    throw error
  }
  if (
    targetDir === hostHome ||
    isPathWithin(targetDir, hostHome) ||
    isPathWithin(hostHome, targetDir)
  ) {
    throw new UntrustedGrokAccountPathError('Refusing to change the computer Grok login')
  }
}

/**
 * Removes one account's home. A symlinked name is unlinked and never followed.
 * The host ~/.grok directory is never deleted.
 */
export function removeGrokAccountHome(accountId: string, userDataPath?: string): void {
  assertAccountId(accountId)
  const root = canonicalManagedRoot(userDataPath, false)
  const accountDir = join(root, accountId)
  let stat: ReturnType<typeof lstatSync>
  try {
    stat = lstatSync(accountDir)
  } catch (error) {
    if (isDefinitiveAbsence(error)) {
      return
    }
    throw error
  }
  if (stat.isSymbolicLink()) {
    unlinkSync(accountDir)
    return
  }
  if (!stat.isDirectory()) {
    throw new UntrustedGrokAccountPathError('Grok account folder is not a real directory')
  }
  const canonical = realpathSync(accountDir)
  if (canonical !== accountDir || !isPathWithin(root, canonical)) {
    throw new UntrustedGrokAccountPathError('Grok account folder is outside Tavro storage')
  }
  refuseIfTouchesHostGrok(canonical)
  const homeLink = join(canonical, 'grok')
  try {
    if (lstatSync(homeLink).isSymbolicLink()) {
      unlinkSync(homeLink)
    }
  } catch (error) {
    if (!isDefinitiveAbsence(error)) {
      throw error
    }
  }
  const authLink = join(homeLink, AUTH_FILE)
  try {
    if (lstatSync(authLink).isSymbolicLink()) {
      unlinkSync(authLink)
    }
  } catch (error) {
    if (!isDefinitiveAbsence(error)) {
      throw error
    }
  }
  rmSync(canonical, { recursive: true, force: true })
}
