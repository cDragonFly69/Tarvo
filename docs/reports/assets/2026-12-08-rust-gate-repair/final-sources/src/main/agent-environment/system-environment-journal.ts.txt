import { constants, type Stats } from 'node:fs'
import { createHash } from 'node:crypto'
import { lstat, mkdir, open, unlink } from 'node:fs/promises'
import { dirname, isAbsolute, join, parse, resolve } from 'node:path'
import { homedir } from 'node:os'
import type { SystemEnvironmentRestore } from '../../shared/agent-environment/agent-environment-types'
import { bestEffortFsyncDirectory } from '../../shared/secure-storage/secure-file-async-write'
import { stageCredentialFile } from '../credentials/credential-file-io'
import { withManagedHookInstallLock } from '../agent-hooks/installation/locking/managed-hook-install-lock'
import { readManagedHookHostIdentity } from '../agent-hooks/installation/locking/managed-hook-owner-identity'
import { readLocalFileBounded } from '../filesystem/local-file-io/local-regular-file-read'
import {
  isSystemEnvironmentRecord,
  parseSystemEnvironmentRestore,
  SYSTEM_ENVIRONMENT_MAX_BYTES
} from './system-environment-codec'
import {
  createSystemEnvironmentWriteGuard,
  type SystemEnvironmentWriteGuard
} from './system-environment-write-guard'

export type SystemEnvironmentLock = <T>(
  path: string,
  hostIdentity: string,
  operation: () => Promise<T>
) => Promise<T>
export type SystemEnvironmentHostIdentity = () => Promise<string>

export const withSystemEnvironmentLock: SystemEnvironmentLock = (path, host, operation) =>
  withManagedHookInstallLock(dirname(path), undefined, operation, host)

function transactionLockPath(path: string): string {
  return join(dirname(path), '.tavro', 'managed-hook-install.lock')
}

export async function readSystemEnvironmentHostIdentity(): Promise<string> {
  const identity = await readManagedHookHostIdentity()
  if (identity.startsWith('runtime:')) {
    throw new Error('A persistent system environment host identity is unavailable')
  }
  return identity
}

export function systemEnvironmentJournalPath(): string {
  // The host user's OS preferences have one owner across profiles and all three agents.
  return join(homedir(), '.tavro', 'agent-environment', 'restore.json')
}

async function optionalStat(path: string): Promise<Stats | null> {
  try {
    return await lstat(path)
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') {
      return null
    }
    throw new Error('Could not inspect the system environment restore path')
  }
}

async function assertSafeDirectory(directory: string, create: boolean): Promise<void> {
  const parent = dirname(directory)
  if (parent !== directory) {
    await assertSafeDirectory(parent, create)
  }
  const stat = await optionalStat(directory)
  if (stat) {
    if (!stat.isDirectory() || stat.isSymbolicLink()) {
      throw new Error('System environment restore directories must not be symbolic links')
    }
    return
  }
  if (!create) {
    return
  }
  try {
    await mkdir(directory, { mode: 0o700 })
  } catch (error) {
    if (!(error instanceof Error && 'code' in error && error.code === 'EEXIST')) {
      throw error
    }
  }
  const created = await optionalStat(directory)
  if (!created?.isDirectory() || created.isSymbolicLink()) {
    throw new Error('Could not safely create the system environment restore directory')
  }
}

async function assertSafePath(path: string): Promise<Stats | null> {
  await assertSafeDirectory(dirname(path), false)
  const stat = await optionalStat(path)
  if (stat && (!stat.isFile() || stat.isSymbolicLink() || stat.nlink !== 1)) {
    throw new Error('System environment restore record must be a regular unlinked file')
  }
  return stat
}

export async function assertSystemEnvironmentStorage(path: string): Promise<void> {
  if (!isAbsolute(path) || parse(path).root === resolve(path)) {
    throw new Error('Invalid system environment storage path')
  }
  await assertSafeDirectory(dirname(resolve(path)), true)
  await assertSafePath(resolve(path))
  const lock = await optionalStat(`${resolve(path)}.lock`)
  if (lock && (!lock.isDirectory() || lock.isSymbolicLink())) {
    throw new Error('Invalid system environment storage lock')
  }
}

