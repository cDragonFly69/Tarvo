// Copies the active account's auth files into a writable Shield profile directory so Seatbelt
// sandboxes (e.g. Grok) can read/write state without failing with FS_PERMISSION_DENIED.
// Every write is boundary-checked against symlinks (lstat on each segment + O_NOFOLLOW + rename).

import { randomUUID } from 'node:crypto'
import { constants } from 'node:fs'
import { lstat, mkdir, open, realpath, rename, unlink } from 'node:fs/promises'
import { homedir } from 'node:os'
import { isAbsolute, join, relative, resolve, sep } from 'node:path'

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

async function verifiedDir(canonicalRoot: string, dir: string): Promise<string | null> {
  if (!isInside(canonicalRoot, dir)) {
    return null
  }
  const stat = await lstat(dir).catch(() => null)
  if (!stat || stat.isSymbolicLink() || !stat.isDirectory()) {
    return null
  }
  const resolved = await realpath(dir).catch(() => null)
  return resolved === dir ? resolved : null
}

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

async function writePrivate(root: string, target: string, data: Buffer): Promise<void> {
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

export async function syncShieldAccountCredentials(
  agent: string,
  profileDir: string,
  options: ShieldCredentialSyncOptions = {}
): Promise<ShieldCredentialSyncResult> {
  const result: ShieldCredentialSyncResult = { copied: [], skipped: [] }
  if (agent !== 'grok') {
    return result
  }
  const home = hostHomeDir(options.hostHome)
  const source = options.sourceHome || join(home, '.grok')
  await copyIfPresent(profileDir, join(source, GROK_AUTH), join(profileDir, GROK_AUTH), result)
  await copyIfPresent(
    profileDir,
    join(source, GROK_AUTH),
    join(profileDir, '.grok', GROK_AUTH),
    result
  )
  await copyIfPresent(profileDir, join(source, GROK_CONFIG), join(profileDir, GROK_CONFIG), result)
  await copyIfPresent(
    profileDir,
    join(source, GROK_SETTINGS),
    join(profileDir, GROK_SETTINGS),
    result
  )
  return result
}
