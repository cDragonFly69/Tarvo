import { Loader2, RotateCcw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useIntlLocale, useTranslate } from '@/i18n/use-translate'
import type {
  MuyuEnvironmentBackupSummary,
  MuyuEnvironmentCheckItemId,
  MuyuEnvironmentRestoreFailure
} from '../../../../shared/muyu/environment-check/environment-check-types'
import { itemLabelKey } from './environment-check-copy'

export function RestoreItemButton({
  itemId,
  backup,
  restoring,
  disabled,
  onRestore
}: {
  itemId: MuyuEnvironmentCheckItemId
  backup: MuyuEnvironmentBackupSummary
  restoring: boolean
  disabled: boolean
  onRestore: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const locale = useIntlLocale()
  const label = t(itemLabelKey({ id: itemId }), itemId)
  const tooltip = t('muyu.environmentCheck.restoreTooltip', 'Backed up {{time}} · {{summary}}', {
    time: new Intl.DateTimeFormat(locale, {
      dateStyle: 'medium',
      timeStyle: 'short'
    }).format(backup.backedUpAt),
    summary: backup.summary
  })
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          variant="outline"
          size="xs"
          disabled={disabled}
          aria-label={`${
            restoring
              ? t('muyu.environmentCheck.restoring', 'Restoring…')
              : t('muyu.environmentCheck.restore', 'Restore original')
          } · ${label}`}
          onClick={onRestore}
        >
          {restoring ? <Loader2 className="animate-spin" aria-hidden /> : <RotateCcw aria-hidden />}
          {restoring
            ? t('muyu.environmentCheck.restoring', 'Restoring…')
            : t('muyu.environmentCheck.restore', 'Restore original')}
        </Button>
      </TooltipTrigger>
      <TooltipContent side="top" sideOffset={4}>
        {tooltip}
      </TooltipContent>
    </Tooltip>
  )
}

export function RestoreAllButton({
  count,
  restoring,
  disabled,
  onClick
}: {
  count: number
  restoring: boolean
  disabled: boolean
  onClick: () => void
}): React.JSX.Element {
  const t = useTranslate()
  return (
    <Button variant="outline" size="sm" disabled={disabled} onClick={onClick}>
      {restoring ? <Loader2 className="animate-spin" aria-hidden /> : <RotateCcw aria-hidden />}
      {restoring
        ? t('muyu.environmentCheck.restoringAll', 'Restoring all…')
        : t('muyu.environmentCheck.restoreAllCount', 'Restore all ({{count}})', { count })}
    </Button>
  )
}

export function RestoreAllConfirm({
  count,
  disabled,
  onCancel,
  onConfirm
}: {
  count: number
  disabled: boolean
  onCancel: () => void
  onConfirm: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const title = t(
    'muyu.environmentCheck.restoreAllConfirmTitle',
    'Restore {{count}} backed-up settings?',
    { count }
  )
  return (
    <div
      role="alertdialog"
      aria-label={title}
      className="space-y-1.5 rounded-md border border-border bg-secondary px-3 py-2 text-xs"
    >
      <p className="font-medium">{title}</p>
      <p className="text-muted-foreground">
        {t(
          'muyu.environmentCheck.restoreAllConfirmBody',
          'This reverts the system configuration saved before one-click fix. Changes made manually afterward are replaced too.'
        )}
      </p>
      <div className="flex items-center justify-end gap-2 pt-0.5">
        <Button variant="ghost" size="xs" disabled={disabled} onClick={onCancel}>
          {t('muyu.environmentCheck.restoreCancel', 'Cancel')}
        </Button>
        <Button size="xs" disabled={disabled} onClick={onConfirm}>
          {t('muyu.environmentCheck.restoreAllConfirm', 'Restore now')}
        </Button>
      </div>
    </div>
  )
}

export function RestoreFailuresAlert({
  failures
}: {
  failures: MuyuEnvironmentRestoreFailure[]
}): React.JSX.Element | null {
  const t = useTranslate()
  if (failures.length === 0) {
    return null
  }
  return (
    <div
      role="alert"
      className="space-y-1 rounded-md border border-status-warning-border bg-status-warning-background px-3 py-2 text-xs text-status-warning-text"
    >
      {failures.map((failure) => (
        <p key={failure.itemId} className="break-words">
          {t(
            'muyu.environmentCheck.restoreFailed',
            'Could not restore {{item}}. The backup is kept so you can retry.',
            { item: t(itemLabelKey({ id: failure.itemId }), failure.itemId) }
          )}{' '}
          {failure.message}
        </p>
      ))}
    </div>
  )
}
