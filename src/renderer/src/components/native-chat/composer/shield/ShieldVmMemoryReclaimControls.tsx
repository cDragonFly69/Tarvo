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
    '关闭隔离后自动释放内存'
  )
  const status =
    state === 'scheduled'
      ? t(
          'components.native-chat.composer.shield.reclaimScheduled',
          '将在 2 分钟后暂停虚拟环境并释放内存'
        )
      : state === 'reclaiming'
        ? t('components.native-chat.composer.shield.reclaimingMemory', '正在释放内存…')
        : state === 'reclaimed'
          ? t('components.native-chat.composer.shield.reclaimReclaimed', '已暂停虚拟环境释放内存')
          : state === 'kept-other-containers'
            ? t(
                'components.native-chat.composer.shield.reclaimKept',
                '检测到还有其他容器在运行，已保留虚拟环境'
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
              '无其他容器运行时，关闭完全隔离 2 分钟后自动暂停虚拟环境'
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
            ? t('components.native-chat.composer.shield.reclaimingMemory', '正在释放内存…')
            : t('components.native-chat.composer.shield.reclaimNow', '立即释放内存')}
        </button>
      )}
    </div>
  )
}
