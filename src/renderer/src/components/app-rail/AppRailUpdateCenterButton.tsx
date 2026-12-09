import { useState } from 'react'
import { AlertCircle, Download, Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useAppStore } from '@/store/index'
import { useTranslate } from '@/i18n/use-translate'
import { AgentCliUpdateCenterBody } from '@/components/status-bar/updates/AgentCliUpdateCenterBody'
import { useAgentCliUpdateCenterState } from '@/components/status-bar/updates/use-agent-cli-update-center-state'

/** Left-rail mirror of the Update Center trigger; hidden until an app or CLI update is available or active. */
export function AppRailUpdateCenterButton(): React.JSX.Element | null {
  const t = useTranslate()
  const [open, setOpen] = useState(false)
  const state = useAgentCliUpdateCenterState(open)

  if (!open && state.totalUpdateCount === 0 && !state.busy && !state.failed) {
    return null
  }

  const tooltip = state.busy
    ? t('agentCliUpdate.statusUpdatingTooltip', 'Agent CLI updates are running')
    : state.failed
      ? t('agentCliUpdate.statusFailedTooltip', 'Open to see what went wrong')
      : t('agentCliUpdate.statusTooltip', 'Newer agent CLI versions are out')

  const icon = state.busy ? (
    <Loader2 className="size-5 animate-spin text-muted-foreground" aria-hidden />
  ) : state.failed ? (
    <AlertCircle className="size-5 text-destructive" aria-hidden />
  ) : (
    <Download className="size-5 text-primary" aria-hidden />
  )

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <Tooltip>
        <TooltipTrigger asChild>
          <PopoverTrigger asChild>
            <Button
              type="button"
              variant="app-rail"
              size="icon-navigation"
              aria-label={tooltip}
              data-app-rail-update-center=""
              data-update-count={state.totalUpdateCount}
              className="relative"
            >
              {icon}
              {!state.busy && !state.failed && state.totalUpdateCount > 0 ? (
                <span
                  aria-hidden
                  className="pointer-events-none absolute top-0.5 right-0.5 flex h-3.5 min-w-3.5 items-center justify-center rounded-full bg-primary px-1 text-3xs leading-none font-semibold text-primary-foreground tabular-nums"
                >
                  {state.totalUpdateCount}
                </span>
              ) : null}
            </Button>
          </PopoverTrigger>
        </TooltipTrigger>
        <TooltipContent side="right" sideOffset={6}>
          {tooltip}
        </TooltipContent>
      </Tooltip>
      <PopoverContent
        side="right"
        align="end"
        sideOffset={8}
        className="w-[360px] overflow-hidden rounded-xl p-0 shadow-xl"
      >
        <AgentCliUpdateCenterBody
          appVersion={state.appVersion}
          updateStatus={state.updateStatus}
          groups={state.groups}
          installed={state.installed}
          checking={state.checking}
          lastCheckedAt={state.lastCheckedAt}
          onCheckNow={() => void state.handleCheckNow(true)}
          onUpdateRow={state.handleUpdateRow}
          onUpdateAll={state.handleUpdateAll}
          onDownloadAppUpdate={state.handleDownloadAppUpdate}
          onInstallAppUpdate={state.handleInstallAppUpdate}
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
