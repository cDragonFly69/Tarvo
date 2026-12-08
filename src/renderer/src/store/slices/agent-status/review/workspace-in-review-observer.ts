import type { StoreObserverHost } from '../../../store-observer-installers'
import type { AppState } from '../../../types'
import { agentTurnEndedUncleanly } from '../../../../../../shared/agent-status/lifecycle/agent-main-agent-verdict'
import {
  evaluateChildWorktreeAutoMergeGate,
  shouldTransitionWorkspaceToInReview,
  type ChildWorktreeMergePreflightResult
} from '../../../../../../shared/workspace/review/child-worktree-merge-types'
import { getWorktreeExecutionHostId } from '../../../../../../shared/execution-host/execution-host'
import { selectWorktreesByRepo } from '../../../workspaces/catalog/workspace-record-fields'
import { getIndexedWorktreeById } from '../../worktrees/listing/worktree-catalog-index'
import {
  inspectRuntimeChildWorktreeMerge,
  mergeRuntimeChildWorktree
} from '@/runtime/source-control/git/child-worktree-merge-client'
import {
  getChildWorktreeAutoMergeRule,
  recordChildWorktreeAutoMergeEvaluation
} from '@/lib/workspace/review/child-worktree-auto-merge-settings'

const ACTIVE_AGENT_STATES = new Set(['working', 'waiting', 'blocked'])

function resolveWorktreeIdForPane(state: AppState, paneKey: string): string | null {
  const tabId = paneKey.split(':')[0]
  if (!tabId) {
    return null
  }
  const tab = state.getTab(tabId)
  return tab?.worktreeId ?? null
}

function hasActiveAgentsInWorktree(
  state: AppState,
  worktreeId: string,
  ignorePaneKey?: string
): boolean {
  for (const [paneKey, entry] of state.agentStatusByPaneKey.entries()) {
    if (paneKey === ignorePaneKey || !entry || !ACTIVE_AGENT_STATES.has(entry.state)) {
      continue
    }
    if (resolveWorktreeIdForPane(state, paneKey) === worktreeId) {
      return true
    }
  }
  return false
}

async function handleCleanAgentTurnCompletion(
  store: StoreObserverHost,
  worktreeId: string,
  completedPaneKey: string
): Promise<void> {
  const state = store.getState()
  const worktreesByRepo = selectWorktreesByRepo(state)
  const worktree = getIndexedWorktreeById(worktreesByRepo, worktreeId)
  if (!worktree || worktree.isArchived) {
    return
  }

  const otherAgentsActive = hasActiveAgentsInWorktree(state, worktreeId, completedPaneKey)
  const lineage = state.worktreeLineageById[worktreeId]
  const parentWorktree = lineage?.parentWorktreeId
    ? getIndexedWorktreeById(worktreesByRepo, lineage.parentWorktreeId)
    : undefined
  const repo = state.repos.find((candidate) => candidate.id === worktree.repoId)
  const hostId = getWorktreeExecutionHostId(worktree, repo)

  let hasWorkspaceChanges = true
  let childPreflight: ChildWorktreeMergePreflightResult | null = null

  if (parentWorktree) {
    const inspected = await inspectRuntimeChildWorktreeMerge({
      hostId,
      parentWorktreePath: parentWorktree.path,
      childWorktreePath: worktree.path,
      connectionId: repo?.connectionId ?? undefined
    })
    childPreflight = inspected
    hasWorkspaceChanges = inspected.commitsAhead > 0 || inspected.childDirty
  }

  const latestState = store.getState()
  const latestWorktree = getIndexedWorktreeById(selectWorktreesByRepo(latestState), worktreeId)
  if (!latestWorktree) {
    return
  }

  if (
    shouldTransitionWorkspaceToInReview({
      currentStatus: latestWorktree.workspaceStatus,
      turnEndedCleanly: true,
      otherAgentsActiveInWorkspace:
        otherAgentsActive || hasActiveAgentsInWorktree(latestState, worktreeId, completedPaneKey),
      hasWorkspaceChanges
    })
  ) {
    await latestState.updateWorktreeMeta(worktreeId, { workspaceStatus: 'in-review' })
  }

  // Evaluate opt-in auto-merge rule only for child worktrees with a resolved parent.
  if (!parentWorktree || !childPreflight) {
    return
  }
  const rule = getChildWorktreeAutoMergeRule(worktree.repoId, worktreeId)
  if (!rule.enabled) {
    return
  }

  const parentAgentActive = hasActiveAgentsInWorktree(latestState, parentWorktree.id)
  const childAgentActive = hasActiveAgentsInWorktree(latestState, worktreeId)
  const gate = evaluateChildWorktreeAutoMergeGate({
    rule,
    preflight: childPreflight,
    parentAgentActive,
    childAgentActive,
    // Verification commands are explicitly opt-in; without recorded passing run, gate stays blocked when required.
    verificationStatus: rule.requireVerificationPass ? 'not-run' : 'passed',
    hostSupportsChildMerge: hostId === 'local'
  })

  if (!gate.allow) {
    recordChildWorktreeAutoMergeEvaluation(worktreeId, {
      blockedReasons: gate.blockedReasons
    })
    return
  }

  const mergeResult = await mergeRuntimeChildWorktree({
    hostId,
    parentWorktreePath: parentWorktree.path,
    childWorktreePath: worktree.path,
    strategy: rule.strategy,
    abortOnConflict: true,
    connectionId: repo?.connectionId ?? undefined
  })

  if (mergeResult.ok) {
    recordChildWorktreeAutoMergeEvaluation(worktreeId, {
      blockedReasons: [],
      lastMergedCommit: mergeResult.mergedCommit
    })
    await store.getState().updateWorktreeMeta(worktreeId, { workspaceStatus: 'completed' })
  } else {
    recordChildWorktreeAutoMergeEvaluation(worktreeId, {
      blockedReasons: mergeResult.blockedReasons ?? ['merge-conflict'],
      lastError: mergeResult.error
    })
  }
}

/** Observe clean agent turn completions to move ready workspaces into `in-review` and evaluate opt-in child auto-merge gates. */
export function installWorkspaceInReviewObserver(store: StoreObserverHost): void {
  const inFlightWorktrees = new Set<string>()
  store.subscribe((state, previous) => {
    if (state.agentStatusByPaneKey === previous.agentStatusByPaneKey) {
      return
    }
    for (const [paneKey, nextEntry] of state.agentStatusByPaneKey.entries()) {
      const prevEntry = previous.agentStatusByPaneKey.get(paneKey)
      if (
        !nextEntry ||
        prevEntry?.state !== 'working' ||
        nextEntry.state !== 'done' ||
        agentTurnEndedUncleanly(nextEntry)
      ) {
        continue
      }
      const worktreeId = resolveWorktreeIdForPane(state, paneKey)
      if (!worktreeId || inFlightWorktrees.has(worktreeId)) {
        continue
      }
      inFlightWorktrees.add(worktreeId)
      void handleCleanAgentTurnCompletion(store, worktreeId, paneKey).finally(() => {
        inFlightWorktrees.delete(worktreeId)
      })
    }
  })
}
