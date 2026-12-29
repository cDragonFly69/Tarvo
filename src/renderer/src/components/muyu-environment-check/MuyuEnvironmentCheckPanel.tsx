// @protected-copy scope=file
import { itemDetail, diagnosticText } from './environment-report-details'
import { useState } from 'react'
import { ClaudeReadinessCard } from './ClaudeReadinessCard'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { environmentCheckGuidance } from './environment-check-guidance'
/**
 * 环境检测面板 —— 功能与 Muyu 的 8 项检测 UI 1:1：
 * 摘要、逐项状态与徽标、原因说明、下一步指引、打开系统设置、一键修复、重新检测。
 */
import { Activity, Copy, ChevronRight, Loader2, RefreshCw, Wrench } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { TooltipProvider } from '@/components/ui/tooltip'
import { useTranslate } from '@/i18n/use-translate'
import type { MuyuEnvironmentCheckItem } from '../../../../shared/muyu/environment-check/environment-check-types'
import {
  guideInterpolation,
  guideKeyFor,
  itemLabelKey,
  reasonNoteKey,
  routeLabelKey,
  settingsPaneActionKey
} from './environment-check-copy'
import {
  RestoreAllButton,
  RestoreAllConfirm,
  RestoreFailuresAlert,
  RestoreItemButton
} from './MuyuEnvironmentRestoreControls'
import { StatusBadge, SummaryBanner } from './MuyuEnvironmentCheckBanners'
import { useMuyuEnvironmentCheck } from './use-muyu-environment-check'

export function EnvironmentCheckDialog({ onClose }: { onClose: () => void }): React.JSX.Element {
  const t = useTranslate()
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) {
          onClose()
        }
      }}
    >
      <DialogContent
        aria-describedby={undefined}
        className="flex max-h-[min(780px,calc(100vh-3rem))] flex-col overflow-hidden sm:max-w-xl"
      >
        <DialogTitle className="sr-only">
          {t('muyu.environmentCheck.title', 'Environment check')}
        </DialogTitle>
        <MuyuEnvironmentCheckPanel onClose={onClose} />
      </DialogContent>
    </Dialog>
  )
}
export type MuyuEnvironmentCheckPanelProps = {
  onClose?: () => void
  extraFooter?: React.ReactNode
}

