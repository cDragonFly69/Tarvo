import { useEffect, useState, useSyncExternalStore } from 'react'
import { createPortal } from 'react-dom'
import { MessageSquare, Search, Terminal, Wrench } from 'lucide-react'
import { useIntlLocale, useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import {
  cacheHitTone,
  formatInspectorDuration,
  formatInspectorTokens,
  summarizeRequestTools
} from '../../../../../shared/session-inspector/session-inspector-format'
import type {
  SessionInspectorReport,
  SessionRequestEntry
} from '../../../../../shared/session-inspector/session-inspector-types'
import {
  getPublishedSessionInspector,
  getRequestInspectorDock,
  setRequestInspectorDockOpen,
  subscribePublishedSessionInspector,
  subscribeRequestInspectorDock
} from './session-inspector-store'

const TONE_CLASS = {
  zero: 'text-red-500',
  low: 'text-orange-500',
  amber: 'text-amber-500',
  green: 'text-emerald-500'
} as const

export function RequestInspectorDock(): React.JSX.Element | null {
  const dock = useSyncExternalStore(
    subscribeRequestInspectorDock,
    getRequestInspectorDock,
    getRequestInspectorDock
  )
  const published = useSyncExternalStore(
    subscribePublishedSessionInspector,
    getPublishedSessionInspector,
    getPublishedSessionInspector
  )
  if (!dock.open || !published.report || typeof document === 'undefined') {
    return null
  }
  return createPortal(
    <RequestInspectorPanel
      report={published.report}
      onClose={() => setRequestInspectorDockOpen(false)}
    />,
    document.body
  )
}

export function RequestInspectorPanel({
  report,
  onClose
}: {
  report: SessionInspectorReport
  onClose: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const locale = useIntlLocale()
  const [openTurn, setOpenTurn] = useState<number | null>(null)
  const [openRequest, setOpenRequest] = useState<string | null>(null)
  const lastTurn = report.turns.at(-1)?.turnIndex ?? 0
  const expandedTurn = openTurn ?? lastTurn
  const totals = report.sessionTotals
  const providerLabel =
    report.providerLabel && report.providerLabel !== '当前智能体'
      ? report.providerLabel
      : t('components.native-chat.contextUsage.inspector.currentAgent', 'Current agent')
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        onClose()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onClose])
  return (
    <div className="fixed inset-0 z-[80] flex justify-end" data-request-inspector="">
      <button
        type="button"
        className="absolute inset-0 bg-black/20"
        aria-label={t('components.native-chat.contextUsage.inspector.close', 'Close')}
        onClick={onClose}
      />
      <aside
        role="dialog"
        aria-label={t('components.native-chat.contextUsage.inspector.requestsTitle', 'Requests')}
        className="relative flex h-full w-[420px] max-w-[92vw] flex-col border-l border-border bg-background text-xs shadow-xl"
      >
        <header className="flex items-center justify-between border-b border-border px-3 py-2">
          <h2 className="text-sm font-medium">
            {t('components.native-chat.contextUsage.inspector.requestsTitle', 'Requests')}
          </h2>
          <button
            type="button"
            className="flex size-7 items-center justify-center rounded-md text-base hover:bg-accent"
            aria-label={t('components.native-chat.contextUsage.inspector.close', 'Close')}
            onClick={onClose}
          >
            ×
          </button>
        </header>
        <p className="px-3 pt-3 text-2xs text-muted-foreground">
          {t(
            'components.native-chat.contextUsage.inspector.sourceLine',
            '{{count}} requests · Read from {{provider}} session log',
            {
              count:
                totals.requestCount ??
                report.turns.reduce((sum, turn) => sum + turn.requestCount, 0),
              provider: providerLabel
            }
          )}
        </p>
        <div className="mx-3 mt-2 grid grid-cols-5 gap-1 rounded-lg border border-border px-2 py-2 text-center">
          <Metric
            label={t('components.native-chat.contextUsage.inspector.requestsShort', 'Requests')}
            value={String(totals.requestCount ?? 0)}
          />
          <Metric
            label={t('components.native-chat.contextUsage.inspector.input', 'Input')}
            value={formatInspectorTokens(totals.inputTokens, locale)}
          />
          <Metric
            label={t('components.native-chat.contextUsage.inspector.cacheHit', 'Cache hit')}
            value={`${totals.cacheHitPercent}%`}
          />
          <Metric
            label={t('components.native-chat.contextUsage.inspector.output', 'Output')}
            value={formatInspectorTokens(totals.outputTokens, locale)}
          />
          <Metric
            label={t('components.native-chat.contextUsage.inspector.reasoning', 'Reasoning')}
            value={formatInspectorTokens(totals.reasoningTokens, locale)}
          />
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-3 py-3 scrollbar-sleek">
          <p className="mb-2 text-2xs text-muted-foreground">
            {t(
              'components.native-chat.contextUsage.inspector.sessionStarts',
              'Session starts here'
            )}
          </p>
          {report.turns.length === 0 ? (
            <p className="py-4 text-center text-2xs text-muted-foreground">
              {t(
                'components.native-chat.contextUsage.inspector.emptyRequests',
                'No recorded requests for this session yet.'
              )}
            </p>
          ) : null}
          {report.turns.map((turn) => {
            const open = expandedTurn === turn.turnIndex
            return (
              <section key={turn.turnIndex} data-request-turn={turn.turnIndex} className="mb-3">
                <button
                  type="button"
                  className="flex w-full items-baseline justify-between gap-3 py-1 text-left"
                  aria-expanded={open}
                  onClick={() => setOpenTurn(open ? -1 : turn.turnIndex)}
                >
                  <span className="min-w-0 truncate font-medium">
                    {t(
                      'components.native-chat.contextUsage.inspector.turnTitle',
                      'Turn {{index}} You: {{preview}}',
                      {
                        index: String(turn.turnIndex),
                        preview: turn.userPreview || '…'
                      }
                    )}
                  </span>
                  <span className="shrink-0 text-2xs text-muted-foreground">
                    {t(
                      'components.native-chat.contextUsage.inspector.turnMeta',
                      '{{count}} requests · {{duration}}',
                      {
                        count: turn.requestCount,
                        duration: formatInspectorDuration(turn.durationMs, locale)
                      }
                    )}
                    {open ? ' ⌄' : ' ›'}
                  </span>
                </button>
                {open ? (
                  <div>
                    <div className="grid grid-cols-[1.85fr_0.65fr_0.6fr_0.55fr_0.65fr] gap-1 px-1 py-1 text-2xs text-muted-foreground">
                      <span>
                        {t(
                          'components.native-chat.contextUsage.inspector.requestsShort',
                          'Requests'
                        )}
                      </span>
                      <span>
                        {t('components.native-chat.contextUsage.inspector.input', 'Input')}
                      </span>
                      <span>
                        {t('components.native-chat.contextUsage.inspector.output', 'Output')}
                      </span>
                      <span>
                        {t('components.native-chat.contextUsage.inspector.cache', 'Cache')}
                      </span>
                      <span>
                        {t('components.native-chat.contextUsage.inspector.duration', 'Time')}
                      </span>
                    </div>
                    {turn.requests.map((request) => (
                      <RequestRow
                        key={request.id}
                        request={request}
                        open={openRequest === request.id}
                        onToggle={() =>
                          setOpenRequest(openRequest === request.id ? null : request.id)
                        }
                      />
                    ))}
                  </div>
                ) : null}
              </section>
            )
          })}
        </div>
      </aside>
    </div>
  )
}

