import { useState } from 'react'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'

export type NetworkStrictProxyControlProps = {
  enabled: boolean
  proxyUrl: string
  fallbackLabel: string
  busy?: boolean
  error?: string | null
  onToggle: (enabled: boolean) => void
  onSaveUrl?: (url: string) => void
}

export function NetworkStrictProxyControl({
  enabled,
  proxyUrl,
  fallbackLabel,
  busy,
  error,
  onToggle,
  onSaveUrl
}: NetworkStrictProxyControlProps): React.JSX.Element {
  const t = useTranslate()
  const [editedDraft, setEditedDraft] = useState<{ base: string; value: string } | null>(null)
  const proxyDraft = editedDraft && editedDraft.base === proxyUrl ? editedDraft.value : proxyUrl

  const label = t(
    'components.rightSidebar.network.strictProxyLock',
    'Force fixed proxy for all traffic'
  )
  const hint = busy
    ? t('components.rightSidebar.network.strictProxySaving', 'Saving proxy lock setting…')
    : enabled
      ? t(
          'components.rightSidebar.network.strictProxyLockOnHint',
          'Locked to {{endpoint}}. If the proxy drops, connections are blocked instead of exposing your real IP.',
          { endpoint: proxyUrl || fallbackLabel }
        )
      : t(
          'components.rightSidebar.network.strictProxyLockOffHint',
          'When on, all agents and app requests use only the fixed proxy and block connections if it drops.'
        )

  return (
    <div className="flex flex-col gap-1.5" data-network-strict-proxy-section="">
      <label
        className={cn(
          'flex items-center justify-between gap-2 text-xs text-foreground',
          busy ? 'cursor-progress opacity-80' : 'cursor-pointer'
        )}
        data-network-strict-proxy-row=""
      >
        <span className="flex min-w-0 flex-col">
          <span>{label}</span>
          <span className="text-[11px] text-muted-foreground" data-network-strict-proxy-hint="">
            {hint}
          </span>
        </span>
        <input
          type="checkbox"
          role="switch"
          aria-label={label}
          data-network-strict-proxy-switch=""
          className="size-4 shrink-0 accent-primary"
          disabled={busy}
          checked={enabled}
          onChange={(event) => onToggle(event.currentTarget.checked)}
        />
      </label>
      {(enabled || error) && onSaveUrl && (
        <div className="flex items-center gap-1.5">
          <input
            type="text"
            value={proxyDraft}
            onChange={(event) =>
              setEditedDraft({ base: proxyUrl, value: event.currentTarget.value })
            }
            disabled={busy}
            aria-label={t(
              'components.rightSidebar.network.strictProxyAddressLabel',
              'Fixed proxy address'
            )}
            placeholder={t(
              'components.rightSidebar.network.strictProxyAddressPlaceholder',
              'e.g. http://127.0.0.1:7890'
            )}
            data-network-strict-proxy-url=""
            className="h-7 min-w-0 flex-1 rounded-md border border-border bg-background px-2 font-mono text-[11px] text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
          />
          <button
            type="button"
            disabled={busy}
            onClick={() => onSaveUrl(proxyDraft)}
            data-network-strict-proxy-apply=""
            className="h-7 shrink-0 rounded-md border border-border px-2 text-[11px] font-medium text-foreground transition-colors hover:bg-accent disabled:opacity-60"
          >
            {t('components.rightSidebar.network.strictProxySaveAddress', 'Apply')}
          </button>
        </div>
      )}
      {error && (
        <span
          role="alert"
          className="text-[11px] text-destructive"
          data-network-strict-proxy-error=""
        >
          {error}
        </span>
      )}
    </div>
  )
}
