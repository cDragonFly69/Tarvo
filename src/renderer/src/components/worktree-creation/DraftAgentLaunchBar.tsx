import React, { useMemo } from 'react'
import { ArrowRight, GitBranch, SlidersHorizontal } from 'lucide-react'
import { getDraftAgentModeMeta } from './draft-agent-mode-meta'
import { useAppStore } from '@/store/index'
import { cn } from '@/lib/class-names'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@/components/ui/select'
import { useTranslate } from '@/i18n/use-translate'
import { isGitRepoKind } from '../../../../shared/repository/repo-kind'
import type { TuiAgent } from '../../../../shared/agent-launch/catalog/tui-agent'
import {
  resolveAvailableAgentLaunchCodeModes,
  resolveChildWorkspaceBaseBranch,
  type AgentLaunchCodeMode
} from '../../../../shared/workspace/creation/agent-launch-code-mode'
import {
  openAdvancedComposerFromDraft,
  resolveDraftRepoWorktrees,
  updateDraftAgentSession
} from '@/lib/workspace/creation/draft-agent-session-flow'
import { launchInExistingWorkspaceFromDraft } from '@/lib/workspace/creation/draft-agent-session-submit'
import { structuredAgentLabel } from '@/lib/agent-session/launch/structured-agent-session-launch-label'
import { branchDisplayName } from '@/components/sidebar/workspace-card/identity/worktree-branch-display'
import { parseExecutionHostId } from '../../../../shared/execution-host/execution-host'
import {
  agentMenuRowSupportsChat,
  agentMenuRowReady
} from '../../../../shared/agent-launch/picker/agent-launch-picker-rows'
import { useAgentMenuObservation } from '../agent/launch-menu/use-new-tab-agent-menu-rows'
import type { AgentDetectionTarget } from '@/lib/agent-session/launch/inventory/useDetectedAgents'
import { selectWorktreesByRepo } from '@/store/workspaces/catalog/workspace-record-fields'

export type DraftAgentWorkspaceChoice = {
  id: string
  displayName: string
  branchLabel: string | null
}

export type DraftAgentLaunchBarViewProps = {
  projectName: string
  repoIsGit: boolean
  codeMode: AgentLaunchCodeMode
  availableModes: readonly AgentLaunchCodeMode[]
  agent: TuiAgent
  availableAgents: readonly TuiAgent[]
  workspaces: readonly DraftAgentWorkspaceChoice[]
  targetWorktreeId: string | null
  parentWorktreeId: string | null
  baseBranchLabel: string | null
  onSelectMode: (mode: AgentLaunchCodeMode) => void
  onSelectAgent: (agent: TuiAgent) => void
  onSelectTargetWorktree: (worktreeId: string) => void
  onSelectParentWorktree: (worktreeId: string) => void
  onOpenExistingImmediately?: () => void
  onOpenAdvanced?: () => void
}

