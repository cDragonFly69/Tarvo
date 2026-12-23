import {
  chmodSync,
  closeSync,
  lstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  writeSync
} from 'node:fs'
import { randomUUID } from 'node:crypto'
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { getAppEnvironment } from '../../shared/app-lifecycle/app-environment'
import { isDefinitiveAbsence } from '../../shared/errors/definitive-filesystem-absence'
import { resolveGrokHomeDir } from '../../shared/agent-hook-listener/providers/grok/grok-session-paths'
import {
  GROK_ACCOUNTS_DIR_NAME,
  GROK_ACCOUNT_ID_PATTERN
} from '../../shared/agent-accounts/grok/grok-managed-accounts'

/** Thrown when a saved account path could be redirected or replaced by a link. */
export class UntrustedGrokAccountPathError extends Error {}

const AUTH_FILE = 'auth.json'
const MARKER_FILE = '.tavro-managed-grok-account'

function assertAccountId(accountId: string): void {
  if (!GROK_ACCOUNT_ID_PATTERN.test(accountId)) {
    throw new Error('Invalid Grok account id')
  }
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

/** Walks from `candidate` up to `stop`, refusing any symlinked component in between. */
function assertNoLinkComponent(stop: string, candidate: string): void {
  const stopResolved = resolve(stop)
  let cursor = resolve(candidate)
  while (cursor !== stopResolved && cursor !== dirname(cursor)) {
    try {
      const stat = lstatSync(cursor)
      if (stat.isSymbolicLink()) {
        throw new UntrustedGrokAccountPathError('Grok account path is a symbolic link')
      }
    } catch (error) {
      if (!isDefinitiveAbsence(error)) {
        throw error
      }
    }
    cursor = dirname(cursor)
  }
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
  const root = grokAccountsRoot(options.userDataPath)
  const home = grokAccountHomePath(accountId, options.userDataPath)

  if (options.create) {
    mkdirSync(root, { recursive: true, mode: 0o700 })
    // Walk the same spelling the caller used: /var vs /private/var on macOS would otherwise misread.
    assertNoLinkComponent(root, home)
    mkdirSync(home, { recursive: true, mode: 0o700 })
  }

  let canonicalRoot: string
  let canonicalHome: string
  try {
    canonicalRoot = realpathSync(root)
    canonicalHome = realpathSync(home)
  } catch (error) {
    if (isDefinitiveAbsence(error)) {
      throw error
    }
    throw new UntrustedGrokAccountPathError('Grok account home is unreadable')
  }
  if (!isPathWithin(canonicalRoot, canonicalHome)) {
    throw new UntrustedGrokAccountPathError('Grok account home is outside Tavro storage')
  }
  if (canonicalHome !== resolve(home) && canonicalHome !== home) {
    // A link in the tree resolves elsewhere even when still under the root.
    assertNoLinkComponent(canonicalRoot, canonicalHome)
  }
  const homeStat = lstatSync(home)
  if (!homeStat.isDirectory() || homeStat.isSymbolicLink()) {
    throw new UntrustedGrokAccountPathError('Grok account home is not a real directory')
  }
  if (options.create) {
    writeMarker(home, accountId)
  } else {
    const marker = readMarker(home)
    if (marker !== null && marker !== accountId) {
      throw new UntrustedGrokAccountPathError('Grok account home belongs to another account')
    }
  }
  return canonicalHome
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
    const stat = lstatSync(join(home, MARKER_FILE))
    if (!stat.isFile() || stat.isSymbolicLink()) {
      throw new UntrustedGrokAccountPathError('Grok account marker is not a regular file')
    }
    return readFileSync(join(home, MARKER_FILE), 'utf-8').trim()
  } catch (error) {
    if (isDefinitiveAbsence(error)) {
      return null
    }
    throw error
  }
}

/** Throws unless the existing file is a regular file (not a link) inside its account home. */
export function assertSafeGrokAuthFile(home: string): void {
  try {
    const stat = lstatSync(join(home, AUTH_FILE))
    if (stat.isSymbolicLink() || !stat.isFile()) {
      throw new UntrustedGrokAccountPathError('Grok auth file is not a regular file')
    }
  } catch (error) {
    if (!isDefinitiveAbsence(error)) {
      throw error
    }
  }
}

/** Write a credential file with 0600 and an atomic rename; links are refused first. */
export function writeFileAtomicallyOwnerOnly(targetPath: string, contents: string): void {
  try {
    const stat = lstatSync(targetPath)
    if (stat.isSymbolicLink() || !stat.isFile()) {
      throw new UntrustedGrokAccountPathError('Grok credential path is not a regular file')
    }
  } catch (error) {
    if (!isDefinitiveAbsence(error)) {
      throw error
    }
  }
  const tmpPath = `${targetPath}.${process.pid}.${randomUUID()}.tmp`
  try {
    const fd = openSync(tmpPath, 'w', 0o600)
    try {
      writeSync(fd, contents)
    } finally {
      closeSync(fd)
    }
    chmodSync(tmpPath, 0o600)
    renameSync(tmpPath, targetPath)
    chmodSync(targetPath, 0o600)
  } catch (error) {
    try {
      rmSync(tmpPath, { force: true })
    } catch {
      /* best effort cleanup */
    }
    throw error
  }
}

/** Read a credential file only if it is a regular file inside an owned home. */
export function readAuthFileText(home: string): string | null {
  assertSafeGrokAuthFile(home)
  try {
    return readFileSync(join(home, AUTH_FILE), 'utf-8')
  } catch (error) {
    if (isDefinitiveAbsence(error)) {
      return null
    }
    throw error
  }
}

/** Removes one account's home and marker. Never touches the system ~/.grok. */
export function removeGrokAccountHome(accountId: string, userDataPath?: string): void {
  const home = assertOwnedGrokAccountHome(accountId, { userDataPath })
  const canonicalRoot = realpathSync(grokAccountsRoot(userDataPath))
  const accountDir = dirname(home)
  if (!isPathWithin(canonicalRoot, accountDir)) {
    throw new UntrustedGrokAccountPathError('Grok account folder is outside Tavro storage')
  }
  rmSync(accountDir, { recursive: true, force: true })
}
