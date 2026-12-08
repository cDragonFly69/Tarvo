import { useMemo, useRef, useState } from 'react'
import { useTranslate } from '@/i18n/use-translate'
import { useAppStore } from '@/store'
import { useUsageObservation } from '@/store/slices/usage/use-usage-observation'
import { getClaudeDailyTotal } from '@/components/stats/usage-overview-daily-series'
import type { AgentType } from '../../../../../shared/agent-status/contracts/agent-status-types'
import { resolveMascotFamily } from './NativeChatAgentPixelMascot'

export type DailyHeatmapPoint = {
  day: string
  tokens: number
}

const HEATMAP_WEEKS = 36
const HEATMAP_DAYS = HEATMAP_WEEKS * 7

type HeatmapLevel = 0 | 1 | 2 | 3 | 4

type HeatmapCell = {
  day: string
  tokens: number
  level: HeatmapLevel
  col: number
  isToday: boolean
}

function formatLocalDay(date: Date): string {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

function formatCompactTokens(tokens: number): string {
  if (tokens >= 1_000_000) {
    return `${(tokens / 1_000_000).toFixed(1)}M`
  }
  if (tokens >= 1_000) {
    return `${Math.round(tokens / 1_000)}K`
  }
  return String(tokens)
}

function buildHeatmapCells(
  points: readonly DailyHeatmapPoint[],
  anchorDate = new Date()
): {
  cells: HeatmapCell[]
  activeDays: number
  todayTokens: number
} {
  const byDay = new Map<string, number>()
  for (const point of points) {
    if (point.tokens > 0) {
      byDay.set(point.day, (byDay.get(point.day) ?? 0) + point.tokens)
    }
  }
  const end = new Date(anchorDate)
  end.setHours(0, 0, 0, 0)
  const raw: DailyHeatmapPoint[] = []
  let maxTokens = 0
  let activeDays = 0
  for (let offset = HEATMAP_DAYS - 1; offset >= 0; offset--) {
    const date = new Date(end)
    date.setDate(end.getDate() - offset)
    const day = formatLocalDay(date)
    const tokens = byDay.get(day) ?? 0
    if (tokens > 0) {
      activeDays++
      if (tokens > maxTokens) {
        maxTokens = tokens
      }
    }
    raw.push({ day, tokens })
  }
  const todayTokens = raw.at(-1)?.tokens ?? 0
  const cells = raw.map(({ day, tokens }, index) => {
    const col = Math.floor(index / 7)
    const isToday = index === raw.length - 1
    if (tokens <= 0 || maxTokens <= 0) {
      return { day, tokens, level: 0 as const, col, isToday }
    }
    const ratio = tokens / maxTokens
    const level: HeatmapLevel = ratio >= 0.75 ? 4 : ratio >= 0.45 ? 3 : ratio >= 0.2 ? 2 : 1
    return { day, tokens, level, col, isToday }
  })
  return { cells, activeDays, todayTokens }
}

/** Collects combined daily token activity across all observed usage providers in the store. */
export function useNativeChatDailyHeatmapPoints(): readonly DailyHeatmapPoint[] {
  const claudeDaily = useAppStore((state) => state.claudeUsageDaily)
  const codexDaily = useAppStore((state) => state.codexUsageDaily)
  const openCodeDaily = useAppStore((state) => state.openCodeUsageDaily)
  const museDaily = useAppStore((state) => state.museUsageDaily)
  const antigravityDaily = useAppStore((state) => state.antigravityUsageDaily)
  const observeClaudeUsage = useAppStore((state) => state.observeClaudeUsage)
  const observeCodexUsage = useAppStore((state) => state.observeCodexUsage)
  const observeOpenCodeUsage = useAppStore((state) => state.observeOpenCodeUsage)
  const observeAntigravityUsage = useAppStore((state) => state.observeAntigravityUsage)

  useUsageObservation(observeClaudeUsage)
  useUsageObservation(observeCodexUsage)
  useUsageObservation(observeOpenCodeUsage)
  useUsageObservation(observeAntigravityUsage)

  return useMemo(() => {
    const totals = new Map<string, number>()
    const add = (day: string, tokens: number) => {
      if (tokens > 0) {
        totals.set(day, (totals.get(day) ?? 0) + tokens)
      }
    }
    for (const row of claudeDaily) {
      add(row.day, getClaudeDailyTotal(row))
    }
    for (const row of codexDaily) {
      add(row.day, row.totalTokens)
    }
    for (const row of openCodeDaily) {
      add(row.day, row.totalTokens)
    }
    for (const row of museDaily) {
      add(row.day, row.totalTokens)
    }
    for (const row of antigravityDaily) {
      add(row.day, row.totalTokens)
    }
    return [...totals.entries()].map(([day, tokens]) => ({ day, tokens }))
  }, [claudeDaily, codexDaily, openCodeDaily, museDaily, antigravityDaily])
}

export function NativeChatDailyHeatmap({
  points,
  agent,
  anchorDate
}: {
  points: readonly DailyHeatmapPoint[]
  agent?: AgentType | null
  anchorDate?: Date
}): React.JSX.Element {
  const t = useTranslate()
  const family = resolveMascotFamily(agent)
  const cardRef = useRef<HTMLDivElement>(null)
  const [hoveredCell, setHoveredCell] = useState<HeatmapCell | null>(null)
  const [selectedCell, setSelectedCell] = useState<HeatmapCell | null>(null)
  const [highlightLevel, setHighlightLevel] = useState<HeatmapLevel | null>(null)

  const { cells, activeDays, todayTokens } = useMemo(
    () => buildHeatmapCells(points, anchorDate),
    [points, anchorDate]
  )

  const activeCell = hoveredCell ?? selectedCell

  const handlePointerMove = (event: React.MouseEvent<HTMLDivElement>) => {
    const el = cardRef.current
    if (!el) {
      return
    }
    const rect = el.getBoundingClientRect()
    el.style.setProperty('--hm-x', `${event.clientX - rect.left}px`)
    el.style.setProperty('--hm-y', `${event.clientY - rect.top}px`)
  }

  return (
    <div
      ref={cardRef}
      data-empty-daily-heatmap=""
      data-heatmap-agent={family}
      data-filtering-level={highlightLevel !== null ? String(highlightLevel) : undefined}
      onMouseMove={handlePointerMove}
      onMouseLeave={() => {
        setHoveredCell(null)
        setHighlightLevel(null)
      }}
      className="native-chat-empty-heatmap relative w-full overflow-hidden rounded-xl px-3.5 py-2.5 text-left"
    >
      <div aria-hidden="true" className="native-chat-heatmap-spotlight" />
      <div className="relative z-10 mb-2 flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2 text-2xs">
          <span className="font-medium text-foreground">
            {t('components.native-chat.state.empty.heatmap.title', 'Daily activity')}
          </span>
          {activeCell ? (
            <span
              data-heatmap-readout=""
              className="native-chat-heatmap-readout inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 font-mono text-3xs text-foreground"
            >
              <span
                className="native-chat-heatmap-legend-dot"
                data-level={activeCell.level}
                aria-hidden="true"
              />
              <span>{activeCell.day}</span>
              <span className="text-muted-foreground">·</span>
              <span>
                {activeCell.tokens > 0 ? `${formatCompactTokens(activeCell.tokens)} tok` : '0 tok'}
              </span>
            </span>
          ) : (
            <span className="text-muted-foreground">
              {activeDays > 0
                ? t(
                    'components.native-chat.state.empty.heatmap.summary',
                    '{{days}} active days · Today {{today}} tok',
                    {
                      days: activeDays,
                      today: formatCompactTokens(todayTokens)
                    }
                  )
                : t(
                    'components.native-chat.state.empty.heatmap.noActivity',
                    'No recorded activity yet'
                  )}
            </span>
          )}
        </div>
        <div
          className="flex shrink-0 items-center gap-1 text-3xs text-muted-foreground"
          onMouseLeave={() => setHighlightLevel(null)}
        >
          <span>{t('components.native-chat.state.empty.heatmap.less', 'Less')}</span>
          {([0, 1, 2, 3, 4] as const).map((level) => (
            <button
              key={level}
              type="button"
              aria-label={`${t('components.native-chat.state.empty.heatmap.title', 'Daily activity')} ${level}`}
              className="native-chat-heatmap-legend-btn"
              data-level={level}
              data-active={highlightLevel === level ? 'true' : undefined}
              onMouseEnter={() => setHighlightLevel(level)}
              onFocus={() => setHighlightLevel(level)}
              onBlur={() => setHighlightLevel(null)}
              onClick={() => setHighlightLevel((prev) => (prev === level ? null : level))}
            />
          ))}
          <span>{t('components.native-chat.state.empty.heatmap.more', 'More')}</span>
        </div>
      </div>
      <div
        className="native-chat-heatmap-grid relative z-10"
        role="group"
        aria-label={t('components.native-chat.state.empty.heatmap.title', 'Daily activity')}
      >
        {cells.map((cell) => {
          const isSelected = selectedCell?.day === cell.day
          const isDimmed = highlightLevel !== null && cell.level !== highlightLevel
          const isMatched = highlightLevel !== null && cell.level === highlightLevel
          return (
            <button
              key={cell.day}
              type="button"
              data-heatmap-cell={cell.day}
              data-level={cell.level}
              data-today={cell.isToday && cell.tokens > 0 ? 'true' : undefined}
              data-selected={isSelected ? 'true' : undefined}
              data-dimmed={isDimmed ? 'true' : undefined}
              data-matched={isMatched ? 'true' : undefined}
              style={{ '--hm-col': cell.col } as React.CSSProperties}
              aria-label={
                cell.tokens > 0
                  ? `${cell.day} · ${formatCompactTokens(cell.tokens)} tok`
                  : `${cell.day} · 0 tok`
              }
              onMouseEnter={() => setHoveredCell(cell)}
              onFocus={() => setHoveredCell(cell)}
              onBlur={() => setHoveredCell(null)}
              onClick={() => setSelectedCell((prev) => (prev?.day === cell.day ? null : cell))}
              className="native-chat-heatmap-cell focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            />
          )
        })}
      </div>
    </div>
  )
}
