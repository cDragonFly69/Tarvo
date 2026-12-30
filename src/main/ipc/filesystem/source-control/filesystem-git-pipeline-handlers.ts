import { ipcMain } from 'electron'
import { realpath } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { isAbsolute, resolve } from 'node:path'
import type { PRInfo } from '../../../../shared/github/pull-requests/pull-request-types'
import type {
  GitPipelinePullRequest,
  GitPipelinePullRequestReview,
  GitPipelineSnapshot
} from '../../../../shared/git/pipeline/git-pipeline-types'
import { getPRForBranch } from '../../../github/client/lookup/get-pr-for-branch'
import { readGitPipelineSnapshot } from '../../../git/git-pipeline-client'
import { resolveRegisteredWorktreePath } from '../../worktrees/removal/registered-worktree-roots-cache'
import type { FilesystemHandlerContext } from '../filesystem-handler-context'

const PULL_REQUEST_LOOKUP_MS = 4_000
const DEFAULT_CHANGE_LIMIT = 8
const DEFAULT_COMMIT_LIMIT = 12
const MAX_PIPELINE_LIMIT = 50

function pipelineLimit(value: number | undefined, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
    return fallback
  }
  return Math.min(MAX_PIPELINE_LIMIT, Math.trunc(value))
}

function reviewForPullRequest(pr: PRInfo): GitPipelinePullRequestReview {
  if (pr.reviewDecision === 'APPROVED' || pr.state === 'merged') {
    return 'approved'
  }
  if (pr.reviewDecision === 'CHANGES_REQUESTED') {
    return 'changes'
  }
  if (pr.state === 'open' || pr.state === 'draft') {
    return 'pending'
  }
  return 'none'
}

function pullRequestCard(pr: PRInfo): GitPipelinePullRequest {
  const updatedAtMs = Date.parse(pr.updatedAt)
  return {
    number: pr.number,
    title: pr.title,
    state: pr.state,
    review: reviewForPullRequest(pr),
    url: pr.url,
    updatedAtMs: Number.isFinite(updatedAtMs) ? updatedAtMs : null
  }
}

async function e2eTempWorktree(worktreePath: string): Promise<string | null> {
  if (process.env.TAVRO_E2E_GIT_PIPELINE !== '1') {
    return null
  }
  if (!isAbsolute(worktreePath)) {
    return null
  }
  let resolved = resolve(worktreePath)
  try {
    resolved = await realpath(resolved)
  } catch {
    return null
  }
  const root = await realpath(tmpdir())
  if (resolved !== root && !resolved.startsWith(`${root}/`)) {
    return null
  }
  return resolved
}

async function lookupPullRequest(
  worktreePath: string,
  branch: string
): Promise<GitPipelinePullRequest | null> {
  if (!branch || branch === 'HEAD') {
    return null
  }
  const lookup = getPRForBranch(worktreePath, branch).catch(() => null)
  const timed = new Promise<PRInfo | null>((resolve) => {
    setTimeout(() => resolve(null), PULL_REQUEST_LOOKUP_MS)
  })
  const pr = await Promise.race([lookup, timed])
  return pr ? pullRequestCard(pr) : null
}

function emptyUnavailableSnapshot(reason: 'not-git' | 'unregistered'): GitPipelineSnapshot {
  return {
    branch: '',
    baseBranch: null,
    upstream: null,
    remoteName: null,
    lastFetchedAtMs: null,
    uncommittedFiles: 0,
    insertions: 0,
    deletions: 0,
    unpushedCommits: 0,
    behindCommits: 0,
    changes: [],
    remainingCount: 0,
    commits: [],
    localOnlyCount: 0,
    pullRequest: null,
    unavailableReason: reason
  }
}

function isNonGitPipelineError(cause: unknown): boolean {
  const message = cause instanceof Error ? cause.message : String(cause ?? '')
  return /not a git repository|could not find repository|not inside a git/i.test(message)
}

export function registerFilesystemGitPipelineHandlers(context: FilesystemHandlerContext): void {
  const { store } = context
  ipcMain.handle(
    'git:getPipelineSnapshot',
    async (
      _event,
      args: { worktreePath?: string; changeLimit?: number; commitLimit?: number }
    ): Promise<GitPipelineSnapshot> => {
      if (!args || typeof args.worktreePath !== 'string' || args.worktreePath.length === 0) {
        return emptyUnavailableSnapshot('not-git')
      }
      let worktreePath: string
      try {
        worktreePath =
          (await e2eTempWorktree(args.worktreePath)) ??
          (await resolveRegisteredWorktreePath(args.worktreePath, store))
      } catch {
        return emptyUnavailableSnapshot('not-git')
      }
      try {
        const snapshot = await readGitPipelineSnapshot(
          worktreePath,
          pipelineLimit(args.changeLimit, DEFAULT_CHANGE_LIMIT),
          pipelineLimit(args.commitLimit, DEFAULT_COMMIT_LIMIT)
        )
        const pullRequest = await lookupPullRequest(worktreePath, snapshot.branch)
        return { ...snapshot, pullRequest }
      } catch (cause) {
        if (isNonGitPipelineError(cause)) {
          return emptyUnavailableSnapshot('not-git')
        }
        throw cause
      }
    }
  )
}
