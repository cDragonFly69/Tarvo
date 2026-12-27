import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'

export type NetworkClaudeGuardControlProps = {
  enabled: boolean
  blockedCount: number
  busy?: boolean
  error?: string | null
  onToggle: (enabled: boolean) => void
}

export function NetworkClaudeGuardControl({
  enabled,
  blockedCount,
  busy,
  error,
  onToggle
}: NetworkClaudeGuardControlProps): React.JSX.Element {
  const t = useTranslate()
  const label = t(
    'components.rightSidebar.network.claudeGuardTitle',
    'Claude account lightweight guard'
  )
  const hint = busy
    ? t('components.rightSidebar.network.claudeGuardSaving', 'Saving guard setting…')
    : enabled
      ? blockedCount > 0
        ? t(
            'components.rightSidebar.network.claudeGuardOnHintBlocked',
            'On. Extra telemetry disabled and exit timezone/language aligned ({{count}} extra reports blocked).',
            { count: blockedCount }
          )
        : t(
            'components.rightSidebar.network.claudeGuardOnHint',
            'Automatically disables extra telemetry and aligns exit timezone and language, keeping your account steady without full isolation.'
          )
      : t(
          'components.rightSidebar.network.claudeGuardOffHint',
          "Off. Claude will use your computer's default timezone and language without blocking extra reports."
        )

  return (
    <div className="flex flex-col gap-1" data-network-claude-guard-section="">
      <label
        className={cn(
          'flex items-center justify-between gap-2 text-xs text-foreground',
          busy ? 'cursor-progress opacity-80' : 'cursor-pointer'
        )}
        data-network-claude-guard-row=""
      >
        <span className="flex min-w-0 flex-col">
          <span>{label}</span>
          <span className="text-[11px] text-muted-foreground" data-network-claude-guard-hint="">
            {hint}
          </span>
        </span>
        <input
          type="checkbox"
          role="switch"
          aria-label={label}
          data-network-claude-guard-switch=""
          className="size-4 shrink-0 accent-primary"
          disabled={busy}
          checked={enabled}
          onChange={(event) => onToggle(event.currentTarget.checked)}
        />
      </label>
      {error && (
        <span
          role="alert"
          className="text-[11px] text-destructive"
          data-network-claude-guard-error=""
        >
          {error}
        </span>
      )}
    </div>
  )
}
