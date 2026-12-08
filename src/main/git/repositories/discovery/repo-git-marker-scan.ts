import type { Stats } from 'node:fs'
import { dirname, isAbsolute, join, relative } from 'node:path'
import { normalizeRuntimePathSeparators } from '../../../../shared/file-access/cross-platform-path'
import { resolveGitMetadataPath } from '../../../../shared/git/metadata/git-metadata-path'
import { parseGitdirMarkerPayload } from '../../../../shared/git/metadata/gitdir-marker-payload'
import {
  gitRepoNativeRealpath,
  gitRepoRead,
  gitRepoRealpath,
  gitRepoStat,
  runGitRepoCommandsSync,
  type GitRepoCommands
} from './repo-detection-command'

export type GitMarkerScanResult =
  | { status: 'valid'; rootPath: string }
  | { status: 'absent' | 'invalid' }

/** Filesystem fallback for genuine Git metadata when git cannot answer cleanly. */
export function scanGitMarkerSync(path: string): GitMarkerScanResult {
  return runGitRepoCommandsSync(scanGitMarkerCommands(path))
}

export function* scanGitMarkerCommands(path: string): GitRepoCommands<GitMarkerScanResult> {
  const realPath = yield* gitRepoRealpath(path)
  if (realPath && realPath !== path) {
    const lexicalScan = yield* scanGitMarkerAncestors(path)
    const realPathScan = yield* scanGitMarkerAncestors(realPath)
    if (
      lexicalScan.status === 'valid' &&
      realPathScan.status === 'valid' &&
      (yield* pathsReferToSameEntry(lexicalScan.rootPath, realPathScan.rootPath))
    ) {
      // Why: preserve lexical spellings, but let a cross-repo symlink bind to its real target.
      return lexicalScan
    }
    return realPathScan
  }
  return yield* scanGitMarkerAncestors(path)
}

function* scanGitMarkerAncestors(path: string): GitRepoCommands<GitMarkerScanResult> {
  for (const candidate of ancestorDirectories(path)) {
    if (!(yield* isInsideDotGitMarker(candidate, path))) {
      const worktreeMarker = yield* scanWorktreeMarker(candidate)
      if (worktreeMarker.status !== 'absent') {
        return worktreeMarker
      }
    }
    if (yield* hasValidBareRepoMarker(candidate)) {
      return { status: 'valid', rootPath: candidate }
    }
  }
  return { status: 'absent' }
}

function ancestorDirectories(path: string): string[] {
  const directories: string[] = []
  let current = path
  while (true) {
    directories.push(current)
    const parent = dirname(current)
    if (parent === current) {
      return directories
    }
    current = parent
  }
}

function* isInsideDotGitMarker(rootPath: string, targetPath: string): GitRepoCommands<boolean> {
  const relativePath = relative(rootPath, targetPath)
  if (!relativePath || relativePath.startsWith('..') || isAbsolute(relativePath)) {
    return false
  }
  const firstSegment = relativePath.split(/[\\/]+/)[0]
  if (firstSegment === '.git') {
    return true
  }
  if (firstSegment.toLowerCase() !== '.git') {
    return false
  }
  return yield* pathsReferToSameEntry(join(rootPath, firstSegment), join(rootPath, '.git'))
}

function* pathsReferToSameEntry(leftPath: string, rightPath: string): GitRepoCommands<boolean> {
  try {
    const leftStat = yield* gitRepoStat(leftPath)
    const rightStat = yield* gitRepoStat(rightPath)
    if (leftStat.ino !== 0 && leftStat.dev === rightStat.dev && leftStat.ino === rightStat.ino) {
      return true
    }
    const leftRealPath = normalizeRuntimePathSeparators(yield* gitRepoNativeRealpath(leftPath))
    const rightRealPath = normalizeRuntimePathSeparators(yield* gitRepoNativeRealpath(rightPath))
    return process.platform === 'win32'
      ? leftRealPath.toLowerCase() === rightRealPath.toLowerCase()
      : leftRealPath === rightRealPath
  } catch {
    return false
  }
}

