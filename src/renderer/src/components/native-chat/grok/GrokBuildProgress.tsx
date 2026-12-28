import { useContext, useSyncExternalStore, type CSSProperties } from 'react'
import { handleDotWaveAnimationStart } from '@/components/ui/shared-animation-clock'
import { useIntlLocale } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import { observeOffscreenAnimation } from '@/lib/window-activity/offscreen-animation-pause'
import {
  getWindowParkVisible,
  subscribeWindowParkVisibility
} from '@/lib/window-activity/window-park-visibility'
import { AgentCompactingGlyph } from '../messages/reasoning/AgentCompactingGlyph'
import { ThinkingVisibleContext } from '../messages/reasoning/NativeChatThinkingGlyph'
import { formatGrokBuildDuration } from './grok-build-duration'

// Same diagonal wave as the worker chip, built once so a ticking clock allocates nothing.
const DOT_GRID_CELLS: readonly CSSProperties[] = Array.from({ length: 9 }, (_, index) => ({
  animationDelay: `${((1600 * (Math.floor(index / 3) + (index % 3))) / 7.5).toFixed(1)}ms`
}))

/** 3×3 breathing dots. The wave is a compositor opacity animation and holds still offscreen or hidden. */
export function GrokBuildDotGrid(): React.JSX.Element {
  const visible = useSyncExternalStore(
    subscribeWindowParkVisibility,
    getWindowParkVisible,
    getWindowParkVisible
  )
  return (
    <span
      ref={observeOffscreenAnimation}
      onAnimationStart={handleDotWaveAnimationStart}
      aria-hidden="true"
      data-grok-build-dot-grid=""
      data-window-hidden={visible ? undefined : ''}
      className="grok-build-dot-grid inline-grid shrink-0 grid-cols-3 gap-[2px] text-chat-foreground-faint"
    >
      {DOT_GRID_CELLS.map((style, index) => (
        <span key={index} style={style} className="block size-[2.5px] rounded-full bg-current" />
      ))}
    </span>
  )
}

/** Live Grok progress: dot grid (or bespoke compacting glyph), shimmering action, and a one-second clock. Settled rows stay still. */
export function GrokBuildProgress({
  live,
  compacting = false,
  label,
  seconds
}: {
  live: boolean
  compacting?: boolean
  label: string
  seconds: number | null
}): React.JSX.Element {
  const locale = useIntlLocale()
  const visible = useContext(ThinkingVisibleContext)
  const duration = seconds == null ? null : formatGrokBuildDuration(seconds, locale)
  return (
    <span
      data-grok-build-progress=""
      data-grok-build-progress-state={live ? 'live' : 'settled'}
      className="inline-flex min-w-0 max-w-full items-center gap-2 align-bottom"
    >
      {live ? (
        compacting ? (
          <AgentCompactingGlyph agentStyle="grok" visible={visible} />
        ) : (
          <GrokBuildDotGrid />
        )
      ) : null}
      <span
        className={cn('min-w-0 truncate', live && 'relative')}
        data-task-working-shimmer={live ? '' : undefined}
      >
        {label}
      </span>
      {duration ? (
        <span
          data-grok-build-elapsed=""
          className="shrink-0 font-normal text-chat-time tabular-nums"
        >
          {' '}
          · {duration}
        </span>
      ) : null}
    </span>
  )
}
