import { useTranslate } from '@/i18n/use-translate'
import { RefreshCw } from 'lucide-react'
import type { ClaudeLeakHealthReport } from '../../../../../../shared/network/managed-network'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/class-names'

export function ManagedClaudeLeakHealthCard({
  health,
  checking,
  onRecheck
}: {
  health: ClaudeLeakHealthReport | null
  checking: boolean
  onRecheck: () => void
}): React.JSX.Element {
  const t = useTranslate()
  return (
    <div
      data-testid="managed-claude-leak-health-panel"
      className="space-y-2 rounded-lg border border-border/70 bg-muted/20 p-3"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="space-y-0.5">
          <p className="text-xs font-medium text-foreground">
            {t('settings.managedNetwork.healthTitle', 'Claude connection check')}
          </p>
          <p className="text-settings-detail text-muted-foreground">
            {t(
              'settings.managedNetwork.healthHelp',
              'Check the virtual network adapter, DNS, IPv6, Claude desktop app, shell proxy settings, system clock and automatic proxy switching.'
            )}
          </p>
        </div>
        <Button type="button" size="xs" variant="outline" disabled={checking} onClick={onRecheck}>
          <RefreshCw className={cn('size-3', checking && 'animate-spin')} aria-hidden />
          {t('settings.managedNetwork.healthRecheck', 'Check again')}
        </Button>
      </div>
      {health && (
        <ul className="grid gap-1.5 pt-1 sm:grid-cols-2">
          {health.items.map((item) => (
            <li
              key={item.id}
              className="flex items-start gap-2 rounded border border-border/50 bg-background/60 px-2.5 py-1.5 text-2xs"
            >
              <span
                aria-hidden
                className={cn(
                  'mt-1 size-1.5 shrink-0 rounded-full',
                  item.status === 'ok'
                    ? 'bg-status-success'
                    : item.status === 'error'
                      ? 'bg-destructive'
                      : 'bg-status-warning'
                )}
              />
              <div className="min-w-0 flex-1 break-words">
                <p className="font-medium text-foreground">
                  {item.id === 'proxy-node'
                    ? t('settings.managedNetwork.claudeProxyNodePrefix', 'Auto node-switch risk · ')
                    : ''}
                  {item.summary}
                </p>
                {item.detail && (
                  <p className="mt-0.5 leading-4 text-muted-foreground">{item.detail}</p>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
