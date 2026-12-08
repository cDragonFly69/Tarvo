import { useCallback, useEffect, useState } from 'react'
import { AlertCircle, Download, Loader2 } from 'lucide-react'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useAppStore } from '@/store/index'
import { useTranslate } from '@/i18n/use-translate'
import { agentCliUpdateHostTarget } from '@/store/slices/runtime-host-updates/agent-cli-updates'
import { useAgentCliUpdateGroups } from '@/components/agent-cli-update/use-agent-cli-update-groups'
import { AgentCliUpdateCenterBody } from './AgentCliUpdateCenterBody'
import {
  agentCliUpdateBusy,
  agentCliUpdateStartable,
  runAgentCliUpdateRow,
  type AgentCliUpdateGroup
} from './AgentCliUpdateList'

const LOCAL_TARGET = { kind: 'local' } as const

// A CLI the user updated in a terminal clears once its host is asked again.
async function checkGroupsNow(
  groups: readonly AgentCliUpdateGroup[],
  force: boolean
): Promise<void> {
  const { checkAgentCliUpdatesOnOpen, forceCheckAgentCliUpdates } = useAppStore.getState()
  const runCheck = force ? forceCheckAgentCliUpdates : checkAgentCliUpdatesOnOpen
  if (groups.length === 0) {
    await runCheck(LOCAL_TARGET)
    return
  }
  await Promise.all(groups.map((group) => runCheck(agentCliUpdateHostTarget(group.hostKey))))
}

/** Always accessible in the status bar so the user can inspect installed CLIs and apply updates anytime. */
export function AgentCliUpdateStatusSegment(): React.JSX.Element {
  const t = useTranslate()
  const groups = useAgentCliUpdateGroups()
  const open = useAppStore((s) => s.agentCliUpdateCenterOpen)
  const setOpen = useAppStore((s) => s.setAgentCliUpdateCenterOpen)
  const updateStatus = useAppStore((s) => s.updateStatus)
  const localInstalled = useAppStore((s) => s.agentCliUpdates.get('')?.installed)
  const [checking, setChecking] = useState(false)
  const [lastCheckedAt, setLastCheckedAt] = useState<number | null>(null)
  const [appVersion, setAppVersion] = useState<string | null>(null)

  useEffect(() => {
    let active = true
    void window.api?.updater
      ?.getVersion?.()
      .then((version) => {
        if (active && typeof version === 'string' && version.trim()) {
          setAppVersion(version.trim())
        }
      })
      .catch(() => {})
    return () => {
      active = false
    }
  }, [])

  const handleCheckNow = useCallback(
    async (force: boolean) => {
      setChecking(true)
      const startedAt = Date.now()
      return (async () => {
        await checkGroupsNow(groups, force)
        if (force) {
          const remaining = 350 - (Date.now() - startedAt)
          if (remaining > 0) {
            await new Promise<void>((resolve) => window.setTimeout(resolve, remaining))
          }
        }
        setLastCheckedAt(Date.now())
      })().finally(() => {
        setChecking(false)
      })
    },
    [groups]
  )

  useEffect(() => {
    if (open) {
      void handleCheckNow(false)
    }
  }, [open, handleCheckNow])

  const rows = groups.flatMap((group) => group.rows)
  const busy = rows.some(agentCliUpdateBusy)
  const failed = rows.some((row) => row.run?.phase === 'failed')
  const segment = busy
    ? {
        icon: <Loader2 className="size-3.5 animate-spin text-muted-foreground" />,
        label: t('agentCliUpdate.statusUpdating', 'Updating CLIs'),
        tooltip: t('agentCliUpdate.statusUpdatingTooltip', 'Agent CLI updates are running')
      }
    : failed
      ? {
          icon: <AlertCircle className="size-3.5 text-destructive" />,
          label: t('agentCliUpdate.statusFailed', 'CLI update failed'),
          tooltip: t('agentCliUpdate.statusFailedTooltip', 'Open to see what went wrong')
        }
      : rows.length > 0
        ? {
            icon: <Download className="size-3.5 text-primary" />,
            label: String(rows.length),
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
          appVersion={appVersion}
          updateStatus={updateStatus}
          groups={groups}
          installed={localInstalled ?? []}
          checking={checking}
          lastCheckedAt={lastCheckedAt}
          onCheckNow={() => void handleCheckNow(true)}
          onUpdateRow={runAgentCliUpdateRow}
          onUpdateAll={() => rows.filter(agentCliUpdateStartable).forEach(runAgentCliUpdateRow)}
          onDownloadAppUpdate={() =>
            void window.api?.updater?.download?.({ installAfterDownload: true })
          }
          onInstallAppUpdate={() => void window.api?.updater?.quitAndInstall?.()}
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