/** Pure presentational bar for selecting how a draft agent session uses project code. */
export function DraftAgentLaunchBarView({
  projectName,
  repoIsGit,
  codeMode,
  availableModes,
  agent,
  availableAgents,
  workspaces,
  targetWorktreeId,
  parentWorktreeId,
  baseBranchLabel,
  onSelectMode,
  onSelectAgent,
  onSelectTargetWorktree,
  onSelectParentWorktree,
  onOpenExistingImmediately,
  onOpenAdvanced
}: DraftAgentLaunchBarViewProps): React.JSX.Element {
  const t = useTranslate()
  const activeMeta = getDraftAgentModeMeta(codeMode, repoIsGit, t)
  const selectedTarget = workspaces.find((item) => item.id === targetWorktreeId) ?? workspaces[0]
  const selectedParent = workspaces.find((item) => item.id === parentWorktreeId) ?? workspaces[0]
  const usesExistingWorkspace = codeMode === 'current-workspace' || codeMode === 'join-workspace'

  return (
    <div data-slot="draft-agent-launch-bar" className="mx-auto w-full max-w-2xl px-4 pt-5 pb-2">
      <div className="rounded-xl border border-border bg-card p-3 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5">
          <div className="flex min-w-0 items-center gap-2">
            <span className="truncate text-sm font-medium text-foreground">
              {t('auto.components.worktree.creation.DraftAgentLaunchBar.title', '新建智能体')}
            </span>
            <Badge variant="secondary" className="max-w-44 truncate text-2xs font-normal">
              {projectName}
            </Badge>
            {!repoIsGit ? (
              <Badge variant="outline" className="text-2xs font-normal text-muted-foreground">
                {t(
                  'auto.components.worktree.creation.DraftAgentLaunchBar.folderMode',
                  '文件夹项目'
                )}
              </Badge>
            ) : null}
          </div>
          {onOpenAdvanced ? (
            <Button
              type="button"
              variant="ghost"
              size="xs"
              className="text-muted-foreground hover:text-foreground"
              onClick={onOpenAdvanced}
            >
              <SlidersHorizontal className="size-3.5" />
              {t('auto.components.worktree.creation.DraftAgentLaunchBar.advanced', '高级选项')}
            </Button>
          ) : null}
        </div>

        <div
          role="radiogroup"
          aria-label={t(
            'auto.components.worktree.creation.DraftAgentLaunchBar.modeGroup',
            '代码使用方式'
          )}
          className="grid grid-cols-1 gap-1.5 sm:grid-cols-2"
        >
          {availableModes.map((mode) => {
            const meta = getDraftAgentModeMeta(mode, repoIsGit, t)
            const Icon = meta.icon
            const selected = mode === codeMode
            return (
              <button
                key={mode}
                type="button"
                role="radio"
                aria-checked={selected}
                data-code-mode={mode}
                onClick={() => onSelectMode(mode)}
                className={cn(
                  'flex items-start gap-2.5 rounded-md border px-2.5 py-2 text-left transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring',
                  selected
                    ? 'border-ring/50 bg-accent text-foreground'
                    : 'border-border bg-background/60 text-muted-foreground hover:bg-accent/60 hover:text-foreground'
                )}
              >
                <Icon
                  className={cn(
                    'mt-0.5 size-4 shrink-0',
                    selected ? 'text-foreground' : 'text-muted-foreground'
                  )}
                />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-xs font-medium text-foreground">
                    {meta.title}
                  </span>
                  <span className="mt-0.5 block text-2xs leading-snug text-muted-foreground">
                    {meta.summary}
                  </span>
                </span>
              </button>
            )
          })}
        </div>

        <div className="mt-2.5 flex flex-wrap items-center gap-2 border-t border-border pt-2.5 text-xs">
          <div className="flex items-center gap-1.5">
            <span className="text-2xs text-muted-foreground">
              {t('auto.components.worktree.creation.DraftAgentLaunchBar.agent', '智能体')}
            </span>
            <Select value={agent} onValueChange={(value) => onSelectAgent(value as TuiAgent)}>
              <SelectTrigger className="h-7 w-auto min-w-28 text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {availableAgents.map((candidate) => (
                  <SelectItem key={candidate} value={candidate}>
                    {structuredAgentLabel(candidate)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {codeMode === 'join-workspace' && workspaces.length > 0 ? (
            <div className="flex min-w-0 items-center gap-1.5">
              <span className="text-2xs text-muted-foreground">
                {t(
                  'auto.components.worktree.creation.DraftAgentLaunchBar.targetWorkspace',
                  '工作区'
                )}
              </span>
              <Select
                value={selectedTarget?.id ?? ''}
                onValueChange={(value) => onSelectTargetWorktree(value)}
              >
                <SelectTrigger className="h-7 max-w-56 text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {workspaces.map((item) => (
                    <SelectItem key={item.id} value={item.id}>
                      {item.displayName}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          ) : null}

          {codeMode === 'current-workspace' && selectedTarget ? (
            <div className="flex min-w-0 items-center gap-1 text-2xs text-muted-foreground">
              <GitBranch className="size-3 shrink-0" />
              <span className="truncate font-mono">
                {selectedTarget.branchLabel ?? selectedTarget.displayName}
              </span>
            </div>
          ) : null}

          {codeMode === 'new-child-workspace' && workspaces.length > 0 ? (
            <div className="flex min-w-0 flex-wrap items-center gap-1.5">
              <span className="text-2xs text-muted-foreground">
                {t(
                  'auto.components.worktree.creation.DraftAgentLaunchBar.parentWorkspace',
                  '父工作区'
                )}
              </span>
              <Select
                value={selectedParent?.id ?? ''}
                onValueChange={(value) => onSelectParentWorktree(value)}
              >
                <SelectTrigger className="h-7 max-w-56 text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {workspaces.map((item) => (
                    <SelectItem key={item.id} value={item.id}>
                      {item.displayName}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {baseBranchLabel ? (
                <Badge variant="outline" className="gap-1 font-mono text-2xs font-normal">
                  <GitBranch className="size-3" />
                  {baseBranchLabel}
                </Badge>
              ) : null}
            </div>
          ) : null}

          <div className="ml-auto flex items-center gap-2">
            <span className="hidden text-2xs text-muted-foreground md:inline">
              {usesExistingWorkspace
                ? t(
                    'auto.components.worktree.creation.DraftAgentLaunchBar.sharedHint',
                    '不新建分支'
                  )
                : activeMeta.id === 'new-child-workspace'
                  ? t(
                      'auto.components.worktree.creation.DraftAgentLaunchBar.childHint',
                      '发送时建子工作树，空草稿不留残余'
                    )
                  : t(
                      'auto.components.worktree.creation.DraftAgentLaunchBar.lazyHint',
                      '发送时按需创建，空草稿不留分支'
                    )}
            </span>
            {usesExistingWorkspace && onOpenExistingImmediately ? (
              <Button
                type="button"
                variant="secondary"
                size="xs"
                onClick={onOpenExistingImmediately}
              >
                {t('auto.components.worktree.creation.DraftAgentLaunchBar.openNow', '直接进入会话')}
                <ArrowRight className="size-3" />
              </Button>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  )
}

/** Connected draft launch bar bound to a pending draft entry in the app store. */
export function DraftAgentLaunchBar({
  creationId
}: {
  creationId: string
}): React.JSX.Element | null {
  const entry = useAppStore((s) => s.pendingWorktreeCreations[creationId])
  const activeWorktreeId = useAppStore((s) => s.activeWorktreeId)
  const repos = useAppStore((s) => s.repos)
  const worktreesByRepo = useAppStore(selectWorktreesByRepo)
  const repo = repos.find((candidate) => candidate.id === entry?.request.repoId)
  const executionHostId = entry?.request.executionHostId ?? 'local'
  const host = parseExecutionHostId(executionHostId)
  const detectionTarget: AgentDetectionTarget | undefined =
    host?.kind === 'runtime'
      ? { kind: 'runtime', environmentId: host.environmentId }
      : host?.kind === 'ssh'
        ? { kind: 'ssh', connectionId: host.targetId }
        : host?.kind === 'local'
          ? { kind: 'local' }
          : undefined
  const observation = useAgentMenuObservation(
    entry
      ? {
          workspace: {
            kind: repo && !isGitRepoKind(repo) ? 'folder' : 'git-worktree',
            repoId: entry.request.repoId,
            executionHostId
          }
        }
      : null,
    entry?.status === 'draft',
    detectionTarget
  )
  const menu = observation.model

  const model = useMemo(() => {
    if (!entry || entry.status !== 'draft' || !entry.request.agent) {
      return null
    }
    const repo = repos.find((candidate) => candidate.id === entry.request.repoId)
    const repoIsGit = repo ? isGitRepoKind(repo) : true
    const executionHostId = entry.request.executionHostId ?? 'local'
    const repoWorktrees = resolveDraftRepoWorktrees(
      entry.request.repoId,
      executionHostId,
      worktreesByRepo
    )
    const hasActiveWorktree = repoWorktrees.some((wt) => wt.id === activeWorktreeId)
    const availableModes = resolveAvailableAgentLaunchCodeModes({
      repoIsGit,
      hasActiveWorktree,
      hasJoinableWorktree: repoWorktrees.length > 0,
      hasParentWorktreeCandidate: repoIsGit && repoWorktrees.length > 0
    })
    const codeMode =
      entry.codeMode && availableModes.includes(entry.codeMode)
        ? entry.codeMode
        : (availableModes[0] ?? 'new-independent-task')

    const workspaces: DraftAgentWorkspaceChoice[] = repoWorktrees.map((wt) => ({
      id: wt.id,
      displayName: wt.displayName,
      branchLabel: wt.branch ? branchDisplayName(wt.branch) : null
    }))
    const parent = repoWorktrees.find((wt) => wt.id === entry.request.parentWorktreeId)
    const baseBranchLabel =
      entry.request.baseBranch ??
      (parent ? (resolveChildWorkspaceBaseBranch(parent).baseBranch ?? null) : null)

    const agentSet = new Set<TuiAgent>([entry.request.agent])
    for (const row of menu.state === 'settled' ? menu.rows : []) {
      if (agentMenuRowSupportsChat(row) && agentMenuRowReady(row)) {
        agentSet.add(row.agent)
      }
    }

    return {
      projectName: repo?.displayName || entry.request.repoId,
      repoIsGit,
      codeMode,
      availableModes,
      agent: entry.request.agent,
      availableAgents: [...agentSet],
      workspaces,
      targetWorktreeId: entry.targetWorktreeId ?? null,
      parentWorktreeId: entry.request.parentWorktreeId ?? null,
      baseBranchLabel
    }
  }, [activeWorktreeId, menu, entry, repos, worktreesByRepo])

  if (!model) {
    return null
  }

  return (
    <DraftAgentLaunchBarView
      {...model}
      onSelectMode={(mode) => updateDraftAgentSession(creationId, { codeMode: mode })}
      onSelectAgent={(agent) => updateDraftAgentSession(creationId, { agent })}
      onSelectTargetWorktree={(targetWorktreeId) =>
        updateDraftAgentSession(creationId, { targetWorktreeId })
      }
      onSelectParentWorktree={(parentWorktreeId) =>
        updateDraftAgentSession(creationId, { parentWorktreeId })
      }
      onOpenExistingImmediately={() => void launchInExistingWorkspaceFromDraft(creationId)}
      onOpenAdvanced={() => openAdvancedComposerFromDraft(creationId)}
    />
  )
}
