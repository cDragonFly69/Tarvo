import { useAppStore } from '@/store/index'
import type { Repo } from '../../../../../shared/repository/repo-types'
import { isGitRepoKind } from '../../../../../shared/repository/repo-kind'
import {
  getRepoExecutionHostId,
  getWorktreeExecutionHostId,
  type ExecutionHostId
} from '../../../../../shared/execution-host/execution-host'
import type { Worktree } from '../../../../../shared/worktree/types'
import { isWorktreeRetiredByRemoval } from '../../../../../shared/worktree/removal/removal-visibility'
import { isDefaultBranchWorkspace } from '../../../../../shared/worktree/visibility/workspace-kinds'
import type { TuiAgent } from '../../../../../shared/agent-launch/catalog/tui-agent'
import { pickQuickWorkspaceAgent } from '../../../../../shared/agent-launch/catalog/quick-workspace-agent-selection'
import {
  resolveAvailableAgentLaunchCodeModes,
  resolveChildWorkspaceBaseBranch,
  resolveDefaultAgentLaunchCodeMode,
  validateChildWorkspaceParent,
  type AgentLaunchCodeMode,
  type AgentLaunchTriggerOrigin
} from '../../../../../shared/workspace/creation/agent-launch-code-mode'
import { createNonSecureContextUuid as createBrowserUuid } from '../../../../../shared/identifiers/non-secure-context-uuid'
import { getSuggestedCreatureName } from '@/components/sidebar/workspace-creation/naming/worktree-name-suggestions'
import type {
  PendingWorktreeCreation,
  WorktreeCreationRequest
} from '@/lib/workspace/creation/pending-worktree-creation'
import { selectWorktreesByRepo } from '@/store/workspaces/catalog/workspace-record-fields'
import { getIndexedAllWorktrees } from '@/store/slices/worktrees/listing/worktree-catalog-index'
import { getRepoWorkspaceCreationTargetHint } from '@/lib/workspace/creation/project-host-workspace-target'

export type OpenDraftAgentSessionInput = {
  repo: Repo
  trigger: AgentLaunchTriggerOrigin
  pinHost?: boolean
  initialCodeMode?: AgentLaunchCodeMode
  initialTargetWorktreeId?: string | null
  initialParentWorktreeId?: string | null
  initialAgent?: TuiAgent
}

export type DraftAgentSessionPatch = {
  codeMode?: AgentLaunchCodeMode
  agent?: TuiAgent
  targetWorktreeId?: string | null
  parentWorktreeId?: string | null
  customName?: string
  baseBranch?: string
}

/** Active, non-archived worktrees belonging to this repo on the same execution host. */
export function resolveDraftRepoWorktrees(
  repoId: string,
  executionHostId: ExecutionHostId,
  worktreesByRepoOverride?: Record<string, Worktree[]>
): Worktree[] {
  const state = useAppStore.getState()
  const worktreesByRepo = worktreesByRepoOverride ?? selectWorktreesByRepo(state)
  const repo = state.repos.find((candidate) => candidate.id === repoId)
  return getIndexedAllWorktrees(worktreesByRepo).filter(
    (wt) =>
      wt.repoId === repoId &&
      !wt.isArchived &&
      !isWorktreeRetiredByRemoval(wt) &&
      getWorktreeExecutionHostId(wt, repo) === executionHostId
  )
}

function resolveDefaultDraftAgent(
  state: ReturnType<typeof useAppStore.getState>,
  preferred?: TuiAgent
): TuiAgent {
  if (preferred) {
    return preferred
  }
  const detected =
    state.detectedAgentIds && state.detectedAgentIds.length > 0 ? state.detectedAgentIds : null
  const picked = pickQuickWorkspaceAgent(
    state.settings?.defaultTuiAgent,
    detected,
    state.settings?.disabledTuiAgents
  )
  return picked ?? 'claude'
}

