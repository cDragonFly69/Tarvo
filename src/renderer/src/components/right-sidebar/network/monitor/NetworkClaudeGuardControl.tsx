import { ChevronDown, ShieldCheck } from 'lucide-react'
import { useState } from 'react'
import {
  CLAUDE_TELEMETRY_BLOCKED_HOSTS,
  classifyClaudeTelemetryCategory,
  type ClaudeTelemetryCategory
} from '../../../../../../shared/network/claude-telemetry-hosts'
import type { NetworkRecentConnection } from '../../../../../../shared/security/network-monitor-types'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'

export type NetworkClaudeGuardControlProps = {
  enabled: boolean
  blockedCount: number
  blockedTelemetryConnections?: readonly NetworkRecentConnection[]
  busy?: boolean
  error?: string | null
  onToggle: (enabled: boolean) => void
}

const EMPTY_BLOCKED_TELEMETRY: readonly NetworkRecentConnection[] = []

const TELEMETRY_CATEGORIES: readonly ClaudeTelemetryCategory[] = [
  'anthropic',
  'statsig',
  'sentry',
  'datadog',
  'analytics'
]

export function telemetryCategoryLabel(
  category: ClaudeTelemetryCategory,
  t: ReturnType<typeof useTranslate>
): string {
  switch (category) {
    case 'anthropic':
      return t('components.rightSidebar.network.telemetryCatAnthropic', 'Anthropic logs')
    case 'statsig':
      return t('components.rightSidebar.network.telemetryCatStatsig', 'Statsig flags')
    case 'sentry':
      return t('components.rightSidebar.network.telemetryCatSentry', 'Sentry errors')
    case 'datadog':
      return t('components.rightSidebar.network.telemetryCatDatadog', 'Datadog RUM')
    case 'analytics':
      return t('components.rightSidebar.network.telemetryCatAnalytics', '3P analytics')
  }
}

export function NetworkClaudeGuardControl({
  enabled,
  blockedCount,
  blockedTelemetryConnections = EMPTY_BLOCKED_TELEMETRY,
  busy,
  error,
  onToggle
}: NetworkClaudeGuardControlProps): React.JSX.Element {
  const t = useTranslate()
  const [detailsOpen, setDetailsOpen] = useState(false)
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
    <div className="flex flex-col gap-1.5" data-network-claude-guard-section="">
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

      {enabled && (
        <div className="flex flex-col gap-1.5">
          <button
            type="button"
            aria-expanded={detailsOpen}
            data-network-telemetry-rules-toggle=""
            onClick={() => setDetailsOpen((prev) => !prev)}
            className="inline-flex w-fit items-center gap-1 rounded px-1 py-0.5 text-[11px] font-medium text-[var(--network-text-secondary)] transition-colors hover:bg-[var(--network-hover)] hover:text-[var(--network-text-primary)]"
          >
            <ShieldCheck size={12} aria-hidden />
            <span>
              {t(
                'components.rightSidebar.network.telemetryRulesSummary',
                '{{rules}} telemetry rules active',
                { rules: CLAUDE_TELEMETRY_BLOCKED_HOSTS.length }
              )}
            </span>
            <ChevronDown
              size={12}
              aria-hidden
              className={cn('transition-transform duration-150', detailsOpen && 'rotate-180')}
            />
          </button>

          {detailsOpen && (
            <div
              data-network-telemetry-rules-panel=""
              className="flex flex-col gap-2 rounded-[8px] border border-[var(--network-divider)] bg-[var(--network-hover)]/45 p-2 text-[11px]"
            >
              <div className="flex flex-wrap gap-1">
                {TELEMETRY_CATEGORIES.map((category) => (
                  <span
                    key={category}
                    className="rounded-full bg-[var(--network-surface)] px-2 py-0.5 text-[10.5px] text-[var(--network-text-secondary)]"
                  >
                    {telemetryCategoryLabel(category, t)}
                  </span>
                ))}
              </div>
              {blockedTelemetryConnections.length > 0 ? (
                <ul className="flex flex-col gap-1" data-network-telemetry-blocked-list="">
                  {blockedTelemetryConnections.slice(0, 8).map((item) => {
                    const category = classifyClaudeTelemetryCategory(item.domain)
                    return (
                      <li
                        key={`${item.agent}:${item.domain}`}
                        className="flex items-center justify-between gap-2 text-[11px]"
                      >
                        <span className="min-w-0 truncate font-mono text-[10.5px] text-[var(--network-text-primary)]">
                          {item.domain}
                        </span>
                        <span className="flex shrink-0 items-center gap-1.5 text-[10.5px] text-[var(--network-text-secondary)] tabular-nums">
                          {category ? <span>{telemetryCategoryLabel(category, t)}</span> : null}
                          <span>×{item.count}</span>
                        </span>
                      </li>
                    )
                  })}
                </ul>
              ) : (
                <span className="text-[10.5px] text-[var(--network-text-secondary)]">
                  {t(
                    'components.rightSidebar.network.telemetryNoHitsYet',
                    'No telemetry requests intercepted in this session yet. Process env guards are active.'
                  )}
                </span>
              )}
            </div>
          )}
        </div>
      )}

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
