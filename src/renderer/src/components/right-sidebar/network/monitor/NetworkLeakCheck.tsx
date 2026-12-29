import { useEffect, useState } from 'react'
import { ChevronDown, RefreshCw } from 'lucide-react'
import { isPairedWebClientWindow } from '@/app-shell/chrome/desktop-window-chrome'
import { getRendererAppPlatform } from '@/app-shell/platform/renderer-app-platform'
import type { ShieldApi } from '../../../../../../shared/security/shield-types'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'

type LeakResult = 'checking' | 'failed' | { dnsLeak: boolean; ipv6Leak: boolean }

function readProbeShieldHealth(): ShieldApi['probeShieldHealth'] | undefined {
  return (window as { api?: { shield?: Pick<ShieldApi, 'probeShieldHealth'> } }).api?.shield
    ?.probeShieldHealth
}

export function NetworkLeakCheck(): React.JSX.Element {
  const t = useTranslate()
  const [refresh, setRefresh] = useState(0)
  const [expanded, setExpanded] = useState(false)
  const [result, setResult] = useState<LeakResult>('checking')
  const probe = isPairedWebClientWindow() ? undefined : readProbeShieldHealth()
  const systemDns = getRendererAppPlatform() === 'darwin'

  useEffect(() => {
    if (!probe) {
      return
    }
    let disposed = false
    void probe({ forceRefresh: refresh > 0 }).then(
      ({ dnsLeak, ipv6Leak }) => {
        if (disposed) {
          return
        }
        setResult(
          typeof dnsLeak === 'boolean' && typeof ipv6Leak === 'boolean'
            ? { dnsLeak, ipv6Leak }
            : 'failed'
        )
      },
      () => {
        if (!disposed) {
          setResult('failed')
        }
      }
    )
    return () => {
      disposed = true
    }
  }, [probe, refresh])

  const ready = typeof result === 'object'
  const risk = ready && ((systemDns && result.dnsLeak) || result.ipv6Leak)
  const clear = ready && systemDns && !risk
  const unavailable = t('components.rightSidebar.network.leakUnavailable', 'Unavailable')
  const checking = t('components.rightSidebar.network.leakChecking', 'Checking…')
  const warning = t('components.rightSidebar.network.leakWarning', 'Possible leak')
  const verdict = !probe
    ? unavailable
    : result === 'checking'
      ? checking
      : result === 'failed'
        ? t('components.rightSidebar.network.leakFailed', 'Check failed')
        : risk
          ? warning
          : clear
            ? t('components.rightSidebar.network.leakClear', 'No leaks detected')
            : t('components.rightSidebar.network.leakPartial', 'Partial check')
  const label = (leak: boolean | undefined): string =>
    leak === undefined
      ? '—'
      : leak
        ? warning
        : t('components.rightSidebar.network.statusNormal', 'Normal')
  const dnsStatus = systemDns ? label(ready ? result.dnsLeak : undefined) : unavailable
  const ipv6Status = label(ready ? result.ipv6Leak : undefined)
  const refreshLabel = t('components.rightSidebar.network.leakRefresh', 'Refresh leak check')
  const titleText = t('components.rightSidebar.network.leakTitle', 'Leak check')
  const dnsText = t('components.rightSidebar.network.leakDnsCompact', 'DNS {{status}}', {
    status: dnsStatus
  })
  const ipv6Text = t('components.rightSidebar.network.leakIpv6Compact', 'IPv6 {{status}}', {
    status: ipv6Status
  })

  return (
    <section className="border-t border-border px-3.5 py-1.5 text-xs" data-network-leak-check="">
      <div className="flex min-h-7 items-center gap-1.5">
        <button
          type="button"
          data-network-leak-toggle=""
          aria-expanded={expanded}
          onClick={() => setExpanded((prev) => !prev)}
          className="flex min-w-0 flex-1 items-center gap-1 rounded-md py-0.5 text-left transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <span className="shrink-0 font-medium text-foreground">{titleText}</span>
          <span aria-hidden className="shrink-0 text-muted-foreground/60">
            ·
          </span>
          <span
            data-network-leak-summary=""
            className="min-w-0 truncate text-[11px] text-muted-foreground"
          >
            {dnsText} · {ipv6Text}
          </span>
          <ChevronDown
            className={cn(
              'size-3 shrink-0 text-muted-foreground/75 transition-transform duration-150',
              expanded && 'rotate-180'
            )}
            aria-hidden
          />
        </button>
        <span
          aria-live="polite"
          data-network-leak-verdict=""
          className={cn(
            'shrink-0 rounded-full px-2 py-0.5 text-2xs font-medium',
            clear
              ? 'bg-status-success-background text-status-success'
              : risk || result === 'failed'
                ? 'bg-status-warning-background text-status-warning-text'
                : 'bg-muted text-muted-foreground'
          )}
        >
          {verdict}
        </span>
        {probe && (
          <Button
            type="button"
            variant="ghost-muted"
            size="icon-xs"
            className="-mr-1.5 shrink-0"
            data-network-leak-refresh=""
            aria-label={refreshLabel}
            title={refreshLabel}
            disabled={result === 'checking'}
            onClick={() => {
              setResult('checking')
              setRefresh((value) => value + 1)
            }}
          >
            <RefreshCw
              className={cn('size-3.5', result === 'checking' && 'motion-safe:animate-spin')}
            />
          </Button>
        )}
      </div>
      {expanded && (
        <div
          data-network-leak-details=""
          className="mt-1.5 grid grid-cols-2 gap-2 rounded-lg bg-muted/40 px-2.5 py-2 text-[11px] text-muted-foreground"
        >
          <span className="truncate">
            {t('components.rightSidebar.network.leakDns', 'DNS · {{status}}', {
              status: dnsStatus
            })}
          </span>
          <span className="truncate">
            {t('components.rightSidebar.network.leakIpv6', 'IPv6 · {{status}}', {
              status: ipv6Status
            })}
          </span>
        </div>
      )}
    </section>
  )
}
