// Narrows the signed-in active account into a VM-isolated profile: only the active account's auth
// files are copied (never other accounts, never unrelated host files). The container's HOME is the
// bound profile, so every agent looks for its login under those minimal paths.
// The profile dir is mounted read-write into the container, so every write is boundary-checked
// against symlinks the container may have planted (lstat on each segment + O_NOFOLLOW + rename).

import { randomUUID } from 'node:crypto'
import { constants } from 'node:fs'
import { lstat, mkdir, open, realpath, rename, unlink } from 'node:fs/promises'
import { homedir } from 'node:os'
import { isAbsolute, join, relative, resolve, sep } from 'node:path'
import { readActiveClaudeKeychainCredentialsStrict } from '../../../claude-accounts/runtime-auth/keychain'

const AGY_TOKEN = 'antigravity-oauth-token'
const AGY_UNIFIED_TOKEN = 'antigravity-oauth-token-unified'
const AGY_SESSION_FLAG = 'antigravity-oauth-token-unified-session'
const AGY_SETTINGS = 'settings.json'
const CLAUDE_CREDENTIALS = '.credentials.json'
const CLAUDE_CONFIG = '.claude.json'
const CODEX_AUTH = 'auth.json'
const GROK_AUTH = 'auth.json'
const GROK_CONFIG = 'config.json'
const GROK_SETTINGS = 'settings.json'
const MAX_CREDENTIAL_BYTES = 1024 * 1024
const O_NOFOLLOW = constants.O_NOFOLLOW ?? 0
const O_NONBLOCK = constants.O_NONBLOCK ?? 0

export type ShieldCredentialSyncResult = {
  copied: string[]
  skipped: string[]
}

export type ShieldCredentialSyncOptions = {
  /** Explicit source account directory (managed Claude/Codex homes); defaults to host home dot-dir. */
  sourceHome?: string
  hostHome?: string
}

function hostHomeDir(explicit?: string): string {
  return explicit || process.env.HOME || process.env.USERPROFILE || homedir()
}

function isMissing(error: unknown): boolean {
  return (
    error instanceof Error && 'code' in error && (error as NodeJS.ErrnoException).code === 'ENOENT'
  )
}

function isInside(root: string, candidate: string): boolean {
  const rel = relative(root, candidate)
  return rel !== '' && rel !== '..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel)
}

function isSymlinkOrNonDir(stat: Awaited<ReturnType<typeof lstat>>): boolean {
  return stat.isSymbolicLink() || !stat.isDirectory()
}

/** Realpath of `dir` when it stays strictly inside the canonical profile root and is a real dir. */
async function verifiedDir(canonicalRoot: string, dir: string): Promise<string | null> {
  if (!isInside(canonicalRoot, dir)) {
    return null
  }
  const stat = await lstat(dir).catch(() => null)
  if (!stat || isSymlinkOrNonDir(stat)) {
    return null
  }
  const resolved = await realpath(dir).catch(() => null)
  return resolved === dir ? resolved : null
}

/** Refuse symlinks, FIFOs and oversized files; never follow a link or block on a special file. */
async function readOptional(file: string): Promise<Buffer | null> {
  try {
    const stat = await lstat(file)
    if (stat.isSymbolicLink() || !stat.isFile()) {
      return null
    }
    const handle = await open(file, constants.O_RDONLY | O_NOFOLLOW | O_NONBLOCK)
    try {
      const opened = await handle.stat()
      if (!opened.isFile() || opened.size > MAX_CREDENTIAL_BYTES) {
        return null
      }
      const data = await handle.readFile()
      return data.byteLength <= MAX_CREDENTIAL_BYTES ? data : null
    } finally {
      await handle.close().catch(() => undefined)
    }
  } catch {
    return null
  }
}

/** Write through an exclusive temp file in the verified parent, then atomically rename over target. */
async function writePrivate(root: string, target: string, data: Buffer): Promise<void> {
  // `target` may sit under a symlinked system prefix (/var -> /private/var); compare only
  // segments below the canonical profile root, which is the container-writable boundary.
  const canonicalRoot = await realpath(root).catch(() => null)
  if (!canonicalRoot) {
    throw new Error('shield credential sync refused missing profile root')
  }
  const relativeTarget = relative(resolve(root), resolve(target))
  const segments = relativeTarget.split(sep).filter(Boolean)
  if (
    relativeTarget === '' ||
    relativeTarget === '..' ||
    relativeTarget.startsWith(`..${sep}`) ||
    isAbsolute(relativeTarget) ||
    segments.some((segment) => segment === '..' || segment === '')
  ) {
    throw new Error('shield credential sync refused target outside profile')
  }
  const leaf = segments.at(-1) ?? ''
  const refused = (): never => {
    throw new Error('shield credential sync refused unsafe target')
  }
  let parent = canonicalRoot
  // Validate each existing ancestor before creating anything; any symlink or non-dir segment aborts.
  for (const segment of segments.slice(0, -1)) {
    const next = join(parent, segment)
    const stat = await lstat(next).catch((error) => (isMissing(error) ? null : undefined))
    if (stat === null) {
      await mkdir(next, { mode: 0o700 }).catch(refused)
    } else if (!stat || stat.isSymbolicLink() || !stat.isDirectory()) {
      refused()
    }
    parent = (await verifiedDir(canonicalRoot, next)) ?? refused()
  }
  const safeTarget = join(parent, leaf)
  try {
    const existing = await lstat(safeTarget)
    if (existing.isSymbolicLink() || !existing.isFile()) {
      throw new Error('shield credential sync refused non-regular target')
    }
  } catch (error) {
    if (!isMissing(error)) {
      throw error
    }
  }
  const temp = join(parent, `.${randomUUID()}.shield-tmp`)
  let handle: Awaited<ReturnType<typeof open>> | null = null
  try {
    handle = await open(
      temp,
      constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | O_NOFOLLOW,
      0o600
    )
    await handle.writeFile(data)
    await handle.chmod(0o600)
    await handle.close()
    handle = null
    await rename(temp, safeTarget)
  } catch (error) {
    await handle?.close().catch(() => undefined)
    await unlink(temp).catch(() => undefined)
    throw error
  }
}

