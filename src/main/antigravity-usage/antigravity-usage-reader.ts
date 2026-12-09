// Ported from pingdotgg/t3code@734ca3feeb356a3525439d52c8890bd5cee7f3b7
// apps/server/src/provider/Drivers/antigravityUsageReader.ts & AntigravityUsage.ts
// (MIT, Copyright 2026 T3 Tools Inc.).
// See resources/licenses/t3-code/LICENSE and docs/source-provenance.md.

import { lstat, readdir, realpath, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, join, resolve } from 'node:path'
import type { AntigravityUsageCache, AntigravityUsageFile } from './antigravity-usage-cache'
import {
  resolveAntigravityDatabasesWithRust,
  type AntigravityExternalInputItem
} from './rust-antigravity-usage'

const STAT_CONCURRENCY = 32

type DiscoveredDb = {
  readonly root: string
  readonly path: string
  readonly canonical: string
}

type StattedDb = DiscoveredDb & {
  readonly fingerprint: string | null
  readonly mtimeMs: number
}

type ListedEntry = {
  readonly name: string
  readonly isSymlink: boolean
  readonly isDir: boolean
  readonly isFile: boolean
  readonly typeKnown: boolean
}

function expandHome(input: string, home: string): string {
  if (input === '~') {
    return home
  }
  if (input.startsWith('~/') || input.startsWith('~\\')) {
    return join(home, input.slice(2))
  }
  return input
}

/** Matches pingdotgg/t3code AntigravityUsage.dataRoots + conversations/ subdirectories. */
export async function resolveAntigravityConversationDirs(
  env: NodeJS.ProcessEnv = process.env,
  home: string = homedir()
): Promise<readonly string[]> {
  const configured = env.ANTIGRAVITY_DATA_DIR?.split(',')
    .map((value) => value.trim())
    .filter(Boolean)
  const defaults = [
    ...['antigravity', 'antigravity-cli', 'antigravity-ide', 'antigravity-backup'].map((name) =>
      join(home, '.gemini', name)
    ),
    join(home, '.config', 'antigravity')
  ]
  const canonical = new Set<string>()
  for (const root of configured?.length ? configured : defaults) {
    const resolved = resolve(expandHome(root, home))
    const real = await realpath(resolved).catch(() => resolved)
    canonical.add(join(real, 'conversations'))
  }
  return [...canonical]
}

async function statDatabases(discovered: readonly DiscoveredDb[]): Promise<readonly StattedDb[]> {
  const results: (StattedDb | undefined)[] = Array.from({ length: discovered.length })
  const queue = discovered.entries()
  const worker = async (): Promise<void> => {
    for (const [index, item] of queue) {
      try {
        const info = await stat(item.path)
        const mainPart = `${info.size}:${info.mtimeMs}:${info.ctimeMs}`
        let walPart = '-'
        try {
          const wal = await stat(`${item.path}-wal`)
          walPart = `${wal.size}:${wal.mtimeMs}:${wal.ctimeMs}`
        } catch {
          // No WAL file.
        }
        results[index] = {
          ...item,
          fingerprint: `${mainPart}/${walPart}`,
          mtimeMs: info.mtimeMs
        }
      } catch {
        results[index] = { ...item, fingerprint: null, mtimeMs: 0 }
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(STAT_CONCURRENCY, discovered.length) }, worker))
  return results as readonly StattedDb[]
}

async function listDirectoryEntries(directory: string): Promise<ListedEntry[] | null> {
  try {
    const dirents = await readdir(directory, { withFileTypes: true })
    return dirents.map((entry) => {
      const isDir = entry.isDirectory()
      const isFile = entry.isFile()
      const typeKnown =
        isDir ||
        isFile ||
        entry.isFIFO() ||
        entry.isSocket() ||
        entry.isBlockDevice() ||
        entry.isCharacterDevice()
      return { name: entry.name, isSymlink: entry.isSymbolicLink(), isDir, isFile, typeKnown }
    })
  } catch (cause: unknown) {
    const code =
      typeof cause === 'object' && cause !== null && 'code' in cause
        ? (cause as { readonly code?: unknown }).code
        : undefined
    if (code === 'ENOENT') {
      return null
    }
    throw cause
  }
}

