import {
  copyFileSync,
  cpSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync
} from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import type {
  ClaudeResidueCleanResult,
  ClaudeResidueInspectionResult,
  ClaudeResidueItem,
  ClaudeResidueItemCategory
} from '../../../shared/security/claude-guard-types'
import { writeFileAtomically } from '../../filesystem/atomic-file-publication'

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

function computePathSizeBytes(targetPath: string, depth = 0): number {
  if (depth > 12) {
    return 0
  }
  let stat
  try {
    stat = lstatSync(targetPath)
  } catch {
    return 0
  }
  if (stat.isSymbolicLink()) {
    return 0
  }
  if (stat.isFile()) {
    return stat.size
  }
  if (!stat.isDirectory()) {
    return 0
  }
  let total = 0
  let entries: string[]
  try {
    entries = readdirSync(targetPath)
  } catch {
    return 0
  }
  for (const name of entries) {
    total += computePathSizeBytes(join(targetPath, name), depth + 1)
  }
  return total
}

function readJsonRecordSafe(filePath: string): Record<string, unknown> | null {
  let raw: string
  try {
    const stat = lstatSync(filePath)
    if (!stat.isFile() || stat.isSymbolicLink()) {
      return null
    }
    raw = readFileSync(filePath, 'utf8')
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

function directoryExistsNonSymlink(dirPath: string): boolean {
  try {
    const stat = lstatSync(dirPath)
    return stat.isDirectory() && !stat.isSymbolicLink()
  } catch {
    return false
  }
}

/** Read-only inspection of local Claude telemetry directories and historical identity fields. */
export function inspectClaudeResidue(
  options?: ClaudeResiduePathsOptions
): ClaudeResidueInspectionResult {
  const now = options?.now ?? Date.now
  const { claudeDir, claudeJsonPath } = resolvePaths(options)
  const items: ClaudeResidueItem[] = []

  for (const spec of RESIDUE_DIRS) {
    const targetPath = join(claudeDir, spec.dirName)
    if (!directoryExistsNonSymlink(targetPath)) {
      continue
    }
    items.push({
      id: spec.id,
      kind: 'directory',
      category: spec.category,
      description: spec.description,
      sizeBytes: computePathSizeBytes(targetPath)
    })
  }

  const config = readJsonRecordSafe(claudeJsonPath)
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
export function cleanClaudeResidue(options?: ClaudeResiduePathsOptions): ClaudeResidueCleanResult {
  const now = options?.now ?? Date.now
  const timestamp = now()
  const { claudeDir, claudeJsonPath } = resolvePaths(options)
  const inspection = inspectClaudeResidue(options)

  if (inspection.itemCount === 0) {
    return {
      cleanedCount: 0,
      cleanedItems: [],
      backupPath: null,
      cleanedAt: timestamp
    }
  }

  const backupPath = join(claudeDir, `tavro-backup-${formatBackupTimestamp(timestamp)}`)
  mkdirSync(backupPath, { recursive: true, mode: 0o700 })

  const cleanedItems: ClaudeResidueItem[] = []

  for (const spec of RESIDUE_DIRS) {
    const item = inspection.items.find((entry) => entry.id === spec.id)
    if (!item) {
      continue
    }
    const targetPath = join(claudeDir, spec.dirName)
    if (!directoryExistsNonSymlink(targetPath)) {
      continue
    }
    cpSync(targetPath, join(backupPath, spec.dirName), { recursive: true })
    rmSync(targetPath, { recursive: true, force: true })
    cleanedItems.push(item)
  }

  const configItems = inspection.items.filter((entry) => entry.kind === 'config-field')
  if (configItems.length > 0) {
    const config = readJsonRecordSafe(claudeJsonPath)
    if (config) {
      copyFileSync(claudeJsonPath, join(backupPath, '.claude.json'))
      let originalMode = 0o600
      try {
        originalMode = statSync(claudeJsonPath).mode & 0o777
      } catch {
        // Fallback to user-only mode.
      }
      const nextConfig: Record<string, unknown> = { ...config }
      for (const spec of RESIDUE_CONFIG_FIELDS) {
        const matched = configItems.find((entry) => entry.id === spec.id)
        if (!matched || !Object.hasOwn(nextConfig, spec.fieldName)) {
          continue
        }
        delete nextConfig[spec.fieldName]
        cleanedItems.push(matched)
      }
      writeFileAtomically(claudeJsonPath, `${JSON.stringify(nextConfig, null, 2)}\n`, {
        mode: originalMode
      })
    }
  }

  return {
    cleanedCount: cleanedItems.length,
    cleanedItems,
    backupPath,
    cleanedAt: now()
  }
}
