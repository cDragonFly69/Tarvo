import { useAppStore } from '@/store/index'
import { isTuiAgent } from '../../../../../shared/agent-launch/catalog/tui-agent-config'
import type { TuiAgent } from '../../../../../shared/agent-launch/catalog/tui-agent'
import { getRepoExecutionHostId } from '../../../../../shared/execution-host/execution-host'
import { createNonSecureContextUuid as createBrowserUuid } from '../../../../../shared/identifiers/non-secure-context-uuid'
import type { Repo } from '../../../../../shared/repository/repo-types'
import type { Worktree } from '../../../../../shared/worktree/types'
import { isDefaultBranchWorkspace } from '../../../../../shared/worktree/visibility/workspace-kinds'
import { captureNativeChatComposerFocusIntent } from '@/components/native-chat/composer/focus/native-chat-composer-focus-intent'
import { adoptAgentSessionLaunchVerdict } from '@/lib/agent-session/launch/routing/agent-session-launch-plan'
import { beginStructuredAgentSessionProvisionalLaunch } from '@/lib/agent-session/structured-agent-session-provisional-tab'
import { activateAndRevealWorktree } from '@/lib/workspace/activation/worktree-activation'
import { openDraftAgentSession, resolveDraftRepoWorktrees } from './draft-agent-session-flow'
import { launchAgentInNewTabWithOutcome } from '@/lib/agent-session/launch/new-tab/launch-agent-in-new-tab'
import {
  recentChatSelection,
  rememberChatSelection,
  chatLaunchSelection
} from '@/lib/agent-session/launch/recent-chat-selection'
import {
  agentChoiceMayOpenAsChat,
  agentsOfferedForLaunch
} from '@/lib/agent-session/launch/inventory/host-chat-program'
import { routeHostStatuses } from '@/lib/agent-session/launch/routing/agent-launch-route-input'
import { chatProviderAgents } from '@/runtime/native-chat/agent-catalogs/chat-provider-agents'
import { isGitRepoKind } from '../../../../../shared/repository/repo-kind'
import { selectKnownWorktreeById } from '@/store/workspaces/selection/known-worktree-selection'
import { selectRepoByIdForActiveWorkspace } from '@/store/repos/active-workspace-repository'
import { selectRepoSshGateInput } from '@/lib/workspace/catalog/repo-ssh-connection'
import { getSelectedRepoSshGate } from './new-workspace-ssh-gate'

const CORE_QUICK_SESSION_AGENTS: readonly TuiAgent[] = [
  'antigravity',
  'codex',
  'claude',
  'dsh',
  'opencode',
  'opencode2',
  'cursor',
  'kimi',
  'grok'
]

const FALLBACK_QUICK_SESSION_AGENTS: readonly TuiAgent[] = ['antigravity', 'codex', 'claude', 'dsh']

/** Build the ordered, enabled list of agents for the project header quick-session menu. */
export function resolveProjectQuickSessionAgents(
  detectedAgentIds: readonly string[] | null | undefined,
  disabledTuiAgents: readonly string[] | null | undefined,
  defaultTuiAgent: string | null | undefined
): TuiAgent[] {
  const disabled = new Set(disabledTuiAgents ?? [])
  const detected =
    detectedAgentIds && detectedAgentIds.length > 0
      ? new Set(detectedAgentIds.filter((id): id is TuiAgent => isTuiAgent(id)))
      : null

  const ordered: TuiAgent[] = []
  const pushIfAllowed = (candidate: TuiAgent): void => {
    if (disabled.has(candidate) || ordered.includes(candidate)) {
      return
    }
    if (detected && !detected.has(candidate)) {
      return
    }
    ordered.push(candidate)
  }

  if (defaultTuiAgent && isTuiAgent(defaultTuiAgent)) {
    pushIfAllowed(defaultTuiAgent)
  }
  for (const agent of CORE_QUICK_SESSION_AGENTS) {
    pushIfAllowed(agent)
  }
  if (detected) {
    for (const agent of detected) {
      pushIfAllowed(agent)
    }
  }
  if (ordered.length > 0) {
    return ordered
  }
  return FALLBACK_QUICK_SESSION_AGENTS.filter((agent) => !disabled.has(agent))
}

