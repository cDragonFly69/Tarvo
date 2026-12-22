import { readdir, readFile, realpath, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { summarizeSkillMarkdown } from '../../shared/skills/discovery/skill-metadata'
import type {
  SkillInventoryEntry,
  SkillSourceGroup
} from '../../shared/skill-stats/skill-stats-types'

export type SkillInventoryRoot = {
  path: string
  sourceGroup: SkillSourceGroup
  sourceLabel: string
  maxDepth: number
}

export type ScanSkillInventoryOptions = {
  homeDir?: string
  builtinRoots?: readonly string[]
  extraRoots?: readonly SkillInventoryRoot[]
}

const IGNORED_DIR_NAMES = new Set(['node_modules', '.git', 'dist', 'build', 'out', '.next'])
const MAX_SKILL_FILE_BYTES = 256 * 1024

async function isDirectory(dirPath: string): Promise<boolean> {
  try {
    const info = await stat(dirPath)
    return info.isDirectory()
  } catch {
    return false
  }
}

async function walkForSkillFiles(rootPath: string, maxDepth: number): Promise<string[]> {
  if (!(await isDirectory(rootPath))) {
    return []
  }

  const results: string[] = []
  const visitedDirs = new Set<string>()

  async function visit(currentDir: string, depth: number): Promise<void> {
    const canonicalDir = await realpath(currentDir).catch(() => resolve(currentDir))
    if (visitedDirs.has(canonicalDir)) {
      return
    }
    visitedDirs.add(canonicalDir)

    let entries
    try {
      entries = await readdir(currentDir, { withFileTypes: true })
    } catch {
      return
    }

    const subdirs: string[] = []
    for (const entry of entries) {
      if (entry.name === 'SKILL.md' && (entry.isFile() || entry.isSymbolicLink())) {
        results.push(join(currentDir, entry.name))
        continue
      }
      if (
        depth < maxDepth &&
        (entry.isDirectory() || entry.isSymbolicLink()) &&
        !entry.name.startsWith('.') &&
        !IGNORED_DIR_NAMES.has(entry.name)
      ) {
        subdirs.push(join(currentDir, entry.name))
      }
    }

    if (subdirs.length > 0) {
      await Promise.all(subdirs.map((subdir) => visit(subdir, depth + 1)))
    }
  }

  await visit(rootPath, 0)
  return results
}

async function walkBotSkillRoots(botsRoot: string): Promise<SkillInventoryRoot[]> {
  if (!(await isDirectory(botsRoot))) {
    return []
  }
  let botDirs
  try {
    botDirs = await readdir(botsRoot, { withFileTypes: true })
  } catch {
    return []
  }

  const roots: SkillInventoryRoot[] = []
  for (const entry of botDirs) {
    if (!entry.isDirectory() || entry.name.startsWith('.')) {
      continue
    }
    const botDir = join(botsRoot, entry.name)
    roots.push(
      {
        path: join(botDir, 'skills'),
        sourceGroup: 'personal',
        sourceLabel: `bot:${entry.name}`,
        maxDepth: 2
      },
      {
        path: join(botDir, '.claude', 'skills'),
        sourceGroup: 'personal',
        sourceLabel: `bot:${entry.name}`,
        maxDepth: 2
      },
      {
        path: join(botDir, '.agents', 'skills'),
        sourceGroup: 'personal',
        sourceLabel: `bot:${entry.name}`,
        maxDepth: 2
      }
    )
  }
  return roots
}

export async function buildDefaultSkillInventoryRoots(
  options: ScanSkillInventoryOptions = {}
): Promise<SkillInventoryRoot[]> {
  const home = options.homeDir ?? homedir()
  const botRoots = await walkBotSkillRoots(join(home, '.tavro', 'bots'))

  const builtinRoots: SkillInventoryRoot[] = [
    {
      path: join(home, '.gemini', 'antigravity-cli', 'builtin', 'skills'),
      sourceGroup: 'builtin',
      sourceLabel: 'antigravity-builtin',
      maxDepth: 2
    },
    ...(options.builtinRoots ?? []).map((rootPath) => ({
      path: rootPath,
      sourceGroup: 'builtin' as const,
      sourceLabel: 'tavro-builtin',
      maxDepth: 2
    }))
  ]

  const pluginRoots: SkillInventoryRoot[] = [
    {
      path: join(home, '.gemini', 'config', 'plugins'),
      sourceGroup: 'plugin',
      sourceLabel: 'gemini-plugins',
      maxDepth: 4
    },
    {
      path: join(home, '.gemini', 'antigravity-cli', 'plugins'),
      sourceGroup: 'plugin',
      sourceLabel: 'antigravity-plugins',
      maxDepth: 4
    },
    {
      path: join(home, '.claude', 'plugins', 'cache'),
      sourceGroup: 'plugin',
      sourceLabel: 'claude-plugins',
      maxDepth: 5
    },
    {
      path: join(home, '.claude', 'plugins', 'marketplaces'),
      sourceGroup: 'plugin',
      sourceLabel: 'claude-marketplaces',
      maxDepth: 5
    }
  ]

  const personalRoots: SkillInventoryRoot[] = [
    {
      path: join(home, '.claude', 'skills'),
      sourceGroup: 'personal',
      sourceLabel: 'claude-personal',
      maxDepth: 2
    },
    {
      path: join(home, '.agents', 'skills'),
      sourceGroup: 'personal',
      sourceLabel: 'agents-personal',
      maxDepth: 2
    },
    {
      path: join(home, '.codex', 'skills'),
      sourceGroup: 'personal',
      sourceLabel: 'codex-personal',
      maxDepth: 2
    },
    {
      path: join(home, '.gemini', 'skills'),
      sourceGroup: 'personal',
      sourceLabel: 'gemini-personal',
      maxDepth: 2
    },
    {
      path: join(home, '.gemini', 'config', 'skills'),
      sourceGroup: 'personal',
      sourceLabel: 'gemini-config',
      maxDepth: 2
    },
    {
      path: join(home, '.gemini', 'antigravity-cli', 'skills'),
      sourceGroup: 'personal',
      sourceLabel: 'antigravity-cli',
      maxDepth: 2
    },
    {
      path: join(home, '.gemini', 'antigravity', 'skills'),
      sourceGroup: 'personal',
      sourceLabel: 'antigravity',
      maxDepth: 2
    },
    {
      path: join(home, '.config', 'opencode', 'skills'),
      sourceGroup: 'personal',
      sourceLabel: 'opencode-personal',
      maxDepth: 2
    },
    ...botRoots
  ]

  return [...personalRoots, ...pluginRoots, ...builtinRoots, ...(options.extraRoots ?? [])]
}

async function readInventoryEntry(
  skillFilePath: string,
  root: SkillInventoryRoot
): Promise<SkillInventoryEntry | null> {
  try {
    const fileStat = await stat(skillFilePath)
    if (!fileStat.isFile() || fileStat.size > MAX_SKILL_FILE_BYTES) {
      return null
    }
    const content = await readFile(skillFilePath, 'utf8')
    const summary = summarizeSkillMarkdown(content)
    const dirPath = dirname(skillFilePath)
    const fallbackName = basename(dirPath)
    const name = summary.name?.trim() || fallbackName
    if (!name) {
      return null
    }
    const canonicalFile = await realpath(skillFilePath).catch(() => resolve(skillFilePath))
    return {
      id: `${root.sourceGroup}:${canonicalFile}`,
      name,
      description: summary.description,
      sourceGroup: root.sourceGroup,
      dirPath,
      filePath: skillFilePath,
      updatedAt: fileStat.mtimeMs,
      sourceLabel: root.sourceLabel
    }
  } catch {
    return null
  }
}

export async function scanSkillInventory(
  options: ScanSkillInventoryOptions = {}
): Promise<SkillInventoryEntry[]> {
  const roots = await buildDefaultSkillInventoryRoots(options)
  const seenCanonicalFiles = new Set<string>()
  const entries: SkillInventoryEntry[] = []

  const rootResults = await Promise.all(
    roots.map(async (root) => {
      const files = await walkForSkillFiles(root.path, root.maxDepth)
      const parsed = await Promise.all(files.map((file) => readInventoryEntry(file, root)))
      return parsed.filter((item): item is SkillInventoryEntry => item !== null)
    })
  )

  for (const list of rootResults) {
    for (const entry of list) {
      const canonical = await realpath(entry.filePath).catch(() => resolve(entry.filePath))
      if (seenCanonicalFiles.has(canonical)) {
        continue
      }
      seenCanonicalFiles.add(canonical)
      entries.push(entry)
    }
  }

  return entries.sort((a, b) => a.name.localeCompare(b.name))
}
