import {
  disposeRustMultiplexClient,
  RustMultiplexServiceWorker
} from '../../rust-runtime/rust-multiplex-client'
import type { GitWorktreeInfo } from '../../../shared/worktree/types'

export type RustWorktreePathPresence = 'directory' | 'other' | 'missing' | 'unknown'

type CatalogRequestPayload =
  | { op: 'read_admin_fingerprint'; repoPath: string }
  | { op: 'probe_worktree_paths'; paths: string[]; timeoutMs?: number }
  | { op: 'read_git_marker_signature'; repoPath: string }
  | {
      op: 'find_project_same_realpath'
      targetPath: string
      candidatePaths: string[]
      platform?: string
    }
  | {
      op: 'collapse_worktree_rows'
      repoPath: string
      worktrees: GitWorktreeInfo[]
      metaMatchPaths: string[]
      platform?: string
    }

type CatalogResponsePayload = {
  ok?: boolean
  error?: string
  fingerprint?: string | null
  results?: Record<string, RustWorktreePathPresence>
  signature?: string | null
  matchIndex?: number | null
  worktrees?: GitWorktreeInfo[]
}

let sharedWorker: RustMultiplexServiceWorker<CatalogRequestPayload, CatalogResponsePayload> | null =
  null

function getCatalogWorker(): RustMultiplexServiceWorker<
  CatalogRequestPayload,
  CatalogResponsePayload
> {
  if (!sharedWorker) {
    sharedWorker = new RustMultiplexServiceWorker<CatalogRequestPayload, CatalogResponsePayload>({
      service: 'workspace-catalog-ops'
    })
  }
  return sharedWorker
}

export function createRustWorkspaceCatalogClient(executable?: string) {
  const worker = executable
    ? new RustMultiplexServiceWorker<CatalogRequestPayload, CatalogResponsePayload>({
        service: 'workspace-catalog-ops',
        executable
      })
    : getCatalogWorker()

  return {
    async readAdminFingerprint(repoPath: string, signal?: AbortSignal): Promise<string | null> {
      const response = await worker.request({ op: 'read_admin_fingerprint', repoPath }, signal)
      return response.fingerprint ?? null
    },

    async probeWorktreePaths(
      paths: readonly string[],
      timeoutMs?: number,
      signal?: AbortSignal
    ): Promise<Record<string, RustWorktreePathPresence>> {
      const response = await worker.request(
        { op: 'probe_worktree_paths', paths: [...paths], timeoutMs },
        signal
      )
      return response.results ?? {}
    },

    async readGitMarkerSignature(repoPath: string, signal?: AbortSignal): Promise<string | null> {
      const response = await worker.request({ op: 'read_git_marker_signature', repoPath }, signal)
      return response.signature ?? null
    },

    async findProjectSameRealpathIndex(
      targetPath: string,
      candidatePaths: readonly string[],
      platform: NodeJS.Platform = process.platform,
      signal?: AbortSignal
    ): Promise<number | null> {
      const response = await worker.request(
        {
          op: 'find_project_same_realpath',
          targetPath,
          candidatePaths: [...candidatePaths],
          platform
        },
        signal
      )
      return response.matchIndex ?? null
    },

    async collapseWorktreeRows(
      repoPath: string,
      worktrees: readonly GitWorktreeInfo[],
      metaMatchPaths: readonly string[],
      platform: NodeJS.Platform = process.platform,
      signal?: AbortSignal
    ): Promise<GitWorktreeInfo[]> {
      const response = await worker.request(
        {
          op: 'collapse_worktree_rows',
          repoPath,
          worktrees: [...worktrees],
          metaMatchPaths: [...metaMatchPaths],
          platform
        },
        signal
      )
      return response.worktrees ?? []
    },

    dispose(): void {
      if (executable) {
        worker.dispose()
      }
    }
  }
}

export async function readRepoWorktreeAdminFingerprintViaRust(
  repoPath: string,
  signal?: AbortSignal
): Promise<string | null> {
  return createRustWorkspaceCatalogClient().readAdminFingerprint(repoPath, signal)
}

export async function probeWorktreePathsViaRust(
  paths: readonly string[],
  timeoutMs?: number,
  signal?: AbortSignal
): Promise<Record<string, RustWorktreePathPresence>> {
  return createRustWorkspaceCatalogClient().probeWorktreePaths(paths, timeoutMs, signal)
}

export async function readGitMarkerSignatureViaRust(
  repoPath: string,
  signal?: AbortSignal
): Promise<string | null> {
  return createRustWorkspaceCatalogClient().readGitMarkerSignature(repoPath, signal)
}

export async function findProjectAtSameRealPathViaRust<T extends { path: string }>(
  projects: readonly T[],
  targetPath: string,
  signal?: AbortSignal
): Promise<T | null> {
  if (projects.length === 0) {
    return null
  }
  const index = await createRustWorkspaceCatalogClient().findProjectSameRealpathIndex(
    targetPath,
    projects.map((project) => project.path),
    process.platform,
    signal
  )
  return index !== null && index >= 0 && index < projects.length ? projects[index] : null
}

export function disposeRustWorkspaceCatalogWorker(): void {
  sharedWorker = null
  disposeRustMultiplexClient()
}
