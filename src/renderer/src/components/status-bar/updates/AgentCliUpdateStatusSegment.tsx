import { AlertCircle, Download, Loader2 } from 'lucide-react'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useAppStore } from '@/store/index'
import { useTranslate } from '@/i18n/use-translate'
import { AgentCliUpdateCenterBody } from './AgentCliUpdateCenterBody'
import { useAgentCliUpdateCenterState } from './use-agent-cli-update-center-state'

/** Always accessible in the status bar so the user can inspect installed CLIs and apply updates anytime. */
export function AgentCliUpdateStatusSegment(): React.JSX.Element {
  const t = useTranslate()
  const open = useAppStore((s) => s.agentCliUpdateCenterOpen)
  const setOpen = useAppStore((s) => s.setAgentCliUpdateCenterOpen)
  const state = useAgentCliUpdateCenterState(open)

  const segment = state.cliBusy
    ? {
        icon: <Loader2 className="size-3.5 animate-spin text-muted-foreground" />,
        label: t('agentCliUpdate.statusUpdating', 'Updating CLIs'),
        tooltip: t('agentCliUpdate.statusUpdatingTooltip', 'Agent CLI updates are running')
      }
    : state.cliFailed
      ? {
          icon: <AlertCircle className="size-3.5 text-destructive" />,
          label: t('agentCliUpdate.statusFailed', 'CLI update failed'),
          tooltip: t('agentCliUpdate.statusFailedTooltip', 'Open to see what went wrong')
        }
      : state.rows.length > 0
        ? {
            icon: <Download className="size-3.5 text-primary" />,
            label: String(state.rows.length),
            tooltip: t('agentCliUpdate.statusTooltip', 'Newer agent CLI versions are out')
          }
        : {
            icon: <Download className="size-3.5 text-muted-foreground" />,
            label: null,
            tooltip: t('agentCliUpdate.checkTooltip', 'Check Agent CLI updates (Claude / Codex)')
          }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <Tooltip>
        <TooltipTrigger asChild>
          <PopoverTrigger asChild>
            <button
              type="button"
              aria-label={segment.tooltip}
              className="relative inline-flex cursor-pointer items-center gap-1 rounded px-1 py-0.5 hover:bg-accent/70"
            >
              {segment.icon}
              {segment.label !== null ? (
                <span className="text-2xs font-medium tabular-nums text-foreground">
                  {segment.label}
                </span>
              ) : null}
            </button>
          </PopoverTrigger>
        </TooltipTrigger>
        <TooltipContent side="top" sideOffset={6}>
          {segment.tooltip}
        </TooltipContent>
      </Tooltip>
      <PopoverContent
        side="top"
        align="end"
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
