import { useState } from 'react'
import { AlertCircle, CircleArrowUp, Loader2, RotateCw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useAppStore } from '@/store/index'
import { useTranslate } from '@/i18n/use-translate'
import { AgentCliUpdateCenterBody } from '@/components/status-bar/updates/AgentCliUpdateCenterBody'
import { useAgentCliUpdateCenterState } from '@/components/status-bar/updates/use-agent-cli-update-center-state'

/** Left-side Update Center trigger (rail or sidebar toolbar); hidden until an app or CLI update is available or active. */
export function AppRailUpdateCenterButton({
  placement = 'rail'
}: {
  placement?: 'rail' | 'toolbar'
} = {}): React.JSX.Element | null {
  const isToolbar = placement === 'toolbar'
  const t = useTranslate()
  const [open, setOpen] = useState(false)
  const state = useAgentCliUpdateCenterState(open)
  const needsRestart =
    state.restartRequiredAgents.length > 0 || state.updateStatus.state === 'downloaded'

  if (!open && state.totalUpdateCount === 0 && !state.busy && !state.failed && !needsRestart) {
    return null
  }

  const tooltip = state.busy
    ? t('agentCliUpdate.statusUpdatingTooltip', 'Agent CLI updates are running')
    : state.failed
      ? t('agentCliUpdate.statusFailedTooltip', 'Open to see what went wrong')
      : needsRestart
        ? t('agentCliUpdate.restartRequiredTitle', '需要重启以应用 CLI 更新')
        : t('agentCliUpdate.statusTooltip', 'Newer agent CLI versions are out')

  const icon = state.busy ? (
    <Loader2 className="size-3.5 animate-spin text-muted-foreground" aria-hidden />
  ) : state.failed ? (
    <AlertCircle className="size-4 text-destructive" aria-hidden />
  ) : needsRestart ? (
    <RotateCw className="size-4 text-primary" aria-hidden />
  ) : (
    <CircleArrowUp className="size-4 text-primary" aria-hidden />
  )

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <Tooltip>
        <TooltipTrigger asChild>
          <PopoverTrigger asChild>
            <Button
              type="button"
              variant={isToolbar ? 'ghost' : 'app-rail'}
              size={isToolbar ? 'icon-sm' : 'icon-xs'}
              aria-label={tooltip}
              data-app-rail-update-center=""
              data-update-count={state.totalUpdateCount}
              className="relative rounded-lg"
            >
              {icon}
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
        className="w-[360px] overflow-hidden rounded-xl p-0 shadow-xl"
      >
        <AgentCliUpdateCenterBody
          appVersion={state.appVersion}
          updateStatus={state.updateStatus}
          groups={state.groups}
          installed={state.installed}
          restartRequiredAgents={state.restartRequiredAgents}
          checking={state.checking}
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
