import { useState } from 'react'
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
  report,
  onClose,
  onOpenRequests
}: {
  report: SessionInspectorReport
  onClose: () => void
  onOpenRequests: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const locale = useIntlLocale()
  const [activeKey, setActiveKey] = useState<string | null>(null)
  const [openKey, setOpenKey] = useState<string | null>(null)
  const segments = report.contextBreakdown.segments
  const used = segments.reduce((sum, segment) => sum + segment.tokens, 0)
  const windowTokens = report.contextBreakdown.contextWindowTokens
  const barDenominator = windowTokens > 0 ? Math.max(windowTokens, used) : used
  const modelLabel =
    report.contextBreakdown.modelLabel && report.contextBreakdown.modelLabel !== '当前模型'
      ? report.contextBreakdown.modelLabel
      : t('components.native-chat.contextUsage.inspector.currentModel', 'Current model')
  return (
    <div data-context-breakdown="" className="w-[340px] text-xs text-foreground">
      <div className="flex items-center justify-between gap-3 px-3 pt-2.5">
        <h2 className="text-sm font-medium">
          {t('components.native-chat.contextUsage.inspector.title', 'Context')}
        </h2>
        <div className="flex items-center gap-1.5">
          <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-2xs text-foreground">
            <span aria-hidden="true" className="text-sky-500">
              ✦
            </span>
            {modelLabel}
          </span>
          <button
            type="button"
            className="flex size-6 items-center justify-center rounded-md text-base leading-none text-muted-foreground hover:bg-accent"
            aria-label={t('components.native-chat.contextUsage.inspector.close', 'Close')}
            onClick={onClose}
          >
            ×
          </button>
        </div>
      </div>
      <div
        data-context-progress-track=""
        className="mx-3 mt-3 flex h-2 overflow-hidden rounded-full bg-muted"
      >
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
      <ul className="mt-2 px-1.5 pb-1">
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
      <div className="mx-3 border-t border-border pt-2">
        <Rollup
          label={t('components.native-chat.contextUsage.inspector.session', 'This session')}
          total={report.sessionTotals.totalTokens}
          input={report.sessionTotals.inputTokens}
          output={report.sessionTotals.outputTokens}
          cache={report.sessionTotals.cacheHitPercent}
        />
        <Rollup
          label={t('components.native-chat.contextUsage.inspector.lastRequest', 'Last request')}
          total={report.lastRequest.totalTokens}
          input={report.lastRequest.inputTokens}
          output={report.lastRequest.outputTokens}
          cache={report.lastRequest.cacheHitPercent}
        />
      </div>
      <button
        type="button"
        data-open-request-inspector=""
        className="mt-1 flex w-full items-center justify-between border-t border-border px-3 py-2 text-left hover:bg-accent"
        onClick={onOpenRequests}
      >
        <span className="inline-flex items-center gap-2">
          <span aria-hidden="true">∿</span>
          {t('components.native-chat.contextUsage.inspector.perRequest', 'Per request')}
        </span>
        <span aria-hidden="true">›</span>
      </button>
    </div>
  )
}

function Rollup({
  label,
  total,
  input,
  output,
  cache
}: {
  label: string
  total: number
  input: number
  output: number
  cache: number
}): React.JSX.Element {
  const t = useTranslate()
  const locale = useIntlLocale()
  return (
    <div className="grid grid-cols-[auto_1fr] gap-x-3 py-1">
      <span className="text-muted-foreground">{label}</span>
      <span className="text-right tabular-nums">
        {formatInspectorTokens(total, locale)}{' '}
        {t('components.native-chat.contextUsage.inspector.tokens', 'tokens')}
      </span>
      <span />
      <span className="text-right text-2xs text-muted-foreground tabular-nums">
        {t('components.native-chat.contextUsage.inspector.input', 'Input')}{' '}
        {formatInspectorTokens(input, locale)}
        {' · '}
        {t('components.native-chat.contextUsage.inspector.output', 'Output')}{' '}
        {formatInspectorTokens(output, locale)}
        {' · '}
        {t('components.native-chat.contextUsage.inspector.cacheHit', 'Cache hit')} {cache}%
      </span>
    </div>
  )
}