async function copyIfPresent(
  root: string,
  source: string,
  target: string,
  result: ShieldCredentialSyncResult
): Promise<void> {
  const data = await readOptional(source)
  if (!data) {
    result.skipped.push(target)
    return
  }
  try {
    await writePrivate(root, target, data)
  } catch {
    result.skipped.push(target)
    return
  }
  if (!result.copied.includes(target)) {
    result.copied.push(target)
  }
}

async function copyClaudeKeychainCredential(
  root: string,
  sourceHome: string | undefined,
  result: ShieldCredentialSyncResult
): Promise<void> {
  if (process.platform !== 'darwin') {
    return
  }
  // Managed accounts must only read their own config-scoped Keychain entry, never system default.
  const raw = await readActiveClaudeKeychainCredentialsStrict(sourceHome).catch(() => null)
  if (!raw) {
    return
  }
  const target = join(root, CLAUDE_CREDENTIALS)
  try {
    await writePrivate(root, target, Buffer.from(raw, 'utf8'))
  } catch {
    result.skipped.push(target)
    return
  }
  if (!result.copied.includes(target)) {
    result.copied.push(target)
  }
}

/**
 * Sync the active account's sign-in state into an isolation profile directory.
 * `agent` is one of claude | codex | antigravity (unknown agents sync nothing).
 */
export async function syncShieldVmCredentials(
  agent: string,
  profileDir: string,
  options: ShieldCredentialSyncOptions = {}
): Promise<ShieldCredentialSyncResult> {
  const result: ShieldCredentialSyncResult = { copied: [], skipped: [] }
  const home = hostHomeDir(options.hostHome)
  const root = profileDir
  switch (agent) {
    case 'antigravity': {
      // agy reads its own login from ~/.gemini/antigravity-cli (or a Tavro-managed GEMINI_HOME
      // passed via sourceHome) and its settings.json from the same folder.
      const sourceGemini = options.sourceHome || join(home, '.gemini')
      const sourceCli = join(sourceGemini, 'antigravity-cli')
      const targetGemini = join(root, '.gemini')
      await copyIfPresent(
        root,
        join(sourceCli, AGY_TOKEN),
        join(targetGemini, 'antigravity-cli', AGY_TOKEN),
        result
      )
      await copyIfPresent(
        root,
        join(sourceCli, AGY_UNIFIED_TOKEN),
        join(targetGemini, 'antigravity-cli', AGY_UNIFIED_TOKEN),
        result
      )
      await copyIfPresent(
        root,
        join(sourceCli, AGY_SESSION_FLAG),
        join(targetGemini, 'antigravity-cli', AGY_SESSION_FLAG),
        result
      )
      await copyIfPresent(
        root,
        join(sourceCli, AGY_SETTINGS),
        join(targetGemini, 'antigravity-cli', AGY_SETTINGS),
        result
      )
      await copyIfPresent(
        root,
        join(sourceGemini, 'settings.json'),
        join(targetGemini, 'settings.json'),
        result
      )
      break
    }
    case 'claude': {
      const source = options.sourceHome || join(home, '.claude')
      await copyIfPresent(
        root,
        join(source, CLAUDE_CREDENTIALS),
        join(root, CLAUDE_CREDENTIALS),
        result
      )
      await copyIfPresent(root, join(source, CLAUDE_CONFIG), join(root, CLAUDE_CONFIG), result)
      if (!result.copied.some((file) => file.endsWith(CLAUDE_CREDENTIALS))) {
        await copyClaudeKeychainCredential(root, options.sourceHome, result)
      }
      break
    }
    case 'codex': {
      // Only auth.json: the host config.toml carries app-side settings
      // (e.g. service_tier = "default") that Codex CLI rejects, a broken launch.
      const source = options.sourceHome || join(home, '.codex')
      await copyIfPresent(root, join(source, CODEX_AUTH), join(root, CODEX_AUTH), result)
      break
    }
    case 'grok': {
      const source = options.sourceHome || join(home, '.grok')
      await copyIfPresent(root, join(source, GROK_AUTH), join(root, GROK_AUTH), result)
      await copyIfPresent(root, join(source, GROK_AUTH), join(root, '.grok', GROK_AUTH), result)
      await copyIfPresent(root, join(source, GROK_CONFIG), join(root, GROK_CONFIG), result)
      await copyIfPresent(root, join(source, GROK_SETTINGS), join(root, GROK_SETTINGS), result)
      break
    }
    default:
      break
  }
  return result
}
