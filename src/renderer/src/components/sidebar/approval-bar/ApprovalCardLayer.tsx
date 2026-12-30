import { useLayoutEffect, useState } from 'react'
import { createPortal } from 'react-dom'

const GAP = 8

/**
 * A card just above the bar. It opens by itself, so unlike a popover it claims neither focus nor the
 * window's Escape, which the chat in front uses to stop its agent.
 */
export function ApprovalCardLayer({
  anchor,
  label,
  onEscape,
  children
}: {
  anchor: React.RefObject<HTMLElement | null>
  label: string
  onEscape: () => void
  children: React.ReactNode
}): React.JSX.Element | null {
  const [place, setPlace] = useState<{ left: number; bottom: number; maxHeight: number } | null>(
    null
  )
  useLayoutEffect(() => {
    const bar = anchor.current
    if (!bar) {
      return
    }
    const measure = (): void => {
      const rect = bar.getBoundingClientRect()
      setPlace({
        left: rect.left,
        bottom: window.innerHeight - rect.top + GAP,
        maxHeight: rect.top - GAP * 2
      })
    }
    measure()
    // The bar moves when the window resizes or another footer row appears beneath it.
    const observer = new ResizeObserver(measure)
    observer.observe(document.documentElement)
    if (bar.parentElement) {
      observer.observe(bar.parentElement)
    }
    return () => observer.disconnect()
  }, [anchor])
  if (!place) {
    return null
  }
  return createPortal(
    <div
      role="dialog"
      aria-label={label}
      data-sidebar-approval-card=""
      style={place}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && !event.defaultPrevented) {
          event.stopPropagation()
          onEscape()
        }
      }}
      className="fixed z-60 flex w-[340px] max-w-[calc(100vw-1rem)] flex-col overflow-hidden rounded-xl border border-border bg-popover text-popover-foreground shadow-lg motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-2 motion-safe:duration-150"
    >
      {children}
    </div>,
    document.body
  )
}
