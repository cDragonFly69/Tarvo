import type { GitStatusEntry } from '../../shared/git/status/git-status-types'
import type {
  BranchMetadata,
  StatusPorcelainRecord
} from '../../shared/git/status/git-status-porcelain-parser'
import type { GitWorktreeInfo } from '../../shared/worktree/types'

export type RustPorcelainV2Parsed = {
  branch: BranchMetadata
  entries: GitStatusEntry[]
  ignoredPaths: string[]
  unmergedLines: string[]
  statusRecords: StatusPorcelainRecord[]
  statusLength: number
  stoppedEarly: boolean
}

export type RustPorcelainV2Result = {
  needsRescan: boolean
  parsed: RustPorcelainV2Parsed
}

export type RustPorcelainV1Record = {
  xy: string
  path: string
}

export type RustWorktreeDiffStamp = {
  value: string
  newestTimestampMs: number
  capturedAtMs: number
}

export type RustIndexLockWaitResult = {
  released: boolean
  staleSkipped: boolean
  timedOut: boolean
}

export type RustGitEnvelopeResponse = {
  id?: number
  ok: boolean
  result?: unknown
  error?: string
}

export type RustGitStampPayload = {
  stamp: { value: string; newestTimestampMs: number | null; capturedAtMs: number } | null
}

export function normalizeRustStamp(payload: RustGitStampPayload): RustWorktreeDiffStamp | null {
  if (!payload.stamp) {
    return null
  }
  return {
    value: payload.stamp.value,
    newestTimestampMs: payload.stamp.newestTimestampMs ?? Number.NEGATIVE_INFINITY,
    capturedAtMs: payload.stamp.capturedAtMs
  }
}

export type RustGitWorktreeList = GitWorktreeInfo[]
