import type React from 'react'
import { Folder, GitBranchPlus, GitFork, MessageSquarePlus, Users } from 'lucide-react'
import type { AgentLaunchCodeMode } from '../../../../shared/workspace/creation/agent-launch-code-mode'
import type { Translate } from '@/i18n/use-translate'

export type DraftAgentModeMeta = {
  id: AgentLaunchCodeMode
  title: string
  summary: string
  icon: React.ComponentType<{ className?: string }>
}

export function getDraftAgentModeMeta(
  mode: AgentLaunchCodeMode,
  repoIsGit: boolean,
  t: Translate
): DraftAgentModeMeta {
  switch (mode) {
    case 'current-workspace':
      return {
        id: mode,
        title: t(
          'auto.components.worktree.creation.draft.agent.mode.meta.d8dd0baf93',
          'Continue current task'
        ),
        summary: repoIsGit
          ? t(
              'auto.components.worktree.creation.draft.agent.mode.meta.cb91c57e43',
              'Open a chat in the current workspace, sharing its code and branch'
            )
          : t(
              'auto.components.worktree.creation.draft.agent.mode.meta.e0311dc3b4',
              'Open a chat in the current workspace, sharing its folder'
            ),
        icon: MessageSquarePlus
      }
    case 'new-independent-task':
      return {
        id: mode,
        title: t(
          'auto.components.worktree.creation.draft.agent.mode.meta.f5622d17b9',
          'Start independent task'
        ),
        summary: repoIsGit
          ? t(
              'auto.components.worktree.creation.draft.agent.mode.meta.7661dd6823',
              'Draft the task first; create a branch and worktree on the first send'
            )
          : t(
              'auto.components.worktree.creation.draft.agent.mode.meta.d552058cf1',
              'Draft the task first; create a folder workspace on the first send'
            ),
        icon: repoIsGit ? GitBranchPlus : Folder
      }
    case 'join-workspace':
      return {
        id: mode,
        title: t(
          'auto.components.worktree.creation.draft.agent.mode.meta.ecacbe00d8',
          'Join task collaboration'
        ),
        summary: t(
          'auto.components.worktree.creation.draft.agent.mode.meta.a47a561ebb',
          'Add an agent to the selected workspace'
        ),
        icon: Users
      }
    case 'new-child-workspace':
      return {
        id: mode,
        title: t(
          'auto.components.worktree.creation.draft.agent.mode.meta.882ca8456d',
          'Independent child workspace'
        ),
        summary: t(
          'auto.components.worktree.creation.draft.agent.mode.meta.39c155af74',
          'Develop independently from the parent workspace, then review and merge'
        ),
        icon: GitFork
      }
  }
}
