export type GitPipelinePanelIntent = 'focus-commit' | 'commit-push' | 'pull'

type Listener = (intent: GitPipelinePanelIntent) => void

let pending: GitPipelinePanelIntent | null = null
const listeners = new Set<Listener>()

/** Ask the open source-control panel to run an existing commit, push, or pull action. */
export function publishGitPipelineIntent(intent: GitPipelinePanelIntent): void {
  if (listeners.size === 0) {
    pending = intent
    return
  }
  for (const listener of listeners) {
    listener(intent)
  }
}

export function subscribeGitPipelineIntent(listener: Listener): () => void {
  listeners.add(listener)
  if (pending) {
    const intent = pending
    pending = null
    listener(intent)
  }
  return () => {
    listeners.delete(listener)
  }
}
