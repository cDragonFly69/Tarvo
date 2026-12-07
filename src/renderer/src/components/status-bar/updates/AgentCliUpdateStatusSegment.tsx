import { useCallback, useState } from 'react'
import { AlertCircle, CheckCircle2, Download, Loader2, RefreshCw } from 'lucide-react'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { Button } from '@/components/ui/button'
import { useAppStore } from '@/store/index'
import { useTranslate } from '@/i18n/use-translate'
import { agentCliUpdateHostTarget } from '@/store/slices/runtime-host-updates/agent-cli-updates'
import { useAgentCliUpdateGroups } from '@/components/agent-cli-update/use-agent-cli-update-groups'
import {
  AgentCliUpdateList,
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

function formatCheckTime(timestamp: number): string {
  const d = new Date(timestamp)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`
}

/** Always accessible in the status bar so the user can check and apply Claude / Codex CLI updates anytime. */
export function AgentCliUpdateStatusSegment(): React.JSX.Element {
  const t = useTranslate()
  const groups = useAgentCliUpdateGroups()
  const [checking, setChecking] = useState(false)
  const [lastCheckedAt, setLastCheckedAt] = useState<number | null>(null)

  const handleCheckNow = useCallback(
    async (force: boolean) => {
      setChecking(true)
      const startedAt = Date.now()
      try {
        await checkGroupsNow(groups, force)
        if (force) {
          const remaining = 400 - (Date.now() - startedAt)
          if (remaining > 0) {
            await new Promise<void>((resolve) => window.setTimeout(resolve, remaining))
          }
        }
        setLastCheckedAt(Date.now())
      } finally {
        setChecking(false)
      }
    },
    [groups]
  )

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
    <Popover
      onOpenChange={(open) => {
        if (open) {
          void handleCheckNow(false)
        }
      }}
    >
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
      <PopoverContent side="top" align="end" sideOffset={6} className="w-80">
        {rows.length > 0 ? (
          <div className="flex flex-col gap-2">
            <AgentCliUpdateList
              groups={groups}
              onUpdate={runAgentCliUpdateRow}
              onUpdateAll={() => rows.filter(agentCliUpdateStartable).forEach(runAgentCliUpdateRow)}
            />
            <div className="flex justify-end border-t border-border/60 pt-2">
              <Button
                type="button"
                variant="ghost"
                size="xs"
                disabled={checking}
                onClick={() => void handleCheckNow(true)}
              >
                <RefreshCw className={checking ? 'size-3 animate-spin' : 'size-3'} />
                {checking ? '检查中…' : '重新检查'}
              </Button>
            </div>
          </div>
        ) : (
          <div className="flex flex-col gap-2.5 py-0.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-foreground">Agent CLI 更新</span>
              <Button
                type="button"
                variant="outline"
                size="xs"
                disabled={checking}
                onClick={() => void handleCheckNow(true)}
              >
                <RefreshCw className={checking ? 'size-3 animate-spin' : 'size-3'} />
                {checking ? '检查中…' : '检查更新'}
              </Button>
            </div>
            <div className="flex items-center gap-2 rounded-md border border-border/70 bg-muted/35 px-2.5 py-2 text-2xs text-muted-foreground">
              {checking ? (
                <>
                  <Loader2 className="size-3.5 shrink-0 animate-spin" />
                  <span>正在检查 Claude Code、Codex、Antigravity 等 CLI 的最新版本…</span>
                </>
              ) : (
                <>
                  <CheckCircle2 className="size-3.5 shrink-0 text-emerald-500" />
                  <span>
                    当前已安装的 Claude / Codex / Antigravity 等 CLI 均为最新版本
                    {lastCheckedAt ? `（${formatCheckTime(lastCheckedAt)} 已检查）` : '。'}
                  </span>
                </>
              )}
            </div>
          </div>
        )}
      </PopoverContent>
    </Popover>
  )
}
