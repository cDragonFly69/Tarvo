import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import { useAppStore } from '@/store/index'
import { isAgentStatusFresh } from '../../../../../shared/agent-status/contracts/agent-status-freshness'
import type { AgentStatusEntry } from '../../../../../shared/agent-status/contracts/agent-status-types'

/** Counts every host's rows: dashboard totals skip chats outside the listed workspaces. */
export function countRunningAgents(
  statuses: ReadonlyMap<string, AgentStatusEntry>,
  now = Date.now()
): number {
  let running = 0
  for (const entry of statuses.values()) {
    if (entry.state === 'working' && isAgentStatusFresh(entry, now)) {
      running += 1
    }
  }
  return running
}

/** Restarting ends every running chat, so say how many before doing it. */
export function SidebarRestartConfirm({ onClose }: { onClose: () => void }): React.JSX.Element {
  const t = useTranslate()
  const running = useAppStore((state) => countRunningAgents(state.agentStatusByPaneKey))
  return (
    <div data-sidebar-restart-confirm="" className="flex flex-col gap-1 p-2">
      <p className="text-sm font-medium">
        {t('sidebar.update.restartTitle', 'Restart to use the new version?')}
      </p>
      {running > 0 ? (
        <p className="text-xs text-status-warning-text">
          {t(
            'sidebar.update.restartInterrupts',
            'Chats still running: {{running}}. Restarting interrupts them.',
            { running }
          )}
        </p>
      ) : (
        <p className="text-xs text-muted-foreground">
          {t('sidebar.update.restartSafe', 'No running chats detected.')}
        </p>
      )}
      <div className="mt-2 flex items-center gap-1.5">
        <Button
          type="button"
          size="sm"
          className="flex-1"
          onClick={() => void window.api?.app?.relaunchForUpdatedBundle?.()}
        >
          {running > 0
            ? t('sidebar.update.restartAnyway', 'Restart anyway')
            : t('sidebar.update.restartNow', 'Restart')}
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={onClose}>
          {t('sidebar.update.later', 'Later')}
        </Button>
      </div>
    </div>
  )
}