function* scanWorktreeMarker(worktreePath: string): GitRepoCommands<GitMarkerScanResult> {
  const dotGit = join(worktreePath, '.git')
  let marker: Stats
  try {
    marker = yield* gitRepoStat(dotGit)
  } catch {
    return { status: 'absent' }
  }

  if (marker.isDirectory()) {
    return (yield* hasValidGitDirectory(dotGit))
      ? { status: 'valid', rootPath: worktreePath }
      : { status: 'invalid' }
  }
  if (marker.isFile()) {
    let gitDir: string | null
    try {
      gitDir = parseGitdirFile(worktreePath, yield* gitRepoRead(dotGit))
    } catch {
      return { status: 'invalid' }
    }
    return gitDir !== null && (yield* hasValidGitDirectory(gitDir))
      ? { status: 'valid', rootPath: worktreePath }
      : { status: 'invalid' }
  }
  return { status: 'invalid' }
}

function parseGitdirFile(basePath: string, content: string): string | null {
  const payload = parseGitdirMarkerPayload(content)
  return payload === null ? null : resolveGitMetadataPath(basePath, payload)
}

function* hasValidGitDirectory(gitDir: string): GitRepoCommands<boolean> {
  return (
    (yield* hasValidCommonGitDirectory(gitDir)) ||
    (yield* hasValidLinkedWorktreeGitDirectory(gitDir))
  )
}

function* hasValidCommonGitDirectory(gitDir: string): GitRepoCommands<boolean> {
  try {
    return (
      (yield* gitRepoStat(join(gitDir, 'HEAD'))).isFile() &&
      (yield* gitRepoStat(join(gitDir, 'objects'))).isDirectory() &&
      (yield* gitRepoStat(join(gitDir, 'refs'))).isDirectory()
    )
  } catch {
    return false
  }
}

function* hasValidLinkedWorktreeGitDirectory(gitDir: string): GitRepoCommands<boolean> {
  try {
    if (
      !(yield* gitRepoStat(join(gitDir, 'HEAD'))).isFile() ||
      !(yield* gitRepoStat(join(gitDir, 'commondir'))).isFile()
    ) {
      return false
    }
    const commonDir = resolveGitMetadataPath(gitDir, yield* gitRepoRead(join(gitDir, 'commondir')))
    return commonDir !== null && (yield* hasValidCommonGitDirectory(commonDir))
  } catch {
    return false
  }
}

function* hasValidBareRepoMarker(path: string): GitRepoCommands<boolean> {
  return (yield* hasValidCommonGitDirectory(path)) && !(yield* gitConfigDeclaresNonBare(path))
}

function* gitConfigDeclaresNonBare(gitDir: string): GitRepoCommands<boolean> {
  try {
    const config = yield* gitRepoRead(join(gitDir, 'config'))
    let inCoreSection = false
    for (const line of config.split(/\r?\n/)) {
      const section = line.match(/^\s*\[([^\]]+)\]/)
      if (section) {
        inCoreSection = section[1].trim().toLowerCase() === 'core'
        continue
      }
      const bare = line.match(/^\s*bare\s*=\s*(.*?)\s*$/i)
      if (inCoreSection && bare) {
        return isGitBooleanFalse(normalizeGitConfigValue(bare[1]))
      }
    }
    return false
  } catch {
    return false
  }
}

function normalizeGitConfigValue(value: string): string {
  const unescaped = stripGitConfigInlineComment(value).trim().replace(/\\"/g, '"')
  if (
    unescaped.length >= 2 &&
    ((unescaped.startsWith('"') && unescaped.endsWith('"')) ||
      (unescaped.startsWith("'") && unescaped.endsWith("'")))
  ) {
    return unescaped.slice(1, -1)
  }
  return unescaped
}

function stripGitConfigInlineComment(value: string): string {
  let quote: '"' | "'" | null = null
  let escaped = false
  for (let i = 0; i < value.length; i++) {
    const char = value[i]
    if (escaped) {
      escaped = false
      continue
    }
    if (char === '\\') {
      escaped = true
      continue
    }
    if (quote) {
      if (char === quote) {
        quote = null
      }
      continue
    }
    if (char === '"' || char === "'") {
      quote = char
      continue
    }
    if (char === '#' || char === ';') {
      return value.slice(0, i)
    }
  }
  return value
}

function isGitBooleanFalse(value: string): boolean {
  return ['', 'false', 'no', 'off', '0'].includes(value.toLowerCase())
}
