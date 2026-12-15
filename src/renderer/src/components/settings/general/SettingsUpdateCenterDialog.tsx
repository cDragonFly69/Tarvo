import { useAppStore } from '@/store/index'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { useTranslate } from '@/i18n/use-translate'
import { AgentCliUpdateCenterBody } from '@/components/status-bar/updates/AgentCliUpdateCenterBody'
import { useAgentCliUpdateCenterState } from '@/components/status-bar/updates/use-agent-cli-update-center-state'

/** Full update center (desktop app + agent CLIs) available from Settings quick entries. */
export function SettingsUpdateCenterDialog({
  open,
  onOpenChange,
  forceCheckOnOpen = false
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  forceCheckOnOpen?: boolean
}): React.JSX.Element {
  const t = useTranslate()
  const state = useAgentCliUpdateCenterState(open, { forceCheckOnOpen })
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[420px]">
        <DialogHeader>
          <DialogTitle>{t('agentCliUpdate.centerTitle', '更新中心')}</DialogTitle>
          <DialogDescription>
            {t(
              'settings.quickEntries.updateCenterDescription',
              '检查并安装 Tavro 桌面应用与智能体 CLI 更新。'
            )}
          </DialogDescription>
        </DialogHeader>
        <div className="overflow-hidden rounded-xl border border-border/70">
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
              onOpenChange(false)
              const store = useAppStore.getState()
              store.openSettingsTarget({ pane: 'agents', repoId: null })
              store.openSettingsPage()
            }}
          />
        </div>
      </DialogContent>
    </Dialog>
  )
}