function Metric({ label, value }: { label: string; value: string }): React.JSX.Element {
  return (
    <div>
      <div className="text-2xs text-muted-foreground">{label}</div>
      <div className="font-semibold tabular-nums">{value}</div>
    </div>
  )
}

function RequestRow({
  request,
  open,
  onToggle
}: {
  request: SessionRequestEntry
  open: boolean
  onToggle: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const locale = useIntlLocale()
  const tone = cacheHitTone(request.cacheHitPercent)
  const replyLabel = t('components.native-chat.contextUsage.inspector.reply', 'Reply')
  return (
    <div data-request-row={request.id} className="border-t border-border/70">
      <button
        type="button"
        className="grid w-full grid-cols-[1.85fr_0.65fr_0.6fr_0.55fr_0.65fr] items-center gap-1 px-1 py-1.5 text-left"
        aria-expanded={open}
        onClick={onToggle}
      >
        <span className="inline-flex min-w-0 items-center gap-1 truncate">
          <span className="text-muted-foreground">{open ? '⌄' : '›'}</span>
          <span className="tabular-nums">{request.timeLabel}</span>
          <ToolKindIcon kind={request.tools[0]?.kind ?? 'reply'} />
          <span className="truncate text-muted-foreground">
            {summarizeRequestTools(request.tools, replyLabel)}
          </span>
        </span>
        <span className="tabular-nums">{formatInspectorTokens(request.inputTokens, locale)}</span>
        <span className="tabular-nums">{formatInspectorTokens(request.outputTokens, locale)}</span>
        <span data-cache-tone={tone} className={cn('font-medium tabular-nums', TONE_CLASS[tone])}>
          {request.cacheHitPercent}%
        </span>
        <span className="tabular-nums">{formatInspectorDuration(request.durationMs, locale)}</span>
      </button>
      {open ? (
        <div
          className="mb-1 ml-4 space-y-0.5 text-2xs text-muted-foreground"
          data-request-detail={request.id}
        >
          {request.detail.tools.map((tool, index) => (
            <div key={`${request.id}-${index}-${tool.name}`}>{tool.name}</div>
          ))}
          <div className="tabular-nums">
            {t('components.native-chat.contextUsage.inspector.cacheRead', 'Cache read')}{' '}
            {formatInspectorTokens(request.detail.cacheReadTokens, locale)}
            {' · '}
            {t('components.native-chat.contextUsage.inspector.cacheWrite', 'Cache write')}{' '}
            {formatInspectorTokens(request.detail.cacheWriteTokens, locale)}
          </div>
        </div>
      ) : null}
    </div>
  )
}

function ToolKindIcon({ kind }: { kind: string }): React.JSX.Element {
  const props = { className: 'size-3 shrink-0 text-muted-foreground', 'aria-hidden': true as const }
  if (kind === 'search') {
    return <Search {...props} />
  }
  if (kind === 'terminal') {
    return <Terminal {...props} />
  }
  if (kind === 'tool') {
    return <Wrench {...props} />
  }
  return <MessageSquare {...props} />
}
