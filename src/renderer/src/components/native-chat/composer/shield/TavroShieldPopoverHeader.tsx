import {
  Check,
  Copy,
  RefreshCw,
  Shield,
  ShieldAlert,
  ShieldCheck,
  ShieldOff,
  X
} from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import type { ShieldChipTone } from './shield-panel-types'
import { formatShieldEngineLabel } from './shield-panel-view-model'
import type { UseTavroShieldPanelResult } from './use-tavro-shield-panel'

function statusBadgeMeta(
  tone: ShieldChipTone,
  t: ReturnType<typeof useTranslate>
): { label: string; variant: 'success' | 'warning' | 'destructive' | 'secondary' } {
  switch (tone) {
    case 'protected':
      return {
        label: t('components.native-chat.composer.shield.statusProtected', 'Protected'),
        variant: 'success'
      }
    case 'stale':
      return {
        label: t('components.native-chat.composer.shield.statusStale', 'Check overdue'),
        variant: 'warning'
      }
    case 'blocked':
      return {
        label: t('components.native-chat.composer.shield.statusBlocked', 'Blocked'),
        variant: 'destructive'
      }
    case 'off':
      return {
        label: t('components.native-chat.composer.shield.statusOff', 'Off'),
        variant: 'secondary'
      }
  }
}

type TavroShieldPopoverHeaderProps = {
  panel: UseTavroShieldPanelResult
  copied: boolean
  onCopyReport: () => void
  onClose?: () => void
}

/** Title row shared by the shield panel: status, engine account, refresh/copy, and close. */
export function TavroShieldPopoverHeader({
  panel,
  copied,
  onCopyReport,
  onClose
}: TavroShieldPopoverHeaderProps): React.JSX.Element {
  const t = useTranslate()
  const { snapshot, chipTone, probing } = panel
  const badge = statusBadgeMeta(chipTone, t)
  const engineLabel = formatShieldEngineLabel(snapshot.engine)
  const HeaderIcon =
    chipTone === 'blocked'
      ? ShieldAlert
      : chipTone === 'protected'
        ? ShieldCheck
        : chipTone === 'off'
          ? ShieldOff
          : Shield

  return (
    <div className="flex items-start justify-between gap-2">
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex flex-wrap items-center gap-1.5">
          <HeaderIcon
            className={cn(
              'size-4 shrink-0',
              chipTone === 'protected' && 'text-status-success',
              chipTone === 'stale' && 'text-status-warning-text',
              chipTone === 'blocked' && 'text-destructive',
              chipTone === 'off' && 'text-muted-foreground'
            )}
            aria-hidden
          />
          <span className="font-semibold tracking-tight text-foreground">Tavro Shield</span>
          <Badge variant={badge.variant} size="network" data-testid="shield-status-badge">
            {badge.label}
          </Badge>
        </div>
        <p className="truncate text-2xs text-muted-foreground" data-testid="shield-engine-account">
          {engineLabel} · {snapshot.account.label}
        </p>
      </div>

      <div className="flex shrink-0 items-center gap-0.5">
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          disabled={probing}
          aria-label={t(
            'components.native-chat.composer.shield.refreshProbe',
            'Refresh health check'
          )}
          title={t('components.native-chat.composer.shield.refreshProbe', 'Refresh health check')}
          data-testid="shield-refresh-btn"
          onClick={() => void panel.probeHealth()}
        >
          <RefreshCw className={cn('size-3.5', probing && 'animate-spin')} aria-hidden />
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="xs"
          aria-label={t('components.native-chat.composer.shield.copyReport', 'Copy diagnostics')}
          data-testid="shield-copy-report-btn"
          onClick={onCopyReport}
          className="h-6 gap-1 px-1.5 text-2xs text-muted-foreground hover:text-foreground"
        >
          {copied ? (
            <Check className="size-3 text-status-success" aria-hidden />
          ) : (
            <Copy className="size-3" aria-hidden />
          )}
          <span>
            {copied
              ? t('components.native-chat.composer.shield.copied', 'Copied')
              : t('components.native-chat.composer.shield.diagnosticBtn', 'Copy diagnostics')}
          </span>
        </Button>
        {onClose ? (
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            aria-label={t('common.close', 'Close')}
            title={t('common.close', 'Close')}
            data-testid="shield-popover-close-btn"
            onClick={onClose}
            className="size-7 shrink-0 text-muted-foreground hover:bg-accent hover:text-foreground"
          >
            <X className="size-3.5" aria-hidden />
          </Button>
        ) : null}
      </div>
    </div>
  )
}
