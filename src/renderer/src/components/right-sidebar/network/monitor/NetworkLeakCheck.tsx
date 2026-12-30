import { ChevronRight, RefreshCw, ShieldAlert, ShieldCheck } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { isPairedWebClientWindow } from '@/app-shell/chrome/desktop-window-chrome'
import { getRendererAppPlatform } from '@/app-shell/platform/renderer-app-platform'
import type {
  NetworkLeakResult,
  NetworkMonitorApi
} from '../../../../../../shared/security/network-monitor-types'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'

type LeakResult = 'pending' | 'checking' | 'failed' | NetworkLeakResult

function readLeakCheck(): NetworkMonitorApi['checkNetworkLeaks'] {
  return window.api?.networkMonitor?.checkNetworkLeaks
}

export function NetworkLeakCheck({
  proxyUnavailable = false
}: {
  proxyUnavailable?: boolean
}): React.JSX.Element {
  const t = useTranslate()
  const [expanded, setExpanded] = useState(false)
  const [result, setResult] = useState<LeakResult>(proxyUnavailable ? 'pending' : 'checking')
  const seqRef = useRef(0)
  const mountedRef = useRef(true)
  const hasProbedRef = useRef(false)
  const probe = isPairedWebClientWindow() ? undefined : readLeakCheck()
  const systemDns = getRendererAppPlatform() === 'darwin'

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])

  const runProbe = useCallback(
    (forceRefresh: boolean): void => {
      if (!probe) {
        return
      }
      hasProbedRef.current = true
      const seq = ++seqRef.current
      setResult('checking')
      void probe({ forceRefresh }).then(
        ({ dnsLeak, ipv6Leak }) => {
          if (!mountedRef.current || seq !== seqRef.current) {
            return
          }
          setResult(
            typeof dnsLeak === 'boolean' && typeof ipv6Leak === 'boolean'
              ? { dnsLeak, ipv6Leak }
              : 'failed'
          )
        },
        () => {
          if (mountedRef.current && seq === seqRef.current) {
            setResult('failed')
          }
        }
      )
    },
    [probe]
  )

  // Auto-probe at most once when proxy is available and no probe has run yet.
  // Never clear confirmed leak/failure results when proxyUnavailable toggles.
  useEffect(() => {
    if (!probe || proxyUnavailable || hasProbedRef.current) {
      return
    }
    runProbe(false)
  }, [probe, proxyUnavailable, runProbe])

  const ready = typeof result === 'object'
  const risk = ready && ((systemDns && result.dnsLeak) || result.ipv6Leak)
  const clear = ready && systemDns && !risk
  const unavailable = t('components.rightSidebar.network.leakUnavailable', 'Unavailable')
  const checking = t('components.rightSidebar.network.leakChecking', 'Checking…')
  const pending = t('components.rightSidebar.network.pendingCheck', 'Waiting for a check')
  const warning = t('components.rightSidebar.network.leakWarning', 'Possible leak')
  const verdict = !probe
    ? unavailable
    : result === 'pending'
      ? pending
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

  return (
    <section
      className="border-b border-[var(--network-divider)] px-5 @max-[335px]:px-3.5"
      data-network-leak-check=""
      data-leak-state={
        typeof result === 'string' ? result : risk ? 'risk' : clear ? 'clear' : 'partial'
      }
    >
      <div className="flex min-h-[48px] items-center justify-between gap-2">
        <button
          type="button"
          data-network-leak-toggle=""
          aria-expanded={expanded}
          onClick={() => setExpanded((prev) => !prev)}
          className="flex min-h-[40px] min-w-0 flex-1 items-center justify-between gap-2 rounded-[7px] py-1 text-left transition-colors duration-120 hover:opacity-85 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <span className="flex min-w-0 items-center gap-2">
            {risk ? (
              <ShieldAlert size={16} className="shrink-0 text-destructive" aria-hidden />
            ) : (
              <ShieldCheck
                size={16}
                className="shrink-0 text-[var(--network-text-primary)]"
                aria-hidden
              />
            )}
            <span className="truncate text-[13.5px] font-medium text-[var(--network-text-primary)]">
              {titleText}
            </span>
          </span>

          <span className="flex shrink-0 items-center gap-1.5">
            <span
              aria-live="polite"
              data-network-leak-verdict=""
              className={cn(
                'inline-flex items-center gap-1.5 text-[12.5px] font-medium',
                clear
                  ? 'text-[var(--network-status-ok-text)]'
                  : risk
                    ? 'text-destructive'
                    : result === 'failed'
                      ? 'text-[var(--network-warn-text)]'
                      : 'text-[var(--network-text-secondary)]'
              )}
            >
              {clear && (
                <span
                  aria-hidden
                  className="size-1.5 shrink-0 rounded-full bg-[var(--network-status-ok-dot)]"
                />
              )}
              {risk && (
                <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-destructive" />
              )}
              <span>{verdict}</span>
            </span>
            <ChevronRight
              size={14}
              className={cn(
                'shrink-0 text-[var(--network-text-secondary)] transition-transform duration-160 motion-reduce:transition-none',
                expanded && 'rotate-90'
              )}
              aria-hidden
            />
          </span>
        </button>

        {probe && (
          <button
            type="button"
            data-network-leak-refresh=""
            aria-label={refreshLabel}
            title={refreshLabel}
            disabled={result === 'checking'}
            onClick={(event) => {
              event.stopPropagation()
              runProbe(true)
            }}
            className="grid size-7 shrink-0 place-items-center rounded-[7px] text-[var(--network-text-secondary)] transition-colors duration-120 hover:bg-[var(--network-hover)] hover:text-[var(--network-text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
          >
            <RefreshCw
              size={13.5}
              aria-hidden
              className={cn(result === 'checking' && 'motion-safe:animate-spin')}
            />
          </button>
        )}
      </div>

      <div
        className={cn(
          'grid transition-[grid-template-rows,opacity] duration-200 ease-out motion-reduce:transition-none',
          expanded ? 'grid-rows-[1fr] opacity-100 pb-3' : 'grid-rows-[0fr] opacity-0'
        )}
      >
        <div className="overflow-hidden">
          {expanded && (
            <div
              data-network-leak-details=""
              className="grid grid-cols-2 gap-2 rounded-[8px] bg-[var(--network-hover)] px-3 py-2 text-[11.5px] text-[var(--network-text-secondary)]"
            >
              <span className="truncate" data-network-leak-dns="">
                {t('components.rightSidebar.network.leakDns', 'DNS · {{status}}', {
                  status: dnsStatus
                })}
              </span>
              <span className="truncate" data-network-leak-ipv6="">
                {t('components.rightSidebar.network.leakIpv6', 'IPv6 · {{status}}', {
                  status: ipv6Status
                })}
              </span>
            </div>
          )}
        </div>
      </div>
    </section>
  )
}