async function readJournal(
  path: string,
  hostIdentity: SystemEnvironmentHostIdentity
): Promise<SystemEnvironmentRestore | null> {
  const stat = await assertSafePath(path)
  if (!stat) {
    return null
  }
  if (stat.size > SYSTEM_ENVIRONMENT_MAX_BYTES) {
    throw new Error('System environment restore record exceeds its size limit')
  }
  const handle = await open(
    path,
    constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0)
  )
  let parsed: unknown
  try {
    const opened = await handle.stat()
    if (
      !opened.isFile() ||
      opened.dev !== stat.dev ||
      opened.ino !== stat.ino ||
      opened.nlink !== 1
    ) {
      throw new Error('System environment restore record changed while opening it')
    }
    const contents = await readLocalFileBounded(handle, SYSTEM_ENVIRONMENT_MAX_BYTES, opened.size)
    parsed = JSON.parse(contents.toString('utf8'))
  } catch {
    throw new Error('System environment restore record is invalid; it was preserved')
  } finally {
    await handle.close()
  }
  if (
    !isSystemEnvironmentRecord(parsed) ||
    Object.keys(parsed).length !== 3 ||
    parsed.version !== 1 ||
    typeof parsed.host !== 'string' ||
    !/^[0-9a-f]{64}$/.test(parsed.host) ||
    !Object.hasOwn(parsed, 'record')
  ) {
    throw new Error('System environment restore record is invalid; it was preserved')
  }
  if (parsed.host !== (await hostIdentity())) {
    throw new Error('System environment restore record belongs to another host; it was preserved')
  }
  return parseSystemEnvironmentRestore(parsed.record)
}

export class SystemEnvironmentJournal {
  private expected: SystemEnvironmentRestore | null = null

  private constructor(
    private readonly path: string,
    private readonly lockStat: Stats,
    private readonly host: string
  ) {}

  static async exists(path: string): Promise<boolean> {
    if (!isAbsolute(path) || parse(path).root === resolve(path)) {
      throw new Error('Invalid system environment restore path')
    }
    return (await assertSafePath(resolve(path))) !== null
  }

  static async locked<T>(
    path: string,
    lock: SystemEnvironmentLock,
    hostIdentity: SystemEnvironmentHostIdentity,
    operation: (journal: SystemEnvironmentJournal) => Promise<T>
  ): Promise<T> {
    const resolvedPath = resolve(path)
    await assertSystemEnvironmentStorage(path)
    const lockPath = transactionLockPath(resolvedPath)
    await assertSafeDirectory(dirname(lockPath), true)
    const existingLock = await optionalStat(lockPath)
    if (
      existingLock &&
      (!existingLock.isFile() ||
        existingLock.isSymbolicLink() ||
        existingLock.size > SYSTEM_ENVIRONMENT_MAX_BYTES)
    ) {
      throw new Error('Invalid system environment restore lock')
    }
    const identity = await hostIdentity()
    if (!identity || identity.length > 1024 || identity.startsWith('runtime:')) {
      throw new Error('A persistent system environment host identity is unavailable')
    }
    const host = createHash('sha256').update(identity).digest('hex')
    return lock(resolvedPath, host, async () => {
      const lockStat = await optionalStat(lockPath)
      if (!lockStat?.isFile() || lockStat.isSymbolicLink()) {
        throw new Error('System environment restore lock is unavailable')
      }
      const journal = new SystemEnvironmentJournal(resolvedPath, lockStat, host)
      journal.expected = await readJournal(resolvedPath, async () => host)
      return operation(journal)
    })
  }

  read(): SystemEnvironmentRestore | null {
    return this.expected === null ? null : parseSystemEnvironmentRestore(this.expected)
  }

  async writeGuard(): Promise<SystemEnvironmentWriteGuard> {
    await this.assertOwnership()
    const guard = await createSystemEnvironmentWriteGuard(this.path, transactionLockPath(this.path))
    await this.assertOwnership()
    return guard
  }

  async assertOwnership(): Promise<void> {
    await assertSafeDirectory(dirname(transactionLockPath(this.path)), false)
    const currentLock = await optionalStat(transactionLockPath(this.path))
    if (
      !currentLock?.isFile() ||
      currentLock.isSymbolicLink() ||
      currentLock.dev !== this.lockStat.dev ||
      currentLock.ino !== this.lockStat.ino
    ) {
      throw new Error('System environment restore lock was lost; the record was preserved')
    }
    if (
      JSON.stringify(await readJournal(this.path, async () => this.host)) !==
      JSON.stringify(this.expected)
    ) {
      throw new Error('System environment restore ownership changed; the record was preserved')
    }
  }

  async write(record: SystemEnvironmentRestore): Promise<void> {
    const parsed = parseSystemEnvironmentRestore(record)
    await this.assertOwnership()
    const envelope = { version: 1, host: this.host, record: parsed }
    const written = await stageCredentialFile(this.path, JSON.stringify(envelope), {
      durable: true,
      createDirectory: true,
      requirePrivateWindowsFile: true
    })
    if (!written) {
      throw new Error('Could not securely save the system environment restore record')
    }
    this.expected = parsed
    await this.assertOwnership()
  }

  async remove(): Promise<void> {
    await this.assertOwnership()
    await unlink(this.path)
    this.expected = null
    await bestEffortFsyncDirectory(dirname(this.path))
  }
}
