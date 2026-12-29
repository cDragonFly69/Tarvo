import { useState } from 'react'
import { AlertCircle, ArrowDown, ArrowDownToLine, Loader2 } from 'lucide-react'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { cn } from '@/lib/class-names'
import { useTranslate } from '@/i18n/use-translate'
import { UpdateCenterPanel } from '@/components/status-bar/updates/UpdateCenterPanel'
import { useAgentCliUpdateCenterState } from '@/components/status-bar/updates/use-agent-cli-update-center-state'
import { openStartupChangelogCard } from '@/components/maintenance/update-card/startup-changelog-store'
import { SidebarRestartConfirm } from './SidebarRestartConfirm'

function clampPercent(value: number | null | undefined): number | null {
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.max(0, Math.min(100, Math.round(value)))
    : null
}

/** One line above the account row, present only while an update needs attention. */
export function SidebarUpdateRow({
  appBundleUpdated = false
}: {
  appBundleUpdated?: boolean
}): React.JSX.Element | null {
  const t = useTranslate()
  const [open, setOpen] = useState(false)
  const state = useAgentCliUpdateCenterState(open)
  const { updateStatus } = state
  const appDownloading = updateStatus.state === 'downloading'
  const appInstalling = updateStatus.state === 'downloaded' && updateStatus.installing === true
  const appDownloaded = updateStatus.state === 'downloaded' && !appInstalling
  const needsRestart = state.restartRequiredAgents.length > 0 || appDownloaded || appBundleUpdated
  const downloading = appDownloading || appInstalling || state.cliBusy
  if (!(state.totalUpdateCount > 0 || state.busy || state.failed || needsRestart || downloading)) {
    return null
  }

  const cliPercent = state.rows
    .map((row) => (row.run?.phase === 'running' ? clampPercent(row.run.percent) : null))
    .find((value) => value !== null)
  const percent = appDownloading ? clampPercent(updateStatus.percent) : (cliPercent ?? null)
  const phase = downloading
    ? 'downloading'
    : needsRestart
      ? 'ready'
      : state.failed
        ? 'failed'
        : 'available'
  const label = {
    downloading: t('sidebar.update.downloadingShort', 'Updating'),
    ready: t('sidebar.update.restartPill', 'Restart to update'),
    failed: t('sidebar.update.failed', 'Update failed'),
    available: t('sidebar.update.available', 'Updates available')
  }[phase]
  const confirmsRestart =
    phase === 'ready' &&
    appBundleUpdated &&
    !appDownloaded &&
    state.restartRequiredAgents.length === 0

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          data-sidebar-update-icon=""
          data-update-state={phase}
          className={cn(
            'relative mb-1 flex h-7 w-full shrink-0 items-center gap-2 overflow-hidden rounded-md border border-worktree-sidebar-border bg-background px-2 text-xs font-medium text-worktree-sidebar-foreground transition-colors hover:bg-worktree-sidebar-accent data-[state=open]:bg-worktree-sidebar-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
            phase === 'failed' && 'text-destructive'
          )}
        >
          {phase === 'downloading' && percent !== null ? (
            <span
              aria-hidden
              data-sidebar-update-progress-fill=""
              className="pointer-events-none absolute inset-y-0 left-0 bg-worktree-sidebar-foreground/10 transition-[width] duration-300 ease-out"
              style={{ width: `${percent}%` }}
            />
          ) : null}
          <span aria-hidden className="relative grid size-3.5 shrink-0 place-items-center">
            {phase === 'ready' ? (
              <span className="size-1.5 rounded-full bg-status-success" />
            ) : phase === 'failed' ? (
              <AlertCircle className="size-3.5" />
            ) : phase === 'available' ? (
              <ArrowDownToLine className="size-3.5" />
            ) : percent !== null ? (
              <ArrowDown className="size-3.5" />
            ) : (
              <Loader2 className="size-3.5 animate-spin" />
            )}
          </span>
          <span className="relative min-w-0 flex-1 truncate text-left">{label}</span>
          {phase === 'downloading' && percent !== null ? (
            <span
              data-sidebar-update-percent=""
              className="relative shrink-0 tabular-nums text-muted-foreground"
            >
              {percent}%
            </span>
          ) : null}
        </button>
      </PopoverTrigger>
      {confirmsRestart ? (
        <PopoverContent
          side="top"
          align="start"
          sideOffset={6}
          collisionPadding={8}
          tone="menu"
          className="w-(--radix-popover-trigger-width)"
        >
          <SidebarRestartConfirm onClose={() => setOpen(false)} />
        </PopoverContent>
      ) : (
        <PopoverContent
          side="top"
          align="end"
          sideOffset={8}
          collisionPadding={8}
          role="region"
          aria-label={t('agentCliUpdate.centerTitle', '更新中心')}
          data-update-center-popover=""
          className="w-[360px] max-w-[calc(100vw-1rem)] overflow-hidden rounded-xl p-0 shadow-xl"
        >
          <UpdateCenterPanel
            state={state}
            onBeforeOpenSettings={() => setOpen(false)}
            onOpenChangelog={() => {
              setOpen(false)
              openStartupChangelogCard()
            }}
            onClose={() => setOpen(false)}
          />
        </PopoverContent>
      )}
    </Popover>
  )
}
