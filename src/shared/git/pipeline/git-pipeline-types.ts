export type GitPipelineChangeStatus = 'M' | 'A' | 'D' | 'R' | '?'

export type GitPipelineChange = {
  path: string
  fileName: string
  dirPath: string
  status: GitPipelineChangeStatus | string
  insertions: number
  deletions: number
}

export type GitPipelineCommit = {
  sha: string
  shortSha: string
  subject: string
  committedAtMs: number
  isLocalOnly: boolean
}

export type GitPipelinePullRequestReview = 'approved' | 'changes' | 'pending' | 'none'

export type GitPipelinePullRequestState = 'open' | 'closed' | 'merged' | 'draft'

export type GitPipelinePullRequest = {
  number: number
  title: string
  state: GitPipelinePullRequestState
  review: GitPipelinePullRequestReview
  url: string
  updatedAtMs: number | null
}

/** Rust `workspace-git-pipeline` snapshot, before the desktop attaches pull-request metadata. */
export type GitPipelineRustSnapshot = {
  branch: string
  baseBranch: string | null
  upstream: string | null
  remoteName: string | null
  lastFetchedAtMs: number | null
  uncommittedFiles: number
  insertions: number
  deletions: number
  unpushedCommits: number
  behindCommits: number
  changes: GitPipelineChange[]
  remainingCount: number
  commits: GitPipelineCommit[]
  localOnlyCount: number
}

export type GitPipelineSnapshot = GitPipelineRustSnapshot & {
  pullRequest: GitPipelinePullRequest | null
  unavailableReason?: 'not-git' | 'unregistered'
}
