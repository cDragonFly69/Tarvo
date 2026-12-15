import { useState } from 'react'
import { AlertCircle, ArrowDownToLine, CircleArrowUp, Loader2, RotateCw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { cn } from '@/lib/class-names'
import { useAppStore } from '@/store/index'
import { useTranslate } from '@/i18n/use-translate'
import { AgentCliUpdateCenterBody } from '@/components/status-bar/updates/AgentCliUpdateCenterBody'
import { useAgentCliUpdateCenterState } from '@/components/status-bar/updates/use-agent-cli-update-center-state'

/** Update Center trigger: pinned to the right of the sidebar footer, or hidden on the rail until an update is active. */
export function AppRailUpdateCenterButton({
  placement = 'rail'
}: {
  placement?: 'rail' | 'toolbar'
} = {}): React.JSX.Element | null {
  const isToolbar = placement === 'toolbar'
  const t = useTranslate()
  const [open, setOpen] = useState(false)
  const state = useAgentCliUpdateCenterState(open)
  const { updateStatus } = state
  const appDownloading = updateStatus.state === 'downloading'
  const appInstalling = updateStatus.state === 'downloaded' && updateStatus.installing === true
  const appDownloaded = updateStatus.state === 'downloaded' && !appInstalling
  const appAvailable = updateStatus.state === 'available' && !updateStatus.externallyManaged
  const needsRestart = state.restartRequiredAgents.length > 0 || appDownloaded
  const hasActiveState = state.totalUpdateCount > 0 || state.busy || state.failed || needsRestart

  if (!isToolbar && !open && !hasActiveState) {
    return null
  }

  const downloadPercent =
    updateStatus.state === 'downloading' && Number.isFinite(updateStatus.percent)
      ? Math.max(0, Math.min(100, Math.round(updateStatus.percent)))
      : 0

  const visualState = appInstalling
    ? 'installing'
    : appDownloading
      ? 'downloading'
      : state.busy
        ? 'updating'
        : state.failed
          ? 'failed'
          : needsRestart
            ? 'ready'
            : state.totalUpdateCount > 0
              ? 'available'
              : 'idle'

  const tooltip = appInstalling
    ? t('appRail.updates.installingTitle', '正在安装更新并重启…')
    : updateStatus.state === 'downloading'
      ? t('appRail.updates.downloadingTitle', '正在下载 v{{version}} ({{percent}}%)', {
          version: updateStatus.version,
          percent: downloadPercent
        })
      : state.busy
        ? t('agentCliUpdate.statusUpdatingTooltip', 'Agent CLI updates are running')
        : state.failed
          ? t('agentCliUpdate.statusFailedTooltip', 'Open to see what went wrong')
          : appDownloaded
            ? t('appRail.updates.readyHint', '点击立即安装并重启 Tavro')
            : needsRestart
              ? t('agentCliUpdate.restartRequiredTitle', '需要重启以应用 CLI 更新')
              : appAvailable
                ? t('appRail.updates.availableHint', '点击下载并自动安装重启')
                : state.totalUpdateCount > 0
                  ? t('agentCliUpdate.statusTooltip', 'Newer agent CLI versions are out')
                  : t('agentCliUpdate.centerTitle', '更新中心')

  const showDownloadPill = isToolbar && appDownloading
  const icon =
    appInstalling || appDownloading ? (
      <Loader2 className="size-3.5 shrink-0 animate-spin text-primary" aria-hidden />
    ) : state.busy ? (
      <Loader2 className="size-3.5 shrink-0 animate-spin text-muted-foreground" aria-hidden />
    ) : state.failed ? (
      <AlertCircle className="size-4 shrink-0 text-destructive" aria-hidden />
    ) : needsRestart ? (
      <RotateCw className="size-4 shrink-0 text-primary" aria-hidden />
    ) : state.totalUpdateCount > 0 ? (
      isToolbar ? (
        <ArrowDownToLine className="size-4 shrink-0 text-primary" aria-hidden />
      ) : (
        <CircleArrowUp className="size-4 shrink-0 text-primary" aria-hidden />
      )
    ) : (
      <ArrowDownToLine className="size-4 shrink-0 text-muted-foreground" aria-hidden />
    )

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <Tooltip>
        <TooltipTrigger asChild>
          <PopoverTrigger asChild>
            <Button
              type="button"
              variant={isToolbar ? 'ghost' : 'app-rail'}
              size={showDownloadPill ? 'xs' : isToolbar ? 'icon-sm' : 'icon-xs'}
              aria-label={tooltip}
              data-app-rail-update-center=""
              data-update-count={state.totalUpdateCount}
              data-update-state={visualState}
              className={cn(
                'relative shrink-0 rounded-lg',
                showDownloadPill && 'h-7 gap-1 px-1.5 text-[11px] font-medium text-primary'
              )}
            >
              {icon}
              {showDownloadPill ? <span className="tabular-nums">{downloadPercent}%</span> : null}
              {!state.busy && !state.failed && state.totalUpdateCount > 0 ? (
                <span
                  aria-hidden
                  className="pointer-events-none absolute -top-0.5 -right-0.5 flex h-3 min-w-3 items-center justify-center rounded-full bg-primary px-0.5 text-[9px] leading-none font-semibold text-primary-foreground tabular-nums"
                >
                  {state.totalUpdateCount}
                </span>
              ) : null}
            </Button>
          </PopoverTrigger>
        </TooltipTrigger>
        <TooltipContent side={isToolbar ? 'top' : 'right'} sideOffset={isToolbar ? 4 : 6}>
          {tooltip}
        </TooltipContent>
      </Tooltip>
      <PopoverContent
        side={isToolbar ? 'top' : 'right'}
        align={isToolbar ? 'start' : 'end'}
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
