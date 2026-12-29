import { X } from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'
import { useAppStore } from '@/store/index'
import { AgentCliUpdateCenterBody } from './AgentCliUpdateCenterBody'
import type { useAgentCliUpdateCenterState } from './use-agent-cli-update-center-state'

/** Wires the shared update-center body state into the single settings navigation path. */
export function UpdateCenterPanel({
  state,
  onBeforeOpenSettings,
  onOpenChangelog,
  onClose
}: {
  state: ReturnType<typeof useAgentCliUpdateCenterState>
  onBeforeOpenSettings?: () => void
  onOpenChangelog?: () => void
  onClose?: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const body = (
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
  if (!onClose) {
    return body
  }
  return (
    <div className="relative">
      <button
        type="button"
        onClick={onClose}
        aria-label={t('common.close', 'Close')}
        title={t('common.close', 'Close')}
        data-update-center-close=""
        className="absolute top-2 right-2 z-10 grid size-6 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <X className="size-3.5" aria-hidden />
      </button>
      {body}
    </div>
  )
}
