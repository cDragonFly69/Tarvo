import type { PluginMarketplace } from '../../../shared/plugins/catalog/plugin-marketplace'
import { gitExecFileAsyncBuffer } from '../../git/command-runner/git-exec-file'
import { readPluginGitBatchBlobs, type PluginGitTreeEntry } from '../installation/plugin-git-tree'
import { extractCatalogImages, type CatalogBufferMemo } from './plugin-catalog-image-extraction'
import { fillMonorepoReleaseImages } from './plugin-catalog-monorepo-images'

export const MARKETPLACE_GIT_TIMEOUT_MS = 120_000
// Extraction's 64 MiB image budget plus one round of reads that budget later refuses; past it, read sequentially.
const CATALOG_BLOB_CACHE_MAX_BYTES = 96 * 1024 * 1024
// One cat-file batch per round; extraction spends its budget between rounds, like sequential reads.
const CATALOG_BLOB_ROUND_MAX_BYTES = 32 * 1024 * 1024
// Keep each ls-tree argv well under the Windows command-line limit.
const LS_TREE_PATH_CHUNK_CHARS = 16 * 1024

export type CatalogLoadState = {
  files: Map<string, CatalogFile>
  listed: Map<string, ListedBlob>
  /** Paths whose Git listing or read failed; batched passes treat them as absent. */
  failed: Set<string>
  memo: CatalogBufferMemo
}

/** A regular file's size and, when it fit the largest requested limit, its bytes; null when absent. */
type CatalogFile = { size: number; bytes: Buffer | null } | null
type ListedBlob = { object: string; size: number } | null

export async function extractBatchedMarketplaceImages(
  index: PluginMarketplace,
  repository: string,
  commit: string,
  catalogUrl: string,
  state: CatalogLoadState,
  signal: AbortSignal
): Promise<{ marketplace: PluginMarketplace; images: Buffer[] } | null> {
  // Rerun extraction until every file it asks for is loaded, so each round's misses share a few Git calls.
  for (;;) {
    const missing = new Map<string, number>()
    const readBlob = async (path: string, maxBytes: number): Promise<Buffer | null> => {
      const file = state.files.get(path)
      if (file === undefined || (file && !file.bytes && file.size <= maxBytes)) {
        missing.set(path, Math.max(missing.get(path) ?? 0, maxBytes))
        return null
      }
      return file?.bytes && file.size <= maxBytes ? file.bytes : null
    }
    const extracted = await extractCatalogImages(
      index,
      readBlob,
      (entry, read) => fillMonorepoReleaseImages(entry, catalogUrl, read, state.memo),
      state.memo
    )
    if (missing.size === 0) {
      return extracted
    }
    if (!(await loadCatalogFiles(repository, commit, missing, state, signal))) {
      return null
    }
  }
}

/** Loads files from the catalog commit, refusing to read any larger than its requested limit.
 *  Paths past the round's byte cap stay unlisted and unloaded so the next extraction pass asks again
 *  with its remaining image budget. False once retaining another file would pass the retained cap. */
export async function loadCatalogFiles(
  repository: string,
  commit: string,
  requests: ReadonlyMap<string, number>,
  { files, listed, failed }: CatalogLoadState,
  signal: AbortSignal
): Promise<boolean> {
  let retainedBytes = 0
  for (const file of files.values()) {
    retainedBytes += file?.bytes?.byteLength ?? 0
  }
  const reads: Extract<PluginGitTreeEntry, { kind: 'blob' }>[] = []
  let roundBytes = 0
  // List in request order only until the round fills, so paths past it wait for a later pass.
  for (const chunk of chunkByLength([...requests.keys()], LS_TREE_PATH_CHUNK_CHARS)) {
    const unlisted = chunk.filter((path) => !listed.has(path))
    if (unlisted.length > 0) {
      await listCatalogPaths(repository, commit, unlisted, listed, failed, signal)
    }
    for (const path of chunk) {
      const found = listed.get(path)
      if (found && found.size > requests.get(path)!) {
        files.set(path, { size: found.size, bytes: null })
        continue
      }
      if (!found) {
        files.set(path, null)
        continue
      }
      if (retainedBytes + found.size > CATALOG_BLOB_CACHE_MAX_BYTES) {
        // Sequential reads keep only what extraction holds, so a catalog this large still loads.
        return false
      }
      if (reads.length > 0 && roundBytes + found.size > CATALOG_BLOB_ROUND_MAX_BYTES) {
        return readCatalogRound(repository, reads, files, failed, signal)
      }
      roundBytes += found.size
      retainedBytes += found.size
      reads.push({ kind: 'blob', path, object: found.object, size: found.size, executable: false })
    }
  }
  return readCatalogRound(repository, reads, files, failed, signal)
}

async function listCatalogPaths(
  repository: string,
  commit: string,
  paths: string[],
  listed: Map<string, ListedBlob>,
  failed: Set<string>,
  signal: AbortSignal
): Promise<void> {
  try {
    const listing = await gitExecFileAsyncBuffer(['ls-tree', '-l', '-z', commit, '--', ...paths], {
      cwd: repository,
      timeout: MARKETPLACE_GIT_TIMEOUT_MS,
      signal,
      maxBuffer: paths.length * 4 * 1024
    })
    const entries = new Map<string, { object: string; size: number }>()
    for (const record of listing.stdout.toString('utf8').split('\0')) {
      const match = /^100(?:644|755) blob ([0-9a-f]{40}) +([0-9]+)\t(.+)$/s.exec(record)
      if (match) {
        entries.set(match[3]!, { object: match[1]!, size: Number(match[2]) })
      }
    }
    for (const path of paths) {
      listed.set(path, entries.get(gitTreePath(path)) ?? null)
    }
  } catch (error) {
    if (signal.aborted) {
      throw error
    }
    for (const path of paths) {
      failed.add(path)
    }
  }
}

async function readCatalogRound(
  repository: string,
  reads: Extract<PluginGitTreeEntry, { kind: 'blob' }>[],
  files: Map<string, CatalogFile>,
  failed: Set<string>,
  signal: AbortSignal
): Promise<true> {
  const options = { cwd: repository, timeout: MARKETPLACE_GIT_TIMEOUT_MS, signal }
  if (reads.length === 0) {
    return true
  }
  try {
    const objects = [...new Map(reads.map((read) => [read.object, read])).values()]
    const batch = await gitExecFileAsyncBuffer(['cat-file', '--batch'], {
      ...options,
      stdin: objects.map((read) => `${read.object}\n`).join(''),
      maxBuffer: objects.reduce((total, read) => total + read.size + 128, 0)
    })
    const contents = readPluginGitBatchBlobs(batch.stdout, objects)
    for (const read of reads) {
      files.set(read.path, { size: read.size, bytes: contents.get(read.object) ?? null })
    }
  } catch (error) {
    if (signal.aborted) {
      throw error
    }
    for (const read of reads) {
      files.set(read.path, null)
      failed.add(read.path)
    }
  }
  return true
}

function chunkByLength(paths: string[], maxChars: number): string[][] {
  const chunks: string[][] = []
  let chars = maxChars
  for (const path of paths) {
    if (chars + path.length > maxChars) {
      chunks.push([])
      chars = 0
    }
    chunks.at(-1)!.push(path)
    chars += path.length + 1
  }
  return chunks
}

/** Git for Windows accepts either separator in a pathspec but always lists `/`. */
function gitTreePath(path: string): string {
  return process.platform === 'win32' ? path.replaceAll('\\', '/') : path
}
