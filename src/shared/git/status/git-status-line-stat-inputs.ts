import type { GitFileStatus, GitStatusEntry } from './git-status-types'

export type GitStatusSimilarity = 'none' | 'rename' | 'copy'

export type GitStatusLineStatInputs = {
  hasStaged: boolean
  hasUnstaged: boolean
  stagedSimilarity: GitStatusSimilarity
  unstagedSimilarity: GitStatusSimilarity
  untrackedPaths: string[]
}

function observeSimilarity(
  current: GitStatusSimilarity,
  status: GitFileStatus
): GitStatusSimilarity {
  if (status === 'copied') {
    return 'copy'
  }
  return status === 'renamed' && current === 'none' ? 'rename' : current
}

export function collectGitStatusLineStatInputs(
  entries: readonly GitStatusEntry[]
): GitStatusLineStatInputs {
  let hasStaged = false
  let hasUnstaged = false
  let stagedSimilarity: GitStatusSimilarity = 'none'
  let unstagedSimilarity: GitStatusSimilarity = 'none'
  const untrackedPaths: string[] = []

  for (const entry of entries) {
    const area = entry.area
    if (area === 'staged') {
      hasStaged = true
      stagedSimilarity = observeSimilarity(stagedSimilarity, entry.status)
    } else if (area === 'unstaged') {
      hasUnstaged = true
      unstagedSimilarity = observeSimilarity(unstagedSimilarity, entry.status)
    } else if (area === 'untracked') {
      untrackedPaths.push(entry.path)
    }
  }

  return { hasStaged, hasUnstaged, stagedSimilarity, unstagedSimilarity, untrackedPaths }
}