/** Open a pure local draft session; creates no Git branch, directory, or remote write until first send. */
export function openDraftAgentSession(input: OpenDraftAgentSessionInput): string {
  const store = useAppStore.getState()
  const executionHostId = getRepoExecutionHostId(input.repo)
  const repoIsGit = isGitRepoKind(input.repo)
  const repoWorktrees = resolveDraftRepoWorktrees(input.repo.id, executionHostId)
  const activeWorktree = repoWorktrees.find((wt) => wt.id === store.activeWorktreeId) ?? null
  const availability = {
    repoIsGit,
    hasActiveWorktree: activeWorktree !== null,
    hasJoinableWorktree: repoWorktrees.length > 0,
    hasParentWorktreeCandidate: repoIsGit && repoWorktrees.length > 0
  }
  const availableModes = resolveAvailableAgentLaunchCodeModes(availability)
  const codeMode =
    input.initialCodeMode && availableModes.includes(input.initialCodeMode)
      ? input.initialCodeMode
      : resolveDefaultAgentLaunchCodeMode(input.trigger, availability)

  const defaultMainWorktree =
    repoWorktrees.find((wt) => isDefaultBranchWorkspace(wt, input.repo)) ?? null
  const defaultTargetWorktree =
    repoWorktrees.find((wt) => wt.id === input.initialTargetWorktreeId) ??
    (input.trigger === 'sidebar-project-header' ? defaultMainWorktree : null) ??
    activeWorktree ??
    defaultMainWorktree ??
    repoWorktrees[0] ??
    null

  const defaultParentWorktree =
    repoWorktrees.find((wt) => wt.id === input.initialParentWorktreeId) ??
    activeWorktree ??
    repoWorktrees[0] ??
    null

  const childBase =
    codeMode === 'new-child-workspace' && defaultParentWorktree
      ? resolveChildWorkspaceBaseBranch(defaultParentWorktree)
      : { baseBranch: undefined, compareBaseRef: undefined }

  const agent = resolveDefaultDraftAgent(store, input.initialAgent)
  const suggestedName = getSuggestedCreatureName(selectWorktreesByRepo(store))
  const creationId = createBrowserUuid()
  const targetHint = getRepoWorkspaceCreationTargetHint(input.repo, store.projectHostSetups)

  const request: WorktreeCreationRequest = {
    repoId: input.repo.id,
    executionHostId,
    workspaceRunContext:
      targetHint && targetHint.projectHostSetupId
        ? {
            kind: 'workspace-run',
            projectId: targetHint.projectId,
            hostId: targetHint.hostId,
            projectHostSetupId: targetHint.projectHostSetupId,
            repoId: input.repo.id,
            path: input.repo.path
          }
        : null,
    name: suggestedName,
    nameWasGenerated: true,
    displayName: suggestedName,
    displayNameKind: 'generated',
    ...(childBase.baseBranch ? { baseBranch: childBase.baseBranch } : {}),
    ...(childBase.compareBaseRef ? { compareBaseRef: childBase.compareBaseRef } : {}),
    ...(codeMode === 'new-child-workspace' && defaultParentWorktree
      ? { parentWorktreeId: defaultParentWorktree.id }
      : {}),
    setupDecision: 'inherit',
    telemetrySource: input.trigger === 'command-palette' ? 'command_palette' : 'sidebar',
    agent,
    agentLaunchRoute: 'structured-native-chat',
    pendingFirstAgentMessageRename: true,
    note: '',
    startupPlan: null,
    quickPrompt: '',
    quickTelemetry: null
  }

  const entry: PendingWorktreeCreation = {
    creationId,
    phase: 'preparing',
    status: 'draft',
    codeMode,
    draftOrigin: input.trigger,
    targetWorktreeId: defaultTargetWorktree?.id ?? null,
    startedAt: Date.now(),
    indeterminate: executionHostId !== 'local',
    loaderVisible: true,
    request
  }

  store.beginPendingWorktreeCreation(entry)
  store.setActiveView('terminal')
  store.setSidebarOpen(true)
  return creationId
}

