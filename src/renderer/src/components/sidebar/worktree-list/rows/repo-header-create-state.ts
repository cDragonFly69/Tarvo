import type { SshConnectionStatus } from '../../../../../../shared/remote-runtime/ssh/ssh-types'
import type { Repo } from '../../../../../../shared/repository/repo-types'
import { isGitRepoKind } from '../../../../../../shared/repository/repo-kind'
import { getSelectedRepoSshGate } from '../../../../lib/workspace/creation/new-workspace-ssh-gate'
import { translate } from '@/i18n/i18n'
import type { Translate } from '@/i18n/use-translate'

export type RepoHeaderCreateState = {
  disabled: boolean
  tooltip: string
  ariaLabel: string
  requiresSshReconnect: boolean
}

export function getRepoHeaderCreateState(
  input: {
    repo: Repo
    label: string
    /** From selectRepoSshGateInput, so a paired server's own target reads that server's state. */
    sshGate: { connectionId: string | null; status: SshConnectionStatus | null }
  },
  t: Translate = translate
): RepoHeaderCreateState {
  const sshGate = getSelectedRepoSshGate(input.sshGate)
  if (isGitRepoKind(input.repo) && sshGate.selectedRepoRequiresConnection) {
    return {
      disabled: true,
      tooltip: t(
        'auto.components.sidebar.repo.header.create.state.6d022563a8',
        'Reconnect SSH target before creating workspaces'
      ),
      ariaLabel: t(
        'auto.components.sidebar.repo.header.create.state.3a70acd808',
        'Reconnect SSH target before creating workspaces for {{value0}}',
        { value0: input.label }
      ),
      requiresSshReconnect: true
    }
  }

  return {
    disabled: false,
    tooltip: isGitRepoKind(input.repo)
      ? t(
          'sidebar.quickActions.newSessionHint',
          'New chat (right-click to choose a tool or create an isolated worktree)'
        )
      : t('sidebar.quickActions.folderSessionHint', 'New chat (right-click to choose a tool)'),
    ariaLabel: t('sidebar.quickActions.newProjectChat', 'New chat in {{project}}', {
      project: input.label
    }),
    requiresSshReconnect: false
  }
}