/** Prefer the repo's default/main workspace so daily sessions stay in the local project root. */
export function resolveProjectMainWorktree(
  repo: Repo,
  executionHostId = getRepoExecutionHostId(repo)
): Worktree | null {
  const worktrees = resolveDraftRepoWorktrees(repo.id, executionHostId)
  if (worktrees.length === 0) {
    return null
  }
  return (
    worktrees.find((wt) => isDefaultBranchWorkspace(wt, repo)) ??
    worktrees.find((wt) => wt.id === useAppStore.getState().activeWorktreeId) ??
    worktrees[0] ??
    null
  )
}

export function projectSessionChoices(repo: Repo) {
  const state = useAppStore.getState()
  const executionHostId = getRepoExecutionHostId(repo)
  const workspace = {
    kind: isGitRepoKind(repo) ? ('git-worktree' as const) : ('folder' as const),
    executionHostId,
    repoId: repo.id
  }
  const detected = state.detectedAgentIds?.filter(isTuiAgent) ?? null
  const recent = recentChatSelection(executionHostId)
  const offered = agentsOfferedForLaunch(state, workspace, detected, recent?.agent)
  const agents = resolveProjectQuickSessionAgents(
    offered.length ? offered : detected,
    state.settings?.disabledTuiAgents,
    state.settings?.defaultTuiAgent
  )
  const registered = chatProviderAgents(executionHostId, routeHostStatuses({}))
  const native = agents.filter(
    (agent) =>
      (registered.includes(agent) || CORE_QUICK_SESSION_AGENTS.includes(agent)) &&
      agentChoiceMayOpenAsChat(state, agent, workspace, detected, 'chat')
  )
  const preferred = recent && native.includes(recent.agent) ? recent.agent : native[0]
  return { agents, native, preferred }
}

export function launchActiveProjectChat(): boolean {
  const state = useAppStore.getState()
  const active = selectKnownWorktreeById(state, state.activeWorktreeId)
  const repo =
    selectRepoByIdForActiveWorkspace(state, active?.repoId ?? state.activeRepoId) ??
    (!active && !state.activeRepoId ? state.repos[0] : undefined)
  if (
    !repo ||
    getSelectedRepoSshGate(selectRepoSshGateInput(state, routeHostStatuses({}), repo))
      .selectedRepoRequiresConnection
  ) {
    return false
  }
  launchProjectDirectAgentSession({ repo, target: active ?? undefined })
  return true
}

export function launchProjectDirectAgentSession(input: {
  repo: Repo
  agent?: TuiAgent
  target?: Worktree
  pinHost?: boolean
}): void {
  const executionHostId = getRepoExecutionHostId(input.repo)
  const target = input.target ?? resolveProjectMainWorktree(input.repo, executionHostId)
  const { native, preferred } = projectSessionChoices(input.repo)
  const agent = input.agent ?? preferred
  if (!target || !agent) {
    openDraftAgentSession({
      repo: input.repo,
      trigger: 'sidebar-project-header',
      initialCodeMode: 'join-workspace',
      initialAgent: agent,
      pinHost: input.pinHost
    })
    return
  }

  void activateAndRevealWorktree(target.id, {
    navigationIntent: 'user-open',
    revealInSidebar: false,
    executionHostId
  })

  if (!native.includes(agent)) {
    launchAgentInNewTabWithOutcome({
      requestId: createBrowserUuid(),
      agent,
      worktreeId: target.id,
      requestedSurface: 'terminal',
      selectedExecutionHostId: executionHostId,
      workspaceExecutionHostId: executionHostId
    })
    return
  }
  const plan = adoptAgentSessionLaunchVerdict({
    route: 'structured-native-chat',
    requestedSurface: 'chat',
    requestId: createBrowserUuid(),
    agent,
    executionHostId,
    ...chatLaunchSelection(agent, executionHostId)
  })
  beginStructuredAgentSessionProvisionalLaunch({
    plan,
    hooks: {
      onStructuredReady: () => {
        if (recentChatSelection(executionHostId)?.agent !== agent) {
          rememberChatSelection({ agent }, executionHostId)
        }
      }
    },
    target: { worktreeId: target.id, executionHostId },
    focusIntent: captureNativeChatComposerFocusIntent(),
    activate: true
  })
}
