import { useEffect, useId, useRef, useState } from 'react'
import { CircleHelp, Info } from 'lucide-react'
import * as SliderPrimitive from 'radix-ui/slider'
import { cn } from '@/lib/class-names'
import { EffortSliderLevelName } from './effort-slider-level-name'
import { resolveEffortTier } from './effort-tier'
import { useEffortSliderMotion } from './use-effort-slider-motion'
import styles from './effort-slider.module.css'
import { EFFORT_SLIDER_THUMB_WIDTH as THUMB_WIDTH } from './effort-slider-trail'
import {
  formatEffortSliderLevelLabel,
  resolveEffortSliderSelection
} from './effort-slider-selection'

type EffortSliderLevel = { value: string; label: string; shortLabel?: string }
type EffortSliderCopy = { faster: string; smarter: string; help: string; note: string }
type PendingCommit = { index: number; fromValue: string | undefined; sawDisabled: boolean }
const TRACK_PAD = THUMB_WIDTH / 2
const PENDING_REJECT_MS = 180
const PENDING_TIMEOUT_MS = 5000
const defaultCopy: EffortSliderCopy = {
  faster: 'Faster',
  smarter: 'Smarter',
  help: 'About effort',
  note: 'Higher effort gives the model more time to reason before answering.'
}
function stopOffset(index: number, max: number): string {
  return `calc(${TRACK_PAD}px + (100% - ${THUMB_WIDTH}px) * ${index / max})`
}

