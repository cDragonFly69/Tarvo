import { useState } from 'react'
import { ChevronRight, X } from 'lucide-react'
import {
  contextUsageRingReadout,
  keyContextUsageRows,
  type NativeChatContextUsageSummary
} from '../../../../../shared/native-chat/native-chat-context-usage-summary'
import { useIntlLocale, useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import {
  formatInspectorShare,
  formatInspectorTokens
} from '../../../../../shared/session-inspector/session-inspector-format'
import type { SessionInspectorReport } from '../../../../../shared/session-inspector/session-inspector-types'

const SEGMENT_COLOR: Record<string, string> = {
  messages: '#5b8def',
  memory_files: '#e07a4c',
  system_tools: '#4caf7d',
  mcp_tools: '#e2b340',
  system_prompt: '#8b93a7',
  skills: '#b7b0c9',
  subagents: '#c5cad6'
}

const EXPANDABLE = new Set(['memory_files', 'mcp_tools', 'skills'])

export function ContextBreakdownCard({
  usage,
  report,
  model,
  failed,
  onClose,
  onOpenRequests
}: {
  usage: NativeChatContextUsageSummary
  report: SessionInspectorReport
  model?: string
  failed?: boolean
  onClose: () => void
  onOpenRequests: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const locale = useIntlLocale()
  const [activeKey, setActiveKey] = useState<string | null>(null)
  const [openKey, setOpenKey] = useState<string | null>(null)
  const { filled, critical } = contextUsageRingReadout(usage)
  const { contextBreakdown } = report
  const hasRequests = report.turns.some((turn) => turn.requests.length > 0)
  const modelLabel = model || (hasRequests ? contextBreakdown.modelLabel : undefined)
  const segments =
    hasRequests &&
    usage.rows.length === 0 &&
    contextBreakdown.contextWindowTokens === usage.windowTokens &&
    contextBreakdown.segments.reduce((sum, segment) => sum + segment.tokens, 0) === usage.usedTokens
      ? contextBreakdown.segments.filter((segment) => segment.tokens > 0)
      : []
  const barDenominator = Math.max(usage.windowTokens, usage.usedTokens)
  return (
    <div
      data-context-breakdown=""
      className="w-88 max-h-(--radix-popover-content-available-height) max-w-[calc(100vw-2rem)] overflow-y-auto pb-2 text-xs text-foreground scrollbar-sleek"
    >
      <div className="flex items-center justify-between gap-3 px-3 pt-2.5">
        <h2 className="shrink-0 text-sm font-medium">
          {t('components.native-chat.contextUsage.inspector.title', 'Context')}
        </h2>
        <div className="flex min-w-0 items-center gap-1.5">
          {modelLabel && (
            <span className="truncate text-muted-foreground" title={modelLabel}>
              {modelLabel}
            </span>
          )}
          <button
            type="button"
            className="flex size-6 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-accent"
            aria-label={t('components.native-chat.contextUsage.inspector.close', 'Close')}
            onClick={onClose}
          >
            <X className="size-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>
      <div className="mx-3 mt-2 flex flex-wrap items-baseline justify-between gap-1 tabular-nums">
        <span className="text-muted-foreground">
          <span className="font-medium text-foreground">
            {usage.usedTokens.toLocaleString(locale)}
          </span>
          {' / '}
          {usage.windowTokens.toLocaleString(locale)}{' '}
          {t('components.native-chat.contextUsage.inspector.tokens', 'tokens')}
        </span>
        <span className={cn('font-medium', critical && 'text-destructive')}>
          {usage.estimated ? '≈' : ''}
          {usage.percentage}%
        </span>
      </div>
      <div
        data-context-progress-track=""
        className="mx-3 my-2 flex h-1.5 overflow-hidden rounded-full bg-muted"
      >
        {segments.length === 0 && (
          <div
            className={critical ? 'bg-destructive' : 'bg-chart-2'}
            style={{ width: `${filled}%` }}
          />
        )}
        {segments.map((segment) => {
          const widthPercent =
            barDenominator > 0 && segment.tokens > 0 ? (segment.tokens / barDenominator) * 100 : 0
          return (
            <button
              key={segment.key}
              type="button"
              aria-label={segment.label}
              data-segment={segment.key}
              className={cn(
                'h-full min-w-0 shrink-0',
                activeKey === segment.key && 'outline outline-1 outline-foreground'
              )}
              style={{
                width: `${widthPercent}%`,
                background: SEGMENT_COLOR[segment.key] ?? '#c5cad6'
              }}
              onMouseEnter={() => setActiveKey(segment.key)}
              onMouseLeave={() => setActiveKey(null)}
              onClick={() => setActiveKey(segment.key)}
            />
          )
        })}
      </div>
      <p className="mx-3 mb-1 leading-5 text-muted-foreground">
        {usage.estimated
          ? t('components.native-chat.contextUsage.estimate', 'Estimated from the last request.')
          : t(
              'components.native-chat.contextUsage.current',
              'Space used in the current context window.'
            )}
      </p>
      {usage.rows.length > 0 && (
        <dl className="mx-3 mt-2 grid grid-cols-[1fr_auto] gap-2 border-t border-border pt-2 tabular-nums">
          {keyContextUsageRows(usage.rows).map(({ key, row }) => (
            <div key={key} className="contents">
              <dt className="min-w-0 break-words">
                {row.name}
                {row.deferred && (
                  <span className="ml-1 text-muted-foreground">
                    {t('components.native-chat.contextUsage.deferred', '(deferred, excluded)')}
                  </span>
                )}
              </dt>
              <dd className="text-right">{row.tokens.toLocaleString(locale)}</dd>
            </div>
          ))}
        </dl>
      )}
      {segments.length > 0 && (
        <p className="mx-3 mt-2 text-muted-foreground">
          {t(
            'components.native-chat.contextUsage.segmentEstimate',
            'Estimated breakdown from the request log'
          )}
        </p>
      )}
      <ul className="px-1.5">
        {segments.map((segment) => {
          const items = segment.items ?? []
          const expandable = EXPANDABLE.has(segment.key) && items.length > 0
          const open = openKey === segment.key
          return (
            <li
              key={segment.key}
              data-context-row={segment.key}
              data-active={activeKey === segment.key || undefined}
            >
              <button
                type="button"
                className={cn(
                  'flex w-full items-center gap-2 rounded-md px-1.5 py-1 text-left',
                  activeKey === segment.key && 'bg-accent'
                )}
                onMouseEnter={() => setActiveKey(segment.key)}
                onClick={() => {
                  setActiveKey(segment.key)
                  if (expandable) {
                    setOpenKey(open ? null : segment.key)
                  }
                }}
              >
                <span
                  className="size-1.5 shrink-0 rounded-full"
                  style={{ background: SEGMENT_COLOR[segment.key] }}
                />
                <span className="min-w-0 flex-1 truncate">
                  {segment.label}
                  {expandable ? (
                    <span className="ml-1 text-muted-foreground">{open ? '⌃' : '⌄'}</span>
                  ) : null}
                </span>
                <span className="w-10 shrink-0 text-right text-muted-foreground tabular-nums">
                  {formatInspectorShare(segment.tokens, segment.percent)}
                </span>
                <span className="w-14 shrink-0 text-right tabular-nums">
                  {formatInspectorTokens(segment.tokens, locale)}
                </span>
              </button>
              {open ? (
                <ul className="mb-1 ml-5 space-y-0.5 text-2xs text-muted-foreground">
                  {items.map((item) => (
                    <li
                      key={item.name}
                      className="flex justify-between gap-3 pr-1.5"
                      data-context-item={item.name}
                    >
                      <span className="min-w-0 truncate">{item.name}</span>
                      <span className="tabular-nums">
                        {formatInspectorTokens(item.tokens, locale)}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : null}
            </li>
          )
        })}
      </ul>
      {failed && (
        <p role="status" className="mx-3 mt-1 text-destructive">
          {t('components.native-chat.contextUsage.failed', 'Could not load request details.')}
        </p>
      )}
      {hasRequests && (
        <button
          type="button"
          data-open-request-inspector=""
          className="mt-1 flex w-full items-center justify-between border-t border-border px-3 py-2 text-left hover:bg-accent"
          onClick={onOpenRequests}
        >
          <span className="inline-flex items-center gap-2">
            {t('components.native-chat.contextUsage.inspector.perRequest', 'Per request')}
          </span>
          <ChevronRight className="size-3.5" aria-hidden="true" />
        </button>
      )}
    </div>
  )
}
