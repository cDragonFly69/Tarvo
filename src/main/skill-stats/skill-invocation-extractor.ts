import { readdir, readFile, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, extname, join } from 'node:path'
import { normalizeSkillEngine } from '../../shared/skill-stats/skill-stats-aggregator'
import type {
  SkillInvocationEngine,
  SkillInvocationEvent
} from '../../shared/skill-stats/skill-stats-types'
import {
  extractAutoSkillNamesFromRecord,
  extractManualSkillNames,
  extractUserTexts,
  isUserRecord,
  parseRecordsFromContent,
  parseTimestamp,
  truncateTitle
} from './skill-invocation-record-parser'

export type SessionTranscriptRoot = {
  path: string
  engine: SkillInvocationEngine
  extensions: readonly string[]
  maxDepth: number
}

export type ExtractSkillInvocationsOptions = {
  homeDir?: string
  knownSkillNames?: ReadonlySet<string>
  extraRoots?: readonly SessionTranscriptRoot[]
  maxFiles?: number
}

const DEFAULT_MAX_FILES = 250
const MAX_TRANSCRIPT_BYTES = 4 * 1024 * 1024

async function isDirectory(dirPath: string): Promise<boolean> {
  try {
    const info = await stat(dirPath)
    return info.isDirectory()
  } catch {
    return false
  }
}

type DiscoveredSessionFile = {
  filePath: string
  engine: SkillInvocationEngine
  mtimeMs: number
}

async function collectSessionFiles(root: SessionTranscriptRoot): Promise<DiscoveredSessionFile[]> {
  if (!(await isDirectory(root.path))) {
    return []
  }

  const extSet = new Set(root.extensions)
  const files: DiscoveredSessionFile[] = []

  async function walk(dir: string, depth: number): Promise<void> {
    let entries
    try {
      entries = await readdir(dir, { withFileTypes: true })
    } catch {
      return
    }
    const subdirs: string[] = []
    for (const entry of entries) {
      const fullPath = join(dir, entry.name)
      if (entry.isFile() && extSet.has(extname(entry.name).toLowerCase())) {
        try {
          const info = await stat(fullPath)
          if (info.size > 0 && info.size <= MAX_TRANSCRIPT_BYTES) {
            files.push({ filePath: fullPath, engine: root.engine, mtimeMs: info.mtimeMs })
          }
        } catch {
          // Ignore transient/unreadable files.
        }
      } else if (depth < root.maxDepth && entry.isDirectory() && !entry.name.startsWith('.')) {
        subdirs.push(fullPath)
      }
    }
    if (subdirs.length > 0) {
      await Promise.all(subdirs.map((subdir) => walk(subdir, depth + 1)))
    }
  }

  await walk(root.path, 0)
  return files
}

async function extractEventsFromFile(
  file: DiscoveredSessionFile,
  knownSkillNames?: ReadonlySet<string>
): Promise<SkillInvocationEvent[]> {
  let content: string
  try {
    content = await readFile(file.filePath, 'utf8')
  } catch {
    return []
  }

  const ext = extname(file.filePath).toLowerCase()
  const records = parseRecordsFromContent(content, ext)
  if (records.length === 0) {
    return []
  }

  const fallbackSessionId = basename(file.filePath, ext)
  let sessionId = fallbackSessionId
  let sessionTitle = fallbackSessionId

  for (const record of records) {
    if (typeof record.sessionId === 'string' && record.sessionId.trim()) {
      sessionId = record.sessionId.trim()
    }
    if (typeof record.title === 'string' && record.title.trim()) {
      sessionTitle = truncateTitle(record.title)
      break
    }
    if (isUserRecord(record)) {
      const firstText = extractUserTexts(record).find((t) => t.trim().length > 0)
      if (firstText) {
        sessionTitle = truncateTitle(firstText)
        break
      }
    }
  }

  const events: SkillInvocationEvent[] = []
  const seenKeys = new Set<string>()

  for (const record of records) {
    const timestamp = parseTimestamp(
      record.timestamp ?? record.createdAt ?? record.time,
      file.mtimeMs
    )
    const engine = normalizeSkillEngine(
      typeof record.engine === 'string'
        ? record.engine
        : typeof record.provider === 'string'
          ? record.provider
          : file.engine
    )

    if (isUserRecord(record)) {
      for (const text of extractUserTexts(record)) {
        for (const skillName of extractManualSkillNames(text, knownSkillNames)) {
          const key = `${sessionId}::${skillName.toLowerCase()}::manual::${timestamp}`
          if (!seenKeys.has(key)) {
            seenKeys.add(key)
            events.push({
              skillName,
              engine,
              trigger: 'manual',
              timestamp,
              sessionId,
              sessionTitle
            })
          }
        }
      }
    }

    for (const skillName of extractAutoSkillNamesFromRecord(record)) {
      const key = `${sessionId}::${skillName.toLowerCase()}::auto::${timestamp}`
      if (!seenKeys.has(key)) {
        seenKeys.add(key)
        events.push({
          skillName,
          engine,
          trigger: 'auto',
          timestamp,
          sessionId,
          sessionTitle
        })
      }
    }
  }

  return events
}

export function buildDefaultSessionRoots(
  options: ExtractSkillInvocationsOptions = {}
): SessionTranscriptRoot[] {
  const home = options.homeDir ?? homedir()
  return [
    {
      path: join(home, '.claude', 'projects'),
      engine: 'claude',
      extensions: ['.jsonl'],
      maxDepth: 3
    },
    {
      path: join(home, '.codex', 'sessions'),
      engine: 'codex',
      extensions: ['.jsonl'],
      maxDepth: 4
    },
    {
      path: join(home, '.gemini', 'antigravity-cli', 'brain'),
      engine: 'antigravity',
      extensions: ['.jsonl'],
      maxDepth: 3
    },
    {
      path: join(home, '.gemini', 'antigravity', 'brain'),
      engine: 'antigravity',
      extensions: ['.jsonl'],
      maxDepth: 3
    },
    {
      path: join(home, '.gemini', 'tmp'),
      engine: 'antigravity',
      extensions: ['.json'],
      maxDepth: 3
    },
    {
      path: join(home, '.local', 'share', 'opencode', 'storage', 'message'),
      engine: 'opencode',
      extensions: ['.json'],
      maxDepth: 3
    },
    {
      path: join(home, '.deepseek', 'sessions'),
      engine: 'deepseek',
      extensions: ['.jsonl', '.json'],
      maxDepth: 3
    },
    ...(options.extraRoots ?? [])
  ]
}

export async function extractSkillInvocations(
  options: ExtractSkillInvocationsOptions = {}
): Promise<SkillInvocationEvent[]> {
  const roots = buildDefaultSessionRoots(options)
  const discoveredNested = await Promise.all(roots.map((root) => collectSessionFiles(root)))
  const allFiles = discoveredNested
    .flat()
    .sort((a, b) => b.mtimeMs - a.mtimeMs)
    .slice(0, options.maxFiles ?? DEFAULT_MAX_FILES)

  const extracted = await Promise.all(
    allFiles.map((file) => extractEventsFromFile(file, options.knownSkillNames))
  )

  return extracted.flat().sort((a, b) => b.timestamp - a.timestamp)
}
