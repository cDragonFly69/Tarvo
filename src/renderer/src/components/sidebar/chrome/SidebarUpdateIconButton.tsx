import { useState } from 'react'
import {
  AlertCircle,
  ArrowDown,
  ArrowDownToLine,
  ChevronDown,
  Loader2,
  RotateCw,
  X
} from 'lucide-react'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { cn } from '@/lib/class-names'
import { useTranslate } from '@/i18n/use-translate'
import { UpdateCenterPanel } from '@/components/status-bar/updates/UpdateCenterPanel'
import { useAgentCliUpdateCenterState } from '@/components/status-bar/updates/use-agent-cli-update-center-state'
import { openStartupChangelogCard } from '@/components/maintenance/update-card/startup-changelog-store'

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

/** Three-state footer update control: hidden when idle, translucent progress pill while downloading, tactile restart pill when ready. */
export function SidebarUpdateIconButton({
  appBundleUpdated = false
}: {
  appBundleUpdated?: boolean
} = {}): React.JSX.Element | null {
  const t = useTranslate()
  const [open, setOpen] = useState(false)
  const state = useAgentCliUpdateCenterState(open)
  const { updateStatus } = state
  const appDownloading = updateStatus.state === 'downloading'
  const appInstalling = updateStatus.state === 'downloaded' && updateStatus.installing === true
  const appDownloaded = updateStatus.state === 'downloaded' && !appInstalling
  const needsRestart = state.restartRequiredAgents.length > 0 || appDownloaded || appBundleUpdated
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
    ? t('sidebar.update.collapse', 'Hide update details')
    : downloading
      ? percent !== null
        ? appDownloading && appPercent !== null && appVersion
          ? t('appRail.updates.downloadingTitle', '正在下载 v{{version}} ({{percent}}%)', {
              version: appVersion,
              percent
            })
          : t('sidebar.update.downloadingPercent', 'Downloading update ({{percent}}%)', { percent })
        : t('agentCliUpdate.statusUpdatingTooltip', 'Agent CLI updates are running')
      : needsRestart
        ? t('appRail.updates.restartNow', 'Restart to install')
        : state.failed
          ? t('agentCliUpdate.statusFailedTooltip', 'Open to see what went wrong')
          : t('sidebar.update.details', 'View update details')
  const visualState = open
    ? 'quiet'
    : downloading
      ? 'downloading'
      : needsRestart
        ? 'ready'
        : state.failed
          ? 'failed'
          : 'available'

  const directBundleRestart =
    appBundleUpdated && !appDownloaded && state.restartRequiredAgents.length === 0 && !downloading

  const triggerButton = (
    <button
      type="button"
      data-sidebar-update-icon=""
      data-sidebar-update-pill={
        visualState === 'downloading' || visualState === 'ready' ? visualState : undefined
      }
      onClick={(event) => {
        event.stopPropagation()
        if (directBundleRestart) {
          void window.api?.app?.relaunchForUpdatedBundle?.()
        }
      }}
      data-update-state={visualState}
      data-update-quiet={open ? 'true' : undefined}
      aria-label={tooltip}
      className={cn(
        'ml-auto inline-flex shrink-0 items-center justify-center whitespace-nowrap text-[11px] font-medium tabular-nums transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
        visualState === 'downloading'
          ? 'relative h-6 min-w-[62px] max-w-[112px] gap-1 overflow-hidden rounded-full bg-sky-500/[0.11] px-2.5 text-sky-700 ring-1 ring-inset ring-sky-500/20 hover:bg-sky-500/[0.16] dark:bg-sky-400/[0.14] dark:text-sky-300 dark:ring-sky-400/25 dark:hover:bg-sky-400/[0.20]'
          : visualState === 'ready'
            ? 'h-6 gap-1 rounded-full bg-gradient-to-b from-blue-500 to-blue-600 px-2.5 text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.24),0_1px_3px_rgba(37,99,235,0.28)] hover:from-blue-500/95 hover:to-blue-600/95 hover:shadow-[inset_0_1px_0_rgba(255,255,255,0.3),0_2px_6px_rgba(37,99,235,0.34)] active:scale-[0.97] dark:from-sky-500 dark:to-blue-600 dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.22),0_1px_4px_rgba(0,0,0,0.42)]'
            : 'h-7 min-w-7 gap-1 rounded-lg px-1.5 text-muted-foreground hover:bg-worktree-sidebar-foreground/10 hover:text-worktree-sidebar-foreground',
        !open && !downloading && !needsRestart && state.failed && 'text-destructive'
      )}
    >
      {open ? (
        <ChevronDown className="size-4 shrink-0" aria-hidden />
      ) : downloading ? (
        <>
          {percent !== null ? (
            <>
              <span
                aria-hidden
                data-sidebar-update-progress-fill=""
                className="pointer-events-none absolute inset-y-0 left-0 bg-sky-500/[0.16] transition-[width] duration-300 ease-out dark:bg-sky-400/[0.22]"
                style={{ width: `${percent}%` }}
              />
              <span
                aria-hidden
                className="pointer-events-none absolute bottom-0 left-0 h-[2px] bg-sky-500/80 transition-[width] duration-300 ease-out dark:bg-sky-400/90"
                style={{ width: `${percent}%` }}
              />
            </>
          ) : null}
          <span className="relative z-10 inline-flex items-center gap-1 leading-none">
            {percent !== null ? (
              <ArrowDown className="size-3 shrink-0" aria-hidden />
            ) : (
              <Loader2 className="size-3 shrink-0 animate-spin" aria-hidden />
            )}
            {percent !== null ? (
              <span data-sidebar-update-percent="" className="leading-none">
                {percent}%
              </span>
            ) : (
              <span className="leading-none">
                {t('sidebar.update.downloadingShort', 'Updating')}
              </span>
            )}
          </span>
        </>
      ) : needsRestart ? (
        <>
          <RotateCw className="size-3 shrink-0" aria-hidden />
          <span data-sidebar-update-restart-label="" className="leading-none">
            {t('sidebar.update.restartPill', 'Restart to update')}
          </span>
        </>
      ) : state.failed ? (
        <AlertCircle className="size-4 shrink-0 text-destructive" aria-hidden />
      ) : (
        <span className="relative inline-flex shrink-0 items-center justify-center">
          <ArrowDownToLine className="size-4" aria-hidden />
          <span
            aria-hidden
            data-sidebar-update-dot=""
            className="pointer-events-none absolute -top-0.5 -right-0.5 size-1 rounded-full bg-primary"
          />
        </span>
      )}
    </button>
  )

  if (directBundleRestart) {
    return (
      <Tooltip>
        <TooltipTrigger asChild>{triggerButton}</TooltipTrigger>
        <TooltipContent side="top" sideOffset={4}>
          {tooltip}
        </TooltipContent>
      </Tooltip>
    )
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <Tooltip>
        <TooltipTrigger asChild>
          <PopoverTrigger asChild>{triggerButton}</PopoverTrigger>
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
        role="region"
        aria-label={t('agentCliUpdate.centerTitle', '更新中心')}
        data-update-center-popover=""
        className="relative w-[360px] max-w-[calc(100vw-1rem)] overflow-hidden rounded-xl p-0 shadow-xl"
      >
        <button
          type="button"
          onClick={() => setOpen(false)}
          aria-label={t('common.close', 'Close')}
          title={t('common.close', 'Close')}
          data-update-center-close=""
          className="absolute top-2 right-2 z-10 grid size-6 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <X className="size-3.5" aria-hidden />
        </button>
        <UpdateCenterPanel
          state={state}
          onBeforeOpenSettings={() => setOpen(false)}
          onOpenChangelog={() => {
            setOpen(false)
            openStartupChangelogCard()
          }}
        />
      </PopoverContent>
    </Popover>
  )
}