export function EffortSlider({
  levels,
  value,
  label,
  headingStart,
  fastActive = false,
  disabled = false,
  disabledReason,
  copy = defaultCopy,
  layout = 'card',
  onValueChange
}: {
  levels: readonly EffortSliderLevel[]
  value: string | undefined
  label: string
  headingStart?: React.ReactNode
  fastActive?: boolean
  disabled?: boolean
  disabledReason?: string
  copy?: EffortSliderCopy
  layout?: 'card' | 'embedded'
  onValueChange: (value: string) => void
}) {
  const [preview, setPreview] = useState<number | null>(null)
  const [pendingCommit, setPendingCommit] = useState<PendingCommit | null>(null)
  const [noteOpen, setNoteOpen] = useState(false)
  const dragging = useRef(false)
  const dragMoved = useRef(false)
  const startX = useRef(0)
  const activePointer = useRef<number | null>(null)
  const latestPreview = useRef<number | null>(null)
  const cancelled = useRef(false)
  const thumb = useRef<HTMLSpanElement>(null)
  const track = useRef<HTMLSpanElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const effects = useRef<HTMLCanvasElement>(null)
  const knob = useRef<HTMLSpanElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const noteId = useId()
  const reasonId = useId()
  const { confirmed, shownValue } = resolveEffortSliderSelection(levels, value)
  const locked = disabled || levels.length < 2
  if (pendingCommit && value !== pendingCommit.fromValue) {
    setPendingCommit(null)
  } else if (pendingCommit && disabled && !pendingCommit.sawDisabled) {
    setPendingCommit({ ...pendingCommit, sawDisabled: true })
  }
  if (locked && preview !== null) {
    setPreview(null)
  }
  useEffect(() => {
    if (locked) {
      latestPreview.current = null
    }
  }, [locked])
  useEffect(() => {
    if (!pendingCommit) {
      return
    }
    if (pendingCommit.sawDisabled && !disabled) {
      setPendingCommit(null)
      return
    }
    const timeout = window.setTimeout(
      () => setPendingCommit(null),
      disabled ? PENDING_TIMEOUT_MS : PENDING_REJECT_MS
    )
    return () => window.clearTimeout(timeout)
  }, [pendingCommit, disabled])
  const active = preview ?? (pendingCommit !== null ? pendingCommit.index : confirmed)
  const current = levels[active]
  const activeLabel = current ? formatEffortSliderLevelLabel(current, shownValue) : shownValue
  const tier = resolveEffortTier(current?.value, active, levels.length)
  const lit =
    active === levels.length - 1 &&
    levels.length > 1 &&
    current?.value !== 'default' &&
    tier !== 'off'
  const overdrive = fastActive && lit
  const captionIndex = levels.findIndex((level) => level.value === 'default')
  // An unlisted value must still allow committing the first real stop.
  const min = confirmed === -1 && !locked ? -1 : 0
  const max = Math.max(1, levels.length - 1)
  const extended = min < 0
  const motion = useEffortSliderMotion({
    panel,
    track,
    canvas,
    effects,
    knob,
    index: active,
    max,
    ultracode: lit,
    disabled: locked && pendingCommit === null
  })

  function resetDragState(): void {
    dragging.current = false
    dragMoved.current = false
    activePointer.current = null
    latestPreview.current = null
    setPreview(null)
  }
  function cancelDrag(): void {
    resetDragState()
    motion.end(Math.max(0, pendingCommit?.index ?? confirmed) / max)
  }
  function commit(index: number): void {
    const valid = !cancelled.current && !locked && Boolean(levels[index]) && index !== confirmed
    resetDragState()
    if (valid) {
      setPendingCommit({ index, fromValue: value, sawDisabled: false })
      motion.end(index / max)
      onValueChange(levels[index].value)
      return
    }
    motion.end(Math.max(0, confirmed) / max)
  }
  function updateFromPointer(clientX: number, first: boolean): number | null {
    const ratio = motion.move(clientX, first)
    if (ratio === null) {
      return null
    }
    const nearest = Math.min(levels.length - 1, Math.max(0, Math.round(ratio * max)))
    latestPreview.current = nearest
    setPreview(nearest)
    return nearest
  }

  return (
    <div
      ref={panel}
      data-slot="effort-slider"
      data-layout={layout}
      data-overdrive={overdrive || undefined}
      data-disabled={(locked && pendingCommit === null) || undefined}
      className={cn(
        styles.root,
        'model-picker-reference grid max-w-full min-w-0 gap-2.5',
        layout === 'card'
          ? 'w-62 rounded-xl border border-border bg-card px-3 pt-3 pb-2.5 text-card-foreground'
          : 'w-full text-popover-foreground'
      )}
    >
      <div data-effort-heading className="flex min-h-5 min-w-0 items-center gap-1.5">
        {headingStart}
        <span
          className={cn(
            'shrink-0',
            layout === 'embedded'
              ? 'text-xs font-medium text-muted-foreground'
              : 'text-muted-foreground'
          )}
        >
          {label}
        </span>
        <EffortSliderLevelName index={active} text={activeLabel} tier={tier} ultracode={lit} />
        <button
          type="button"
          aria-label={copy.help}
          aria-expanded={noteOpen}
          aria-controls={noteId}
          disabled={locked}
          onClick={() => setNoteOpen((open) => !open)}
          className={cn(
            'ml-auto grid size-4.5 shrink-0 place-items-center rounded-md text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none aria-expanded:bg-accent pointer-coarse:size-11',
            layout !== 'embedded' && 'size-5.5'
          )}
        >
          {layout === 'embedded' ? (
            <Info aria-hidden="true" className="size-3.5" strokeWidth={1.6} />
          ) : (
            <CircleHelp aria-hidden="true" className="size-3.5" strokeWidth={1.3} />
          )}
        </button>
      </div>
      <p
        id={noteId}
        data-effort-note
        hidden={!noteOpen}
        className="-mt-1 text-xs leading-normal text-muted-foreground"
      >
        {copy.note}
      </p>
      <div
        data-effort-directions
        aria-hidden="true"
        className="flex justify-between text-xs leading-[inherit] text-muted-foreground"
      >
        <span>{copy.faster}</span>
        <span>{copy.smarter}</span>
      </div>
      <div data-effort-rail className="pointer-coarse:h-11 relative h-6 min-w-0" dir="ltr">
        <SliderPrimitive.Root
          data-slot="slider"
          className="group/effort-track pointer-events-none absolute inset-y-0 flex items-center select-none"
          style={{
            left: extended
              ? `calc(${TRACK_PAD}px - (100% - ${THUMB_WIDTH}px) / ${max})`
              : TRACK_PAD,
            right: TRACK_PAD
          }}
          min={min}
          max={max}
          value={[Math.max(min, active)]}
          disabled={locked}
          onValueChange={([next]) => {
            if (!dragging.current && !locked) {
              commit(next)
            }
          }}
          onKeyDown={(event) => {
            if (!dragging.current) {
              cancelled.current = false
            }
            if (!locked && event.key === 'Home' && extended) {
              event.preventDefault()
              commit(0)
            }
            if (dragging.current && event.key === 'Escape') {
              event.preventDefault()
              event.stopPropagation()
              cancelled.current = true
              cancelDrag()
            }
          }}
        >
          <SliderPrimitive.Track
            ref={track}
            aria-hidden="true"
            data-slot="slider-track"
            data-effort-tier={tier}
            data-ultracode={lit || undefined}
            data-dragging={(preview !== null && !locked) || undefined}
            className={cn(
              styles.track,
              'pointer-events-auto absolute top-1/2 h-6 -translate-y-1/2 touch-none cursor-grab active:cursor-grabbing rounded-full bg-muted group-data-[disabled]/effort-track:pointer-events-none group-has-[[role=slider]:focus-visible]/effort-track:ring-2 group-has-[[role=slider]:focus-visible]/effort-track:ring-ring group-has-[[role=slider]:focus-visible]/effort-track:ring-offset-2 group-has-[[role=slider]:focus-visible]/effort-track:ring-offset-popover'
            )}
            style={{
              left: extended ? `calc(100% / ${max + 1} - ${TRACK_PAD}px)` : -TRACK_PAD,
              right: -TRACK_PAD
            }}
            onPointerDown={(event) => {
              event.stopPropagation()
              if (locked || !event.isPrimary || event.button !== 0) {
                event.preventDefault()
                return
              }
              event.preventDefault()
              dragging.current = true
              dragMoved.current = false
              cancelled.current = false
              startX.current = event.clientX
              activePointer.current = event.pointerId
              event.currentTarget.setPointerCapture(event.pointerId)
              thumb.current?.focus({ preventScroll: true })
              updateFromPointer(event.clientX, true)
            }}
            onPointerMove={(event) => {
              if (!dragging.current || activePointer.current !== event.pointerId || locked) {
                return
              }
              event.stopPropagation()
              if (!dragMoved.current && Math.abs(event.clientX - startX.current) >= 2) {
                dragMoved.current = true
              }
              updateFromPointer(event.clientX, !dragMoved.current)
            }}
            onPointerUp={(event) => {
              if (!dragging.current || activePointer.current !== event.pointerId) {
                return
              }
              event.stopPropagation()
              const target = updateFromPointer(event.clientX, false) ?? latestPreview.current
              if (event.currentTarget.hasPointerCapture(event.pointerId)) {
                event.currentTarget.releasePointerCapture(event.pointerId)
              }
              if (target !== null) {
                commit(target)
              } else {
                cancelDrag()
              }
            }}
            onPointerCancel={(event) => {
              if (!dragging.current || activePointer.current !== event.pointerId) {
                return
              }
              event.stopPropagation()
              cancelled.current = true
              cancelDrag()
            }}
            onLostPointerCapture={() => {
              if (!dragging.current) {
                return
              }
              const target = latestPreview.current
              if (!cancelled.current && target !== null) {
                commit(target)
              } else {
                cancelDrag()
              }
            }}
          >
            <canvas
              ref={canvas}
              className="pointer-events-none absolute inset-0 z-[1] size-full rounded-full"
            />
            {levels.map((level, index) => (
              <span
                key={level.value}
                data-effort-level={level.value}
                data-default={index === captionIndex || undefined}
                data-passed={index <= active || undefined}
                title={level.label}
                className={styles.stop}
                style={{ left: stopOffset(index, max) }}
              />
            ))}
            <canvas ref={effects} className={styles.effects} />
            <span ref={knob} hidden={!current} className={styles.knob}>
              <span data-effort-flash className={styles.flash} />
              {[0, 1, 2].map((index) => (
                <span key={index} data-effort-ring className={styles.ring} />
              ))}
              <span data-effort-knob-surface className={styles.knobSurface} />
            </span>
          </SliderPrimitive.Track>
          <SliderPrimitive.Thumb
            ref={thumb}
            data-slot="slider-thumb"
            aria-label={label}
            aria-valuetext={activeLabel}
            aria-disabled={locked || undefined}
            aria-describedby={locked && disabledReason ? reasonId : undefined}
            className="pointer-events-none block size-1 opacity-0"
          />
        </SliderPrimitive.Root>
      </div>
      {captionIndex !== -1 && (
        <div aria-hidden="true" className={cn(styles.caption, 'relative text-muted-foreground')}>
          <span
            className="absolute -translate-x-1/2 truncate"
            style={{ left: `clamp(2.5rem, ${stopOffset(captionIndex, max)}, calc(100% - 2.5rem))` }}
          >
            {levels[captionIndex].shortLabel ?? levels[captionIndex].label}
          </span>
        </div>
      )}
      {locked && disabledReason && (
        <p id={reasonId} className="text-2xs text-muted-foreground">
          {disabledReason}
        </p>
      )}
    </div>
  )
}
