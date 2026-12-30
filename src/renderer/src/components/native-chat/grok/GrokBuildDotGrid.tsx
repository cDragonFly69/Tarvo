import { useSyncExternalStore, type CSSProperties } from 'react'
import { handleDotWaveAnimationStart } from '@/components/ui/shared-animation-clock'
import { observeOffscreenAnimation } from '@/lib/window-activity/offscreen-animation-pause'
import {
  getWindowParkVisible,
  subscribeWindowParkVisibility
} from '@/lib/window-activity/window-park-visibility'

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
