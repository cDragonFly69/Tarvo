import { useAppStore } from '@/store/index'
import { AgentCliUpdateCenterBody } from './AgentCliUpdateCenterBody'
import type { useAgentCliUpdateCenterState } from './use-agent-cli-update-center-state'

/** Wires the shared update-center body state into the single settings navigation path. */
export function UpdateCenterPanel({
  state,
  onBeforeOpenSettings,
  onOpenChangelog
}: {
  state: ReturnType<typeof useAgentCliUpdateCenterState>
  onBeforeOpenSettings?: () => void
  onOpenChangelog?: () => void
}): React.JSX.Element {
  return (
    <AgentCliUpdateCenterBody
      appVersion={state.appVersion}
      updateStatus={state.updateStatus}
      groups={state.groups}
      installed={state.installed}
      restartRequiredAgents={state.restartRequiredAgents}
      checking={state.checking}
      checkError={state.checkError}
      lastCheckedAt={state.lastCheckedAt}
      onCheckNow={() => void state.handleCheckNow(true)}
      onUpdateRow={state.handleUpdateRow}
      onUpdateAll={state.handleUpdateAll}
      onDownloadAppUpdate={state.handleDownloadAppUpdate}
      onInstallAppUpdate={state.handleInstallAppUpdate}
      onRestartApp={state.handleRestartApp}
      onOpenSettings={() => {
        onBeforeOpenSettings?.()
        const store = useAppStore.getState()
        store.openSettingsTarget({ pane: 'agents', repoId: null })
        store.openSettingsPage()
      }}
      onOpenChangelog={onOpenChangelog}
    />
  )
}
