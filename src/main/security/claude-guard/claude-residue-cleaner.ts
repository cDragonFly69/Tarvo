import { copyFile, cp, lstat, mkdir, readdir, readFile, rm, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import type {
  ClaudeResidueCleanResult,
  ClaudeResidueInspectionResult,
  ClaudeResidueItem,
  ClaudeResidueItemCategory
} from '../../../shared/security/claude-guard-types'
import { durableWriteTempPath, writeFileDurable } from '../../filesystem/durable-file-write'

type ResidueDirSpec = {
  readonly id: string
  readonly dirName: string
  readonly category: ClaudeResidueItemCategory
  readonly description: string
}

type ResidueFieldSpec = {
  readonly id: string
  readonly fieldName: string
  readonly category: ClaudeResidueItemCategory
  readonly description: string
}

const RESIDUE_DIRS: readonly ResidueDirSpec[] = [
  {
    id: 'dir:telemetry',
    dirName: 'telemetry',
    category: 'usage-cache-dir',
    description: '历史使用记录缓存目录'
  },
  {
    id: 'dir:statsig',
    dirName: 'statsig',
    category: 'feature-cache-dir',
    description: '功能实验缓存目录'
  }
]

const RESIDUE_CONFIG_FIELDS: readonly ResidueFieldSpec[] = [
  {
    id: 'field:oauthAccount',
    fieldName: 'oauthAccount',
    category: 'account-link-field',
    description: '旧账号登录关联记录'
  },
  {
    id: 'field:userID',
    fieldName: 'userID',
    category: 'device-id-field',
    description: '旧设备用户编号'
  },
  {
    id: 'field:anonymousId',
    fieldName: 'anonymousId',
    category: 'anonymous-id-field',
    description: '旧设备匿名标识'
  },
  {
    id: 'field:cachedStatsigGates',
    fieldName: 'cachedStatsigGates',
    category: 'feature-cache-field',
    description: '旧账号功能开关缓存'
  }
]

export type ClaudeResiduePathsOptions = {
  userHome?: string
  claudeDir?: string
  claudeJsonPath?: string
  now?: () => number
}

function resolvePaths(options?: ClaudeResiduePathsOptions): {
  claudeDir: string
  claudeJsonPath: string
} {
  const home = options?.userHome ?? homedir()
  return {
    claudeDir: options?.claudeDir ?? join(home, '.claude'),
    claudeJsonPath: options?.claudeJsonPath ?? join(home, '.claude.json')
  }
}

async function computePathSizeBytes(targetPath: string, depth = 0): Promise<number> {
  if (depth > 12) {
    return 0
  }
  let info
  try {
    info = await lstat(targetPath)
  } catch {
    return 0
  }
  if (info.isSymbolicLink()) {
    return 0
  }
  if (info.isFile()) {
    return info.size
  }
  if (!info.isDirectory()) {
    return 0
  }
  let total = 0
  let entries: string[]
  try {
    entries = await readdir(targetPath)
  } catch {
    return 0
  }
  for (const name of entries) {
    total += await computePathSizeBytes(join(targetPath, name), depth + 1)
  }
  return total
}

async function readJsonRecordSafe(filePath: string): Promise<Record<string, unknown> | null> {
  let raw: string
  try {
    const info = await lstat(filePath)
    if (!info.isFile() || info.isSymbolicLink()) {
      return null
    }
    raw = await readFile(filePath, 'utf8')
  } catch {
    return null
  }
  try {
    const parsed: unknown = JSON.parse(raw)
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      return null
    }
    return parsed as Record<string, unknown>
  } catch {
    return null
  }
}

function formatBackupTimestamp(epochMs: number): string {
  const date = new Date(epochMs)
  const pad = (value: number, width = 2): string => String(value).padStart(width, '0')
  return [
    `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}`,
    `${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`,
    pad(date.getMilliseconds(), 3)
  ].join('-')
}

async function directoryExistsNonSymlink(dirPath: string): Promise<boolean> {
  try {
    const info = await lstat(dirPath)
    return info.isDirectory() && !info.isSymbolicLink()
  } catch {
    return false
  }
}