/** Update code-use mode, agent, parent worktree, or name on an unmaterialized draft session. */
export function updateDraftAgentSession(
  creationId: string,
  patch: DraftAgentSessionPatch
): boolean {
  const store = useAppStore.getState()
  const entry = store.pendingWorktreeCreations[creationId]
  if (!entry || entry.status !== 'draft') {
    return false
  }
  const executionHostId = entry.request.executionHostId ?? 'local'
  const repoWorktrees = resolveDraftRepoWorktrees(entry.request.repoId, executionHostId)
  const nextCodeMode = patch.codeMode ?? entry.codeMode ?? 'new-independent-task'
  let nextRequest: WorktreeCreationRequest = {
    ...entry.request,
    ...(patch.agent ? { agent: patch.agent } : {})
  }

  if (patch.customName !== undefined) {
    const trimmed = patch.customName.trim()
    if (trimmed) {
      nextRequest = {
        ...nextRequest,
        name: trimmed,
        displayName: trimmed,
        nameWasGenerated: false,
        displayNameKind: 'user',
        pendingFirstAgentMessageRename: false
      }
    }
  }

  if (patch.baseBranch !== undefined) {
    nextRequest = {
      ...nextRequest,
      baseBranch: patch.baseBranch || undefined,
      compareBaseRef: patch.baseBranch || undefined
    }
  }

  if (nextCodeMode === 'new-child-workspace') {
    const desiredParentId =
      patch.parentWorktreeId !== undefined
        ? patch.parentWorktreeId
        : (entry.request.parentWorktreeId ?? entry.targetWorktreeId ?? repoWorktrees[0]?.id ?? null)
    const parent = repoWorktrees.find((wt) => wt.id === desiredParentId) ?? null
    if (parent) {
      const validation = validateChildWorkspaceParent({
        childRepoId: entry.request.repoId,
        childHostId: executionHostId,
        parent
      })
      if (validation.ok) {
        nextRequest = {
          ...nextRequest,
          parentWorktreeId: parent.id,
          baseBranch: validation.baseBranch,
          compareBaseRef: validation.compareBaseRef
        }
      }
    }
  } else if (patch.codeMode !== undefined) {
    const {
      parentWorktreeId: _dropParent,
      baseBranch: _dropBase,
      compareBaseRef: _dropCompare,
      ...rest
    } = nextRequest
    nextRequest = rest
  }

  store.updatePendingWorktreeCreation(creationId, {
    codeMode: nextCodeMode,
    ...(patch.targetWorktreeId !== undefined ? { targetWorktreeId: patch.targetWorktreeId } : {}),
    request: nextRequest
  })
  return true
}

/** Escape hatch to open the full workspace composer modal pre-seeded with the draft's target & parent. */
export function openAdvancedComposerFromDraft(creationId: string): void {
  const store = useAppStore.getState()
  const entry = store.pendingWorktreeCreations[creationId]
  if (!entry) {
    return
  }
  const repo = store.repos.find((candidate) => candidate.id === entry.request.repoId)
  const targetHint = repo
    ? getRepoWorkspaceCreationTargetHint(repo, store.projectHostSetups)
    : undefined
  const modalData = {
    initialRepoId: entry.request.repoId,
    ...(targetHint ? { initialWorkspaceTarget: targetHint } : {}),
    ...(entry.request.parentWorktreeId
      ? { initialParentWorktreeId: entry.request.parentWorktreeId }
      : {}),
    ...(entry.request.baseBranch ? { initialBaseBranch: entry.request.baseBranch } : {}),
    ...(!entry.request.nameWasGenerated ? { prefilledName: entry.request.name } : {}),
    telemetrySource: entry.request.telemetrySource ?? 'sidebar'
  }
  store.removePendingWorktreeCreation(creationId, { cleanupVm: false })
  store.openModal('new-workspace-composer', modalData)
}