export async function readAntigravityUsage(
  conversationsDirectories: readonly string[],
  sinceMs: number,
  cache?: AntigravityUsageCache,
  signal?: AbortSignal
): Promise<{
  readonly files: readonly AntigravityUsageFile[]
  readonly errors: readonly string[]
  readonly existingDirs: ReadonlySet<string>
}> {
  const rootsKey = conversationsDirectories.join('\0')
  const errors: string[] = []
  const existingDirs = new Set<string>()
  const visited = new Set<string>()
  const discovered: DiscoveredDb[] = []

  const walk = async (
    directory: string,
    root: string,
    canonicalDirectory: string
  ): Promise<void> => {
    let entries: ListedEntry[] | null
    try {
      entries = await listDirectoryEntries(directory)
    } catch {
      errors.push(directory)
      return
    }
    if (entries === null) {
      return
    }
    if (directory === root) {
      existingDirs.add(root)
    }
    entries.sort((a, b) => a.name.localeCompare(b.name))
    for (const entry of entries) {
      if (entry.isSymlink) {
        continue
      }
      const entryPath = join(directory, entry.name)
      let { isDir, isFile, typeKnown } = entry
      if (!typeKnown) {
        const info = await lstat(entryPath).catch(() => null)
        if (info !== null) {
          if (info.isSymbolicLink()) {
            continue
          }
          isDir = info.isDirectory()
          isFile = info.isFile()
          typeKnown = true
        }
      }
      if (isDir) {
        await walk(entryPath, root, join(canonicalDirectory, entry.name))
      } else if ((isFile || !typeKnown) && entry.name.endsWith('.db')) {
        const canonical = join(canonicalDirectory, entry.name)
        if (visited.has(canonical)) {
          continue
        }
        visited.add(canonical)
        discovered.push({ root, path: entryPath, canonical })
      }
    }
  }

  for (const root of conversationsDirectories) {
    const canonicalRoot = await realpath(root).catch(() => root)
    await walk(root, root, canonicalRoot)
  }

  const statted = await statDatabases(discovered)
  if (cache !== undefined) {
    for (const key of cache.databases.keys()) {
      if (!visited.has(key)) {
        cache.databases.delete(key)
        cache.dirty = true
      }
    }
  }

  let allCacheHit = cache?.resolved?.rootsKey === rootsKey
  const signatureParts: string[] = []
  const rustItems: AntigravityExternalInputItem[] = []
  const stattedByIndex = new Map<number, StattedDb>()

  for (const [index, item] of statted.entries()) {
    if (item.fingerprint === null) {
      errors.push(item.path)
      allCacheHit = false
      if (cache?.databases.delete(item.canonical)) {
        cache.dirty = true
      }
      continue
    }
    const cached = cache?.databases.get(item.canonical)
    if (cached?.fingerprint === item.fingerprint) {
      signatureParts.push(`${item.root}\0${item.canonical}\0${item.fingerprint}`)
      if (cached.data !== null) {
        rustItems.push({
          kind: 'cached',
          index,
          root: item.root,
          path: item.path,
          data: cached.data
        })
      }
    } else {
      allCacheHit = false
      stattedByIndex.set(index, item)
      rustItems.push({
        kind: 'read',
        index,
        root: item.root,
        path: item.path,
        sessionId: basename(item.path, '.db'),
        fallbackTimestamp: item.mtimeMs,
        returnCacheData: cache !== undefined
      })
    }
  }

  const filterSince = (files: readonly AntigravityUsageFile[]): readonly AntigravityUsageFile[] =>
    sinceMs <= 0
      ? files
      : files.map((file) => ({
          root: file.root,
          path: file.path,
          records: file.records.filter((record) => record.timestampMs >= sinceMs)
        }))

  if (allCacheHit && cache?.resolved !== undefined) {
    const signature = `${errors.join('\0')}\u0001${signatureParts.join('\u0002')}`
    if (cache.resolved.signature === signature) {
      cache.resolved = { ...cache.resolved, rootsKey, existingDirs }
      return {
        files: filterSince(cache.resolved.files),
        errors: cache.resolved.errors,
        existingDirs
      }
    }
  }

  const rustResult = await resolveAntigravityDatabasesWithRust(rustItems, { signal })
  const readOutcomeByIndex = new Map(
    rustResult.readResults.map((outcome) => [outcome.index, outcome])
  )

  const finalErrors: string[] = []
  const finalSignatureParts: string[] = []
  for (const [index, item] of statted.entries()) {
    if (item.fingerprint === null) {
      finalErrors.push(item.path)
      continue
    }
    if (stattedByIndex.has(index)) {
      const outcome = readOutcomeByIndex.get(index)
      if (!outcome || !outcome.ok) {
        finalErrors.push(item.path)
        if (cache?.databases.delete(item.canonical)) {
          cache.dirty = true
        }
        continue
      }
      if (cache !== undefined) {
        cache.databases.set(item.canonical, {
          fingerprint: item.fingerprint,
          data: outcome.data ?? null
        })
        cache.dirty = true
      }
    }
    finalSignatureParts.push(`${item.root}\0${item.canonical}\0${item.fingerprint}`)
  }

  const allErrors = [
    ...errors.slice(0, errors.length - statted.filter((s) => s.fingerprint === null).length),
    ...finalErrors
  ]
  const signature = `${allErrors.join('\0')}\u0001${finalSignatureParts.join('\u0002')}`
  const allFiles = rustResult.files
  if (cache !== undefined) {
    cache.resolved = { rootsKey, signature, files: allFiles, errors: [...allErrors], existingDirs }
  }
  return { files: filterSince(allFiles), errors: allErrors, existingDirs }
}
