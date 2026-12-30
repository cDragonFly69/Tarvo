import {
  Activity,
  AlertTriangle,
  ChevronRight,
  Loader2,
  RefreshCw,
  ShieldAlert,
  Sparkles
} from 'lucide-react'
import { useCallback, useRef, useState } from 'react'
import { isPairedWebClientWindow } from '@/app-shell/chrome/desktop-window-chrome'
import type {
  NetworkDeepAuditOptimizeResult,
  NetworkDeepAuditReport,
  NetworkDeepAuditSeverity
} from '../../../../../../shared/security/network-deep-audit-types'
import type { NetworkMonitorApi } from '../../../../../../shared/security/network-monitor-types'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import { deepAuditCheckSummary, deepAuditCheckTitle } from './network-deep-audit-copy'
import { NetworkDeepAuditItemBody, NetworkDeepAuditOptimizeNotice } from './NetworkDeepAuditDetails'

function readDeepAuditApi(api?: NetworkMonitorApi): NetworkMonitorApi | undefined {
  return isPairedWebClientWindow() ? undefined : (api ?? window.api?.networkMonitor)
}

function severityDotClass(status: NetworkDeepAuditSeverity): string {
  return status === 'ok'
    ? 'bg-[var(--network-status-ok-dot)]'
    : status === 'error'
      ? 'bg-destructive'
      : status === 'warn'
        ? 'bg-[var(--network-warn-dot)]'
        : 'bg-[var(--network-text-muted)]'
}

function severityTextClass(status: NetworkDeepAuditSeverity): string {
  return status === 'ok'
    ? 'text-[var(--network-status-ok-text)]'
    : status === 'error'
      ? 'text-destructive'
      : status === 'warn'
        ? 'text-[var(--network-warn-text)]'
        : 'text-[var(--network-text-secondary)]'
}

