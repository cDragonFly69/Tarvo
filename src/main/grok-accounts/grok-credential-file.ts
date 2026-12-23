import { constants } from 'node:fs'
import {
  closeSync,
  fstatSync,
  lstatSync,
  openSync,
  readSync,
  renameSync,
  rmSync,
  writeSync
} from 'node:fs'
import { randomUUID } from 'node:crypto'
import { basename, dirname, join, resolve } from 'node:path'
import { isDefinitiveAbsence } from '../../shared/errors/definitive-filesystem-absence'
import { GROK_ACCOUNTS_DIR_NAME } from '../../shared/agent-accounts/grok/grok-managed-accounts'

/** Thrown when a saved account path could be redirected or replaced by a link. */
export class UntrustedGrokAccountPathError extends Error {}

const AUTH_FILE = 'auth.json'
/** Credential files stay small; anything larger is refused instead of being slurped. */
const MAX_CREDENTIAL_BYTES = 1024 * 1024
const O_NOFOLLOW = constants.O_NOFOLLOW ?? 0
const O_NONBLOCK = constants.O_NONBLOCK ?? 0

/** Throws unless the existing file is a regular file (not a link) inside its account home. */
export function assertSafeGrokAuthFile(home: string): void {
  try {
    const stat = lstatSync(join(home, AUTH_FILE))
    if (stat.isSymbolicLink() || !stat.isFile()) {
      throw new UntrustedGrokAccountPathError('Grok auth file is not a regular file')
    }
    if (stat.size > MAX_CREDENTIAL_BYTES) {
      throw new UntrustedGrokAccountPathError('Grok credential file is too large')
    }
  } catch (error) {
    if (error instanceof UntrustedGrokAccountPathError || !isDefinitiveAbsence(error)) {
      throw error
    }
  }
}

/** Read a regular file without following a final-component symlink. Missing files return null. */
export function readRegularFileTextNoFollow(filePath: string): string | null {
  let stat: ReturnType<typeof lstatSync>
  try {
    stat = lstatSync(filePath)
  } catch (error) {
    if (isDefinitiveAbsence(error)) {
      return null
    }
    throw error
  }
  if (stat.isSymbolicLink() || !stat.isFile()) {
    throw new UntrustedGrokAccountPathError('Grok credential path is not a regular file')
  }
  if (stat.size > MAX_CREDENTIAL_BYTES) {
    throw new UntrustedGrokAccountPathError('Grok credential file is too large')
  }
  const fd = openSync(filePath, constants.O_RDONLY | O_NOFOLLOW | O_NONBLOCK)
  try {
    const opened = fstatSync(fd)
    if (
      !opened.isFile() ||
      opened.isSymbolicLink() ||
      opened.size > MAX_CREDENTIAL_BYTES ||
      opened.ino !== stat.ino ||
      opened.dev !== stat.dev
    ) {
      throw new UntrustedGrokAccountPathError('Grok credential path is not a regular file')
    }
    const buffer = Buffer.alloc(opened.size)
    let offset = 0
    while (offset < opened.size) {
      const read = readSync(fd, buffer, offset, opened.size - offset, offset)
      if (read <= 0) {
        break
      }
      offset += read
    }
    return buffer.subarray(0, offset).toString('utf8')
  } finally {
    closeSync(fd)
  }
}

/** lstat each managed segment. Stop at the accounts root so /var → /private/var is not a refusal. */
function assertNoManagedSymlinkSegment(targetPath: string): void {
  let cursor = resolve(dirname(targetPath))
  while (cursor !== dirname(cursor)) {
    const stat = lstatSync(cursor)
    if (stat.isSymbolicLink() || !stat.isDirectory()) {
      throw new UntrustedGrokAccountPathError('Grok credential path is a symbolic link')
    }
    if (basename(cursor) === GROK_ACCOUNTS_DIR_NAME) {
      return
    }
    cursor = dirname(cursor)
  }
}

/** Write a credential file with 0600 and an atomic rename; links are refused first. */
export function writeFileAtomicallyOwnerOnly(targetPath: string, contents: string): void {
  assertNoManagedSymlinkSegment(targetPath)
  const parent = dirname(targetPath)
  try {
    const stat = lstatSync(targetPath)
    if (stat.isSymbolicLink() || !stat.isFile()) {
      throw new UntrustedGrokAccountPathError('Grok credential path is not a regular file')
    }
  } catch (error) {
    if (error instanceof UntrustedGrokAccountPathError || !isDefinitiveAbsence(error)) {
      throw error
    }
  }
  const tmpPath = join(parent, `.${process.pid}.${randomUUID()}.tmp`)
  let fd: number | null = null
  try {
    fd = openSync(
      tmpPath,
      constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | O_NOFOLLOW,
      0o600
    )
    writeSync(fd, contents)
    closeSync(fd)
    fd = null
    renameSync(tmpPath, targetPath)
  } catch (error) {
    if (fd !== null) {
      try {
        closeSync(fd)
      } catch {
        /* best effort */
      }
    }
    try {
      rmSync(tmpPath, { force: true })
    } catch {
      /* best effort cleanup */
    }
    throw error
  }
}
