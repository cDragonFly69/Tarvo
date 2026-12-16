import { useState } from 'react'
import { AlertCircle, ArrowDownToLine, ChevronDown, Loader2, RotateCw } from 'lucide-react'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { cn } from '@/lib/class-names'
import { useAppStore } from '@/store/index'
import { useTranslate } from '@/i18n/use-translate'
import { AgentCliUpdateCenterBody } from '@/components/status-bar/updates/AgentCliUpdateCenterBody'
import { useAgentCliUpdateCenterState } from '@/components/status-bar/updates/use-agent-cli-update-center-state'

function runningCliPercent(
  rows: ReturnType<typeof useAgentCliUpdateCenterState>['rows']
): number | null {
  for (const row of rows) {
    if (row.run?.phase === 'running' && typeof row.run.percent === 'number') {
      return Math.max(0, Math.min(100, Math.round(row.run.percent)))
    }
  }
  return null
}

/** Fine on-demand update icon: hidden with no update; shows progress/restart when the card is closed. */
export function SidebarUpdateIconButton(): React.JSX.Element | null {
  const t = useTranslate()
  const [open, setOpen] = useState(false)
  const state = useAgentCliUpdateCenterState(open)
  const { updateStatus } = state
  const appDownloading = updateStatus.state === 'downloading'
  const appInstalling = updateStatus.state === 'downloaded' && updateStatus.installing === true
  const appDownloaded = updateStatus.state === 'downloaded' && !appInstalling
  const needsRestart = state.restartRequiredAgents.length > 0 || appDownloaded
  const visible =
    state.totalUpdateCount > 0 || state.busy || state.failed || needsRestart || appDownloading
  if (!visible) {
    return null
  }

  const appPercent =
    appDownloading && Number.isFinite(updateStatus.percent)
      ? Math.max(0, Math.min(100, Math.round(updateStatus.percent)))
      : null
  const percent = appPercent ?? runningCliPercent(state.rows)
  const downloading = appDownloading || appInstalling || state.cliBusy
  const appVersion =
    appDownloading && 'version' in updateStatus && typeof updateStatus.version === 'string'
      ? updateStatus.version.trim()
      : ''
  const tooltip = open
    ? t('sidebar.update.collapse', '收起更新详情')
    : downloading
      ? percent !== null
        ? appDownloading && appPercent !== null && appVersion
          ? t('appRail.updates.downloadingTitle', '正在下载 v{{version}} ({{percent}}%)', {
              version: appVersion,
              percent
            })
          : t('sidebar.update.downloadingPercent', '正在下载更新 ({{percent}}%)', { percent })
        : t('agentCliUpdate.statusUpdatingTooltip', 'Agent CLI updates are running')
      : needsRestart
        ? t('appRail.updates.restartNow', '重启安装')
        : state.failed
          ? t('agentCliUpdate.statusFailedTooltip', 'Open to see what went wrong')
          : t('appRail.updates.availableHint', '查看更新详情')
  const visualState = open
    ? 'quiet'
    : downloading
      ? 'downloading'
      : needsRestart
        ? 'ready'
        : state.failed
          ? 'failed'
          : 'available'

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <Tooltip>
        <TooltipTrigger asChild>
          <PopoverTrigger asChild>
            <button
              type="button"
              data-sidebar-update-icon=""
              onClick={(event) => event.stopPropagation()}
              data-update-state={visualState}
              data-update-quiet={open ? 'true' : undefined}
              aria-label={tooltip}
              className={cn(
                'inline-flex h-6 min-w-6 shrink-0 items-center justify-center gap-1 rounded-md px-1 text-[10px] font-medium tabular-nums text-muted-foreground transition-colors hover:bg-worktree-sidebar-foreground/10 hover:text-worktree-sidebar-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                !open && !downloading && !needsRestart && state.failed && 'text-destructive'
              )}
            >
              {open ? (
                <ChevronDown className="size-3.5 shrink-0" aria-hidden />
              ) : downloading ? (
                <>
                  <Loader2 className="size-3.5 shrink-0 animate-spin text-primary" aria-hidden />
                  {percent !== null ? (
                    <span data-sidebar-update-percent="" className="leading-none">
                      {percent}%
                    </span>
                  ) : null}
                </>
              ) : needsRestart ? (
                <RotateCw className="size-3.5 shrink-0 text-primary" aria-hidden />
              ) : state.failed ? (
                <AlertCircle className="size-3.5 shrink-0 text-destructive" aria-hidden />
              ) : (
                <span className="relative inline-flex shrink-0 items-center justify-center">
                  <ArrowDownToLine className="size-3.5" aria-hidden />
                  <span
                    aria-hidden
                    data-sidebar-update-dot=""
                    className="pointer-events-none absolute -top-0.5 -right-0.5 size-1 rounded-full bg-primary"
                  />
                </span>
              )}
            </button>
          </PopoverTrigger>
        </TooltipTrigger>
        <TooltipContent side="top" sideOffset={4}>
          {tooltip}
        </TooltipContent>
      </Tooltip>
      <PopoverContent
        side="top"
        align="end"
        sideOffset={8}
        collisionPadding={8}
        className="w-[360px] overflow-hidden rounded-xl p-0 shadow-xl"
      >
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
            setOpen(false)
            const store = useAppStore.getState()
            store.openSettingsTarget({ pane: 'agents', repoId: null })
            store.openSettingsPage()
          }}
        />
      </PopoverContent>
    </Popover>
  )
}