/** Read-only inspection of local Claude telemetry directories and historical identity fields. */
export async function inspectClaudeResidue(
  options?: ClaudeResiduePathsOptions
): Promise<ClaudeResidueInspectionResult> {
  const now = options?.now ?? Date.now
  const { claudeDir, claudeJsonPath } = resolvePaths(options)
  const items: ClaudeResidueItem[] = []

  for (const spec of RESIDUE_DIRS) {
    const targetPath = join(claudeDir, spec.dirName)
    if (!(await directoryExistsNonSymlink(targetPath))) {
      continue
    }
    items.push({
      id: spec.id,
      kind: 'directory',
      category: spec.category,
      description: spec.description,
      sizeBytes: await computePathSizeBytes(targetPath)
    })
  }

  const config = await readJsonRecordSafe(claudeJsonPath)
  if (config) {
    for (const spec of RESIDUE_CONFIG_FIELDS) {
      if (!Object.hasOwn(config, spec.fieldName)) {
        continue
      }
      const serialized = JSON.stringify(config[spec.fieldName]) ?? ''
      items.push({
        id: spec.id,
        kind: 'config-field',
        category: spec.category,
        description: spec.description,
        sizeBytes: Buffer.byteLength(serialized, 'utf8')
      })
    }
  }

  const totalSizeBytes = items.reduce((sum, item) => sum + item.sizeBytes, 0)
  return {
    itemCount: items.length,
    totalSizeBytes,
    items,
    scannedAt: now()
  }
}

/**
 * Safely backs up detected residue targets to `~/.claude/tavro-backup-<timestamp>/` before
 * removing telemetry directories and stripping historical association fields from `.claude.json`.
 */
export function cleanClaudeResidue(
  options?: ClaudeResiduePathsOptions
): Promise<ClaudeResidueCleanResult> {
  const run = cleaning.then(() => backUpAndCleanClaudeResidue(options))
  cleaning = run.then(
    () => undefined,
    () => undefined
  )
  return run
}

// Two overlapping cleanups could each remove what the other is still backing up.
let cleaning: Promise<void> = Promise.resolve()

async function backUpAndCleanClaudeResidue(
  options?: ClaudeResiduePathsOptions
): Promise<ClaudeResidueCleanResult> {
  const now = options?.now ?? Date.now
  const timestamp = now()
  const { claudeDir, claudeJsonPath } = resolvePaths(options)
  const inspection = await inspectClaudeResidue(options)

  if (inspection.itemCount === 0) {
    return {
      cleanedCount: 0,
      cleanedItems: [],
      backupPath: null,
      cleanedAt: timestamp
    }
  }

  const backupPath = join(claudeDir, `tavro-backup-${formatBackupTimestamp(timestamp)}`)
  await mkdir(backupPath, { recursive: true, mode: 0o700 })

  const cleanedItems: ClaudeResidueItem[] = []

  for (const spec of RESIDUE_DIRS) {
    const item = inspection.items.find((entry) => entry.id === spec.id)
    if (!item) {
      continue
    }
    const targetPath = join(claudeDir, spec.dirName)
    if (!(await directoryExistsNonSymlink(targetPath))) {
      continue
    }
    await cp(targetPath, join(backupPath, spec.dirName), { recursive: true })
    await rm(targetPath, { recursive: true, force: true })
    cleanedItems.push(item)
  }

  const configItems = inspection.items.filter((entry) => entry.kind === 'config-field')
  if (configItems.length > 0 && (await readJsonRecordSafe(claudeJsonPath))) {
    await copyFile(claudeJsonPath, join(backupPath, '.claude.json'))
    const originalMode = await stat(claudeJsonPath).then(
      (info) => info.mode & 0o777,
      () => 0o600
    )
    // Claude writes this file too; read it last so the least time passes before it is replaced.
    const config = await readJsonRecordSafe(claudeJsonPath)
    if (config) {
      const nextConfig: Record<string, unknown> = { ...config }
      for (const spec of RESIDUE_CONFIG_FIELDS) {
        const matched = configItems.find((entry) => entry.id === spec.id)
        if (!matched || !Object.hasOwn(nextConfig, spec.fieldName)) {
          continue
        }
        delete nextConfig[spec.fieldName]
        cleanedItems.push(matched)
      }
      await writeFileDurable(
        durableWriteTempPath(claudeJsonPath),
        claudeJsonPath,
        `${JSON.stringify(nextConfig, null, 2)}\n`,
        originalMode
      )
    }
  }

  return {
    cleanedCount: cleanedItems.length,
    cleanedItems,
    backupPath,
    cleanedAt: now()
  }
}
