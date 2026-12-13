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

/**
 * Launch a single native chat session directly in the project's main directory
 * for the chosen agent without creating a new Git branch or worktree.
 */
export function launchProjectDirectAgentSession(input: {
  repo: Repo
  agent: TuiAgent
  pinHost?: boolean
}): void {
  const executionHostId = getRepoExecutionHostId(input.repo)
  const target = resolveProjectMainWorktree(input.repo, executionHostId)
  if (!target) {
    openDraftAgentSession({
      repo: input.repo,
      trigger: 'sidebar-project-header',
      initialCodeMode: 'join-workspace',
      initialAgent: input.agent,
      pinHost: input.pinHost
    })
    return
  }

  const plan = adoptAgentSessionLaunchVerdict({
    route: 'structured-native-chat',
    requestedSurface: 'chat',
    requestId: createBrowserUuid(),
    agent: input.agent,
    executionHostId
  })

  void activateAndRevealWorktree(target.id, {
    navigationIntent: 'user-open',
    revealInSidebar: false,
    executionHostId
  })

  beginStructuredAgentSessionProvisionalLaunch({
    plan,
    hooks: {},
    target: { worktreeId: target.id, executionHostId },
    focusIntent: captureNativeChatComposerFocusIntent(),
    activate: true
  })
}