export function MuyuEnvironmentCheckPanel({
  onClose,
  extraFooter
}: MuyuEnvironmentCheckPanelProps): React.JSX.Element {
  const t = useTranslate()
  const [copy, setCopy] = useState<'copied' | 'failed' | null>(null)
  const [confirmRestoreAll, setConfirmRestoreAll] = useState(false)
  const [revision, setRevision] = useState(0)
  const {
    progress,
    retrying,
    report,
    backups,
    checking,
    fixing,
    restoring,
    error,
    fixResult,
    restoreFailures,
    check,
    fix,
    restore,
    dismissFixNotice
  } = useMuyuEnvironmentCheck()

  const busy = checking || fixing || restoring !== null
  const restorableCount = backups.length
  const handleOpenPane = (pane: NonNullable<MuyuEnvironmentCheckItem['settingsPane']>): void => {
    void window.api?.environmentCheck.openSystemPane(pane)
  }

  return (
    <TooltipProvider>
      <div className="flex min-h-0 flex-col gap-3">
        <header className="space-y-1">
          <h2 className="flex items-center gap-2 text-base font-semibold">
            <Activity className="size-4" aria-hidden />
            {t('muyu.environmentCheck.title', 'Environment check')}
          </h2>
          <p className="text-xs text-muted-foreground">
            {t(
              'muyu.environmentCheck.description',
              "Checks the proxy IP location, this computer's location services, time zone, region, system language and anonymous AI endpoint connectivity."
            )}
          </p>
          {report ? (
            <p className="break-all text-xs text-muted-foreground">
              {t(routeLabelKey(report.route), report.route.kind, {
                address: report.route.proxyUrl ?? '',
                via: report.route.via ?? ''
              })}
            </p>
          ) : null}
        </header>

        {busy ? (
          <div className="h-0.5 shrink-0 overflow-hidden bg-muted">
            <div
              className="h-full bg-primary transition-[width] motion-safe:animate-pulse"
              style={{ width: progress === null ? '100%' : `${10 + progress * 90}%` }}
            />
          </div>
        ) : null}
        {checking && !report ? (
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="size-4 animate-spin" aria-hidden />
            {t('muyu.environmentCheck.checking', "Checking this computer's environment…")}
          </div>
        ) : null}

        {report ? <SummaryBanner report={report} /> : null}

        <div className="scrollbar-sleek [overflow-anchor:none] min-h-0 overflow-y-auto rounded-lg border border-border divide-y divide-border empty:hidden">
          {onClose && <ClaudeReadinessCard key={revision} onClose={onClose} />}
          {(report?.items ?? []).map((item) => {
            const noteKey = reasonNoteKey(item.reason)
            const context = {
              platform: report?.local.platform ?? '',
              timezone: report?.proxyIp?.timezone ?? null,
              region: report?.proxyIp?.countryCode ?? null,
              language: report?.proxyIp?.languages?.[0] ?? null,
              providers: (report?.aiConnectivity?.endpoints ?? [])
                .filter((endpoint) => endpoint.status !== 'reachable')
                .map((endpoint) => endpoint.label)
                .join('、')
            }
            const guideKey = guideKeyFor(item, context)
            const detail = report ? itemDetail(report, item, t) : null
            const paneAction = item.settingsPane ? settingsPaneActionKey(item.settingsPane) : null
            const backup = backups.find((entry) => entry.itemId === item.id)
            const restoringItem = restoring === item.id
            return (
              <section key={item.id} className="px-3.5 py-3 text-xs">
                <div className="flex items-start justify-between gap-2">
                  <details className="group min-w-0 flex-1" open={item.status !== 'pass'}>
                    <summary className="flex cursor-pointer list-none items-center gap-2 py-1 text-sm font-medium">
                      <ChevronRight
                        className="size-3.5 shrink-0 text-muted-foreground transition-transform group-open:rotate-90"
                        aria-hidden
                      />
                      {t(itemLabelKey(item), item.id)}
                    </summary>
                    <p className="break-words text-muted-foreground">
                      {detail ?? t('muyu.environmentCheck.unavailableValue', 'Unavailable')}
                    </p>
                    {item.id === 'ip-stability' &&
                    report?.ipStability?.recentTransitions?.length ? (
                      <ol className="mt-2 space-y-1 rounded-md bg-muted px-2 py-1.5 font-mono tabular-nums">
                        {report.ipStability.recentTransitions.map(
                          ({ ip, at, countryCode }, index) => (
                            <li className="flex gap-2" key={`${at}-${index}`}>
                              <time className="shrink-0 text-muted-foreground">
                                {new Date(at).toLocaleString(undefined, {
                                  month: '2-digit',
                                  day: '2-digit',
                                  hour: '2-digit',
                                  minute: '2-digit',
                                  hour12: false
                                })}
                              </time>
                              <span className="min-w-0 flex-1 break-all">{ip}</span>
                              <span>{countryCode ?? '—'}</span>
                            </li>
                          )
                        )}
                      </ol>
                    ) : null}
                    {noteKey ? (
                      <p className="mt-1 text-status-warning-text">{t(noteKey, item.reason)}</p>
                    ) : null}
                    {guideKey ? (
                      <p className="mt-1 text-muted-foreground">
                        {environmentCheckGuidance(t, guideKey, guideInterpolation(context))}
                      </p>
                    ) : null}
                    {paneAction ? (
                      <Button
                        variant="link"
                        size="inlineText"
                        onClick={() => item.settingsPane && handleOpenPane(item.settingsPane)}
                      >
                        {t(paneAction, 'Open settings')}
                      </Button>
                    ) : null}
                  </details>
                  <div className="flex shrink-0 flex-wrap items-center justify-end gap-2">
                    {item.id === 'ip-stability' && (
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={busy}
                        onClick={() => {
                          setCopy(null)
                          check(item.id, true)
                        }}
                      >
                        {t('muyu.environmentCheck.resetStability', 'Reset stability history')}
                      </Button>
                    )}
                    <StatusBadge item={item} />
                    {backup ? (
                      <RestoreItemButton
                        itemId={item.id}
                        backup={backup}
                        restoring={restoringItem}
                        disabled={busy}
                        onRestore={() => {
                          setCopy(null)
                          restore(item.id)
                        }}
                      />
                    ) : null}
                    <Button
                      variant="ghost"
                      size="sm"
                      className="size-7"
                      disabled={busy}
                      aria-label={`${t('muyu.environmentCheck.recheck', 'Check again')} · ${t(
                        itemLabelKey(item),
                        item.id
                      )}`}
                      onClick={() => {
                        setCopy(null)
                        check(item.id)
                      }}
                    >
                      <RefreshCw
                        className={
                          checking && (!retrying || retrying === item.id)
                            ? 'motion-safe:animate-spin'
                            : undefined
                        }
                        aria-hidden
                      />
                    </Button>
                  </div>
                </div>
              </section>
            )
          })}
        </div>

        {fixResult?.cancelledByUser ? (
          <div className="rounded-md border border-status-warning-border bg-status-warning-background px-3 py-2 text-xs text-status-warning-text">
            {t(
              'muyu.environmentCheck.fixCancelled',
              'Administrator approval was cancelled, so the time zone was not changed. Use One-click fix again or change it in System Settings.'
            )}
            <button type="button" className="ml-2 underline" onClick={dismissFixNotice}>
              {t('muyu.environmentCheck.modal.close', 'Close')}
            </button>
          </div>
        ) : null}
        {fixResult?.requiresLogoutOrRestart ? (
          <div className="rounded-md border border-border bg-secondary px-3 py-2 text-xs text-muted-foreground">
            {t(
              'muyu.environmentCheck.restartHint',
              'The preferred system language changed; other apps pick it up the next time they open.'
            )}
          </div>
        ) : null}
        <RestoreFailuresAlert failures={restoreFailures} />
        {error ? (
          <p role="alert" className="text-xs text-destructive wrap-anywhere">
            {error}
          </p>
        ) : null}

        {confirmRestoreAll && restorableCount > 0 ? (
          <RestoreAllConfirm
            count={restorableCount}
            disabled={busy}
            onCancel={() => setConfirmRestoreAll(false)}
            onConfirm={() => {
              setConfirmRestoreAll(false)
              setCopy(null)
              restore()
            }}
          />
        ) : null}

        <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-2">
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              disabled={busy}
              onClick={() => {
                setCopy(null)
                setRevision((n) => n + 1)
                check()
              }}
            >
              <RefreshCw className={checking ? 'animate-spin' : undefined} aria-hidden />
              {t('muyu.environmentCheck.recheck', 'Check again')}
            </Button>
            <Button
              size="sm"
              disabled={fixing || checking || restoring !== null || !report?.hasAutoFixableItems}
              onClick={() => {
                setCopy(null)
                setConfirmRestoreAll(false)
                fix()
              }}
            >
              {fixing ? <Loader2 className="animate-spin" aria-hidden /> : <Wrench aria-hidden />}
              {fixing
                ? t('muyu.environmentCheck.fixing', 'Fixing…')
                : t('muyu.environmentCheck.oneClickFix', 'One-click fix')}
            </Button>
            {restorableCount > 0 ? (
              <RestoreAllButton
                count={restorableCount}
                restoring={restoring === 'all'}
                disabled={busy}
                onClick={() => {
                  setCopy(null)
                  setConfirmRestoreAll(true)
                }}
              />
            ) : null}
          </div>
          <div className="ml-auto flex items-center gap-2">
            <Button
              variant="ghost"
              size="sm"
              disabled={!report || busy}
              onClick={async () => {
                if (!report) {
                  return
                }
                try {
                  await navigator.clipboard.writeText(diagnosticText(report))
                  setCopy('copied')
                } catch {
                  setCopy('failed')
                }
              }}
            >
              <Copy aria-hidden />
              <span aria-live="polite">
                {copy === 'copied'
                  ? t('muyu.environmentCheck.copied', 'Copied')
                  : copy === 'failed'
                    ? t('muyu.environmentCheck.copyFailed', 'Copy failed')
                    : t('muyu.environmentCheck.copy', 'Copy report')}
              </span>
            </Button>
            {extraFooter}
            {onClose ? (
              <Button variant="ghost" size="sm" onClick={onClose}>
                {t('muyu.environmentCheck.modal.close', 'Close')}
              </Button>
            ) : null}
          </div>
        </footer>
      </div>
    </TooltipProvider>
  )
}
