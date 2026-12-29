import { useEffect, useState } from 'react'
import { RefreshCw } from 'lucide-react'
import { isPairedWebClientWindow } from '@/app-shell/chrome/desktop-window-chrome'
import { getRendererAppPlatform } from '@/app-shell/platform/renderer-app-platform'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import { readIsolationBridge } from './NetworkIsolationBridge'

type LeakResult = 'checking' | 'failed' | { dnsLeak: boolean; ipv6Leak: boolean }

export function NetworkLeakCheck(): React.JSX.Element {
  const t = useTranslate()
  const [refresh, setRefresh] = useState(0)
  const [result, setResult] = useState<LeakResult>('checking')
  const probe = isPairedWebClientWindow() ? undefined : readIsolationBridge()?.probeShieldHealth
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
  const refreshLabel = t('components.rightSidebar.network.leakRefresh', 'Refresh leak check')
  return (
    <section className="border-t border-border px-3.5 py-2 text-xs" data-network-leak-check="">
      <div className="flex min-h-7 items-center gap-2">
        <span className="font-medium">
          {t('components.rightSidebar.network.leakTitle', 'Leak check')}
        </span>
        <span
          aria-live="polite"
          className={cn(
            'ml-auto rounded-full px-2 py-0.5 text-2xs font-medium',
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
            className="-mr-1.5"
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
      <div className="mt-1 grid grid-cols-2 gap-3 text-muted-foreground">
        <span>
          {t('components.rightSidebar.network.leakDns', 'DNS · {{status}}', {
            status: systemDns ? label(ready ? result.dnsLeak : undefined) : unavailable
          })}
        </span>
        <span>
          {t('components.rightSidebar.network.leakIpv6', 'IPv6 · {{status}}', {
            status: label(ready ? result.ipv6Leak : undefined)
          })}
        </span>
      </div>
    </section>
  )
}
