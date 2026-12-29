import { useTranslate } from '@/i18n/use-translate'
import type {
  ShieldVmMemoryReclaim,
  ShieldVmMemoryReclaimReason
} from '../../../../../../shared/security/shield-types'

const IDLE_REASON_COPY: Record<ShieldVmMemoryReclaimReason, readonly [string, string]> = {
  'active-sessions': [
    'components.native-chat.composer.shield.reclaimActiveSessions',
    '还有隔离会话在运行，已保留虚拟环境'
  ],
  'probe-unavailable': [
    'components.native-chat.composer.shield.reclaimProbeUnavailable',
    '暂时无法确认是否还有其他容器，已保留虚拟环境'
  ],
  'unsupported-backend': [
    'components.native-chat.composer.shield.reclaimUnsupported',
    '当前虚拟环境不支持安全暂停，已保留运行，避免影响这台电脑上的其他软件。'
  ]
}

type ShieldVmMemoryReclaimControlsProps = {
  idPrefix: string
  autoStop: boolean
  reclaim?: ShieldVmMemoryReclaim
  disabled?: boolean
  onToggle: (enabled: boolean) => void
  onReclaimNow: () => void
}

export function ShieldVmMemoryReclaimControls({
  idPrefix,
  autoStop,
  reclaim,
  disabled = false,
  onToggle,
  onReclaimNow
}: ShieldVmMemoryReclaimControlsProps): React.JSX.Element {
  const t = useTranslate()
  const state = reclaim?.state ?? 'idle'
  const title = t(
    'components.native-chat.composer.shield.autoStopVmTitle',
    'Release memory after closing isolation'
  )
  const status =
    state === 'scheduled'
      ? t(
          'components.native-chat.composer.shield.reclaimScheduled',
          'The virtual environment will pause in 2 minutes and release memory.'
        )
      : state === 'reclaiming'
        ? t('components.native-chat.composer.shield.reclaimingMemory', 'Releasing memory…')
        : state === 'reclaimed'
          ? t(
              'components.native-chat.composer.shield.reclaimReclaimed',
              'The virtual environment is paused and memory is released.'
            )
          : state === 'kept-other-containers'
            ? t(
                'components.native-chat.composer.shield.reclaimKept',
                'Other containers are still running, so the virtual environment stays on.'
              )
            : state === 'idle' && reclaim?.reason
              ? t(...IDLE_REASON_COPY[reclaim.reason])
              : null
  const showButton = state === 'scheduled' || state === 'reclaiming'
  return (
    <div data-testid={`${idPrefix}-memory-reclaim`} className="space-y-1.5">
      <label className="flex cursor-pointer items-start justify-between gap-2">
        <span className="min-w-0">
          <span className="block text-2xs font-medium text-foreground">{title}</span>
          <span className="block text-3xs leading-snug text-muted-foreground">
            {t(
              'components.native-chat.composer.shield.autoStopVmHint',
              'When no other containers are running, the virtual environment pauses 2 minutes after full isolation is turned off.'
            )}
          </span>
        </span>
        <input
          type="checkbox"
          role="switch"
          aria-label={title}
          data-testid={`${idPrefix}-auto-stop-vm`}
          className="mt-0.5 size-4 shrink-0 accent-primary"
          checked={autoStop}
          disabled={disabled}
          onChange={(event) => onToggle(event.currentTarget.checked)}
        />
      </label>
      {status && (
        <p
          data-testid={`${idPrefix}-memory-reclaim-status`}
          className="text-2xs leading-snug text-muted-foreground"
        >
          {status}
        </p>
      )}
      {showButton && (
        <button
          type="button"
          data-testid={`${idPrefix}-reclaim-now`}
          disabled={disabled || state === 'reclaiming'}
          onClick={onReclaimNow}
          className="text-2xs font-medium text-primary disabled:opacity-60"
        >
          {state === 'reclaiming'
            ? t('components.native-chat.composer.shield.reclaimingMemory', 'Releasing memory…')
            : t('components.native-chat.composer.shield.reclaimNow', 'Release memory now')}
        </button>
      )}
    </div>
  )
}
