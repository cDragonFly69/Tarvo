/**
 * 备份快照的原子持久化读写（临时文件 rename，权限 0600）。
 */
import { randomUUID } from 'node:crypto'
import { chmod, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { dirname, isAbsolute, join, relative, resolve } from 'node:path'
import type { MuyuEnvironmentBackupSummary } from '../../../shared/muyu/environment-check/environment-check-types'
import type {
  BackupEntry,
  BackupTarget,
  PersistedBackups,
  TargetKind,
  TargetSpec
} from './environment-check-backup-model'
import { isItemId } from './environment-check-backup-model'

const STORE_FILE_NAME = 'fix-backups.json'

export function backupStorePath(backupRoot: string): string {
  const root = resolve(backupRoot)
  const file = resolve(root, STORE_FILE_NAME)
  const rel = relative(root, file)
  if (!rel || rel.startsWith('..') || isAbsolute(rel)) {
    throw new Error('Backup store path escapes its directory')
  }
  return file
}

function parseTarget(raw: unknown): BackupTarget | null {
  if (!raw || typeof raw !== 'object') {
    return null
  }
  const record = raw as Record<string, unknown>
  const value = record.value
  const validValue =
    value === null ||
    typeof value === 'string' ||
    (Array.isArray(value) && value.every((entry) => typeof entry === 'string'))
  if (
    typeof record.kind !== 'string' ||
    typeof record.path !== 'string' ||
    typeof record.existed !== 'boolean' ||
    typeof record.summary !== 'string' ||
    !validValue
  ) {
    return null
  }
  return {
    kind: record.kind as TargetKind,
    path: record.path,
    existed: record.existed,
    value: value as string | string[] | null,
    summary: record.summary
  }
}

function parseSnapshot(raw: string): BackupEntry[] {
  try {
    const parsed = JSON.parse(raw) as Partial<PersistedBackups>
    if (parsed.version !== 1 || !Array.isArray(parsed.entries)) {
      return []
    }
    const entries: BackupEntry[] = []
    for (const candidate of parsed.entries) {
      if (!candidate || typeof candidate !== 'object') {
        continue
      }
      const entry = candidate as Record<string, unknown>
      if (
        !isItemId(entry.itemId) ||
        typeof entry.backedUpAt !== 'number' ||
        !Number.isFinite(entry.backedUpAt) ||
        typeof entry.summary !== 'string' ||
        !Array.isArray(entry.targets)
      ) {
        continue
      }
      const targets = entry.targets.map(parseTarget).filter((target) => target !== null)
      entries.push({
        itemId: entry.itemId,
        backedUpAt: entry.backedUpAt,
        summary: entry.summary,
        targets
      })
    }
    return entries
  } catch {
    return []
  }
}

export async function readEntries(backupRoot: string): Promise<BackupEntry[]> {
  try {
    return parseSnapshot(await readFile(backupStorePath(backupRoot), 'utf8'))
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return []
    }
    throw error
  }
}

export async function writeEntries(backupRoot: string, entries: BackupEntry[]): Promise<void> {
  const filePath = backupStorePath(backupRoot)
  const directory = dirname(filePath)
  await mkdir(directory, { recursive: true, mode: 0o700 })
  const tempPath = join(directory, `.${STORE_FILE_NAME}.${process.pid}.${randomUUID()}.tmp`)
  const payload = `${JSON.stringify({ version: 1, entries } satisfies PersistedBackups, null, 2)}\n`
  try {
    await writeFile(tempPath, payload, { encoding: 'utf8', mode: 0o600, flag: 'wx' })
    await chmod(tempPath, 0o600).catch(() => undefined)
    await rename(tempPath, filePath)
    await chmod(filePath, 0o600).catch(() => undefined)
  } catch (error) {
    await rm(tempPath, { force: true }).catch(() => undefined)
    throw error
  }
}

function summarizeValue(value: string | string[] | null): string {
  if (value === null) {
    return 'not set'
  }
  const text = (Array.isArray(value) ? value.join(', ') : value)
    .replace(/\b[A-Za-z][A-Za-z0-9+.-]*:\/\/\S+/g, '[redacted]')
    .replace(/\s+/g, ' ')
    .trim()
  return text.length > 80 ? `${text.slice(0, 77)}…` : text
}

export function describeTarget(
  spec: TargetSpec,
  existed: boolean,
  value: string | string[] | null
): string {
  return `${spec.label}: ${existed ? summarizeValue(value) : 'not set before fix'}`
}

export function summarizeEntries(entries: BackupEntry[]): MuyuEnvironmentBackupSummary[] {
  return entries.map((entry) => ({
    itemId: entry.itemId,
    backedUpAt: entry.backedUpAt,
    summary: entry.summary
  }))
}