export function NetworkDeepAuditCard({
  api,
  proxyUnavailable = false,
  onAfterOptimize
}: {
  api?: NetworkMonitorApi
  proxyUnavailable?: boolean
  onAfterOptimize?: () => void
}): React.JSX.Element | null {
  const t = useTranslate()
  const bridge = readDeepAuditApi(api)
  const canRun = typeof bridge?.runNetworkDeepAudit === 'function'
  const canOptimize = typeof bridge?.optimizeNetworkDeepAudit === 'function'

  const [expanded, setExpanded] = useState(false)
  const [running, setRunning] = useState(false)
  const [optimizing, setOptimizing] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [report, setReport] = useState<NetworkDeepAuditReport | null>(null)
  const [optimizeResult, setOptimizeResult] = useState<NetworkDeepAuditOptimizeResult | null>(null)
  const seqRef = useRef(0)

  const runAudit = useCallback(async () => {
    if (!bridge?.runNetworkDeepAudit) {
      return
    }
    const seq = ++seqRef.current
    setRunning(true)
    setError(null)
    try {
      const next = await bridge.runNetworkDeepAudit()
      if (seq === seqRef.current) {
        setReport(next)
      }
    } catch {
      if (seq === seqRef.current) {
        setError(
          t(
            'components.rightSidebar.network.deepAuditError',
            'Deep network audit failed. Please try again.'
          )
        )
      }
    } finally {
      if (seq === seqRef.current) {
        setRunning(false)
      }
    }
  }, [bridge, t])

  const handleToggle = useCallback(() => {
    const next = !expanded
    setExpanded(next)
    if (next && !report && !running && canRun) {
      void runAudit()
    }
  }, [canRun, expanded, report, runAudit, running])

  const handleOptimize = useCallback(async () => {
    if (!bridge?.optimizeNetworkDeepAudit || optimizing || running) {
      return
    }
    const seq = ++seqRef.current
    setOptimizing(true)
    setError(null)
    try {
      const res = await bridge.optimizeNetworkDeepAudit()
      if (seq === seqRef.current) {
        setOptimizeResult(res)
        setReport(res.report)
        onAfterOptimize?.()
      }
    } catch {
      if (seq === seqRef.current) {
        setError(
          t(
            'components.rightSidebar.network.deepAuditOptimizeError',
            'Optimization failed. Check proxy settings and retry.'
          )
        )
      }
    } finally {
      if (seq === seqRef.current) {
        setOptimizing(false)
      }
    }
  }, [bridge, onAfterOptimize, optimizing, running, t])

  if (!canRun) {
    return null
  }

  const hasError = Boolean(report?.items.some((item) => item.status === 'error'))
  const issueCount = report?.issueCount ?? 0
  const autoFixableCount = report?.autoFixableCount ?? 0
  const verdict = running
    ? t('components.rightSidebar.network.deepAuditRunning', 'Scanning…')
    : optimizing
      ? t('components.rightSidebar.network.deepAuditOptimizing', 'Optimizing…')
      : error
        ? t('components.rightSidebar.network.leakFailed', 'Check failed')
        : !report
          ? proxyUnavailable
            ? t('components.rightSidebar.network.pendingCheck', 'Waiting for a check')
            : t('components.rightSidebar.network.deepAuditIdle', 'Check')
          : issueCount === 0
            ? t('components.rightSidebar.network.deepAuditAllGood', 'All clear')
            : t('components.rightSidebar.network.deepAuditIssuesCount', '{{count}} notes', {
                count: issueCount
              })

  const refreshLabel = t('components.rightSidebar.network.deepAuditRun', 'Run deep network audit')

  return (
    <section
      className="border-b border-[var(--network-divider)] px-5 @max-[335px]:px-3.5"
      data-network-deep-audit=""
      data-deep-audit-state={
        running
          ? 'running'
          : optimizing
            ? 'optimizing'
            : !report
              ? 'idle'
              : hasError
                ? 'error'
                : issueCount > 0
                  ? 'warn'
                  : 'ok'
      }
    >
      <div className="flex min-h-[48px] items-center justify-between gap-2">
        <button
          type="button"
          data-network-deep-audit-toggle=""
          aria-expanded={expanded}
          onClick={handleToggle}
          className="flex min-h-[40px] min-w-0 flex-1 items-center justify-between gap-2 rounded-[7px] py-1 text-left transition-colors duration-120 hover:opacity-85 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <span className="flex min-w-0 items-center gap-2">
            {hasError ? (
              <ShieldAlert size={16} className="shrink-0 text-destructive" aria-hidden />
            ) : issueCount > 0 ? (
              <AlertTriangle
                size={16}
                className="shrink-0 text-[var(--network-warn-text)]"
                aria-hidden
              />
            ) : (
              <Activity
                size={16}
                className="shrink-0 text-[var(--network-text-primary)]"
                aria-hidden
              />
            )}
            <span className="truncate text-[13.5px] font-medium text-[var(--network-text-primary)]">
              {t('components.rightSidebar.network.deepAuditTitle', 'Deep audit')}
            </span>
          </span>

          <span className="flex shrink-0 items-center gap-1.5">
            <span
              aria-live="polite"
              data-network-deep-audit-verdict=""
              className={cn(
                'inline-flex items-center gap-1.5 text-[12.5px] font-medium',
                !report || running || optimizing
                  ? 'text-[var(--network-text-secondary)]'
                  : hasError
                    ? 'text-destructive'
                    : issueCount > 0
                      ? 'text-[var(--network-warn-text)]'
                      : 'text-[var(--network-status-ok-text)]'
              )}
            >
              {report && !running && !optimizing && (
                <span
                  aria-hidden
                  className={cn(
                    'size-1.5 shrink-0 rounded-full',
                    hasError
                      ? 'bg-destructive'
                      : issueCount > 0
                        ? 'bg-[var(--network-warn-dot)]'
                        : 'bg-[var(--network-status-ok-dot)]'
                  )}
                />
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

        <button
          type="button"
          data-network-deep-audit-refresh=""
          aria-label={refreshLabel}
          title={refreshLabel}
          disabled={running || optimizing}
          onClick={(event) => {
            event.stopPropagation()
            setExpanded(true)
            void runAudit()
          }}
          className="grid size-7 shrink-0 place-items-center rounded-[7px] text-[var(--network-text-secondary)] transition-colors duration-120 hover:bg-[var(--network-hover)] hover:text-[var(--network-text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
        >
          <RefreshCw
            size={13.5}
            aria-hidden
            className={cn((running || optimizing) && 'motion-safe:animate-spin')}
          />
        </button>
      </div>

      <div
        className={cn(
          'grid transition-[grid-template-rows,opacity] duration-200 ease-out motion-reduce:transition-none',
          expanded ? 'grid-rows-[1fr] opacity-100 pb-3.5' : 'grid-rows-[0fr] opacity-0'
        )}
      >
        <div className="overflow-hidden">
          {expanded && (
            <div className="space-y-2" data-network-deep-audit-panel="">
              {running && !report && (
                <div className="flex items-center gap-2 rounded-[8px] bg-[var(--network-hover)] px-3 py-2 text-[11.5px] text-[var(--network-text-secondary)]">
                  <Loader2 size={13} className="shrink-0 animate-spin" aria-hidden />
                  <span>{t('components.rightSidebar.network.deepAuditRunning', 'Scanning…')}</span>
                </div>
              )}

              {error && (
                <div
                  role="alert"
                  className="rounded-[8px] border border-destructive/30 bg-destructive/5 px-3 py-2 text-[11.5px] text-destructive"
                >
                  {error}
                </div>
              )}

              {report && (
                <>
                  <div className="flex items-center justify-between gap-2 px-0.5">
                    <span className="text-[11.5px] text-[var(--network-text-secondary)]">
                      {issueCount === 0
                        ? t('components.rightSidebar.network.deepAuditBannerOk', '7/7 passed')
                        : t(
                            'components.rightSidebar.network.deepAuditBannerIssues',
                            '{{passed}}/7 passed',
                            { passed: Math.max(0, report.items.length - issueCount) }
                          )}
                    </span>

                    {canOptimize && (autoFixableCount > 0 || report.proxyControllerAvailable) ? (
                      <button
                        type="button"
                        data-network-deep-audit-optimize=""
                        disabled={optimizing || running}
                        onClick={() => void handleOptimize()}
                        className="inline-flex shrink-0 items-center gap-1 rounded-md bg-foreground px-2.5 py-1 text-[11px] font-medium text-background transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
                      >
                        {optimizing ? (
                          <Loader2 size={11.5} className="animate-spin" aria-hidden />
                        ) : (
                          <Sparkles size={11.5} aria-hidden />
                        )}
                        <span>
                          {optimizing
                            ? t(
                                'components.rightSidebar.network.deepAuditOptimizing',
                                'Optimizing…'
                              )
                            : t('components.rightSidebar.network.deepAuditOptimizeBtn', 'Optimize')}
                        </span>
                      </button>
                    ) : (
                      issueCount > 0 && (
                        <span className="text-[11px] text-[var(--network-text-muted)]">
                          {t(
                            'components.rightSidebar.network.deepAuditBannerManualOnly',
                            'Proxy optimal'
                          )}
                        </span>
                      )
                    )}
                  </div>

                  {optimizeResult && <NetworkDeepAuditOptimizeNotice result={optimizeResult} />}

                  <div className="divide-y divide-border/40 rounded-[8px] bg-[var(--network-hover)]">
                    {report.items.map((item) => {
                      const title = deepAuditCheckTitle(item.id, t)
                      const summary = deepAuditCheckSummary(item, report, t)
                      return (
                        <details
                          key={item.id}
                          data-deep-audit-item={item.id}
                          data-deep-audit-item-status={item.status}
                          className="group px-3 py-1.5"
                        >
                          <summary className="flex cursor-pointer list-none items-center justify-between gap-2 py-0.5 text-[11.5px]">
                            <span className="flex min-w-0 items-center gap-1.5">
                              <span
                                aria-hidden
                                className={cn(
                                  'size-1.5 shrink-0 rounded-full',
                                  severityDotClass(item.status)
                                )}
                              />
                              <span className="truncate font-medium text-[var(--network-text-primary)]">
                                {title}
                              </span>
                            </span>
                            <span className="flex shrink-0 items-center gap-1">
                              <span
                                className={cn(
                                  'max-w-[140px] truncate font-mono text-[11px] tabular-nums',
                                  severityTextClass(item.status)
                                )}
                              >
                                {summary}
                              </span>
                              <ChevronRight
                                size={11.5}
                                className="shrink-0 text-[var(--network-text-secondary)] transition-transform group-open:rotate-90"
                                aria-hidden
                              />
                            </span>
                          </summary>
                          <NetworkDeepAuditItemBody item={item} report={report} />
                        </details>
                      )
                    })}
                  </div>
                </>
              )}
            </div>
          )}
        </div>
      </div>
    </section>
  )
}
