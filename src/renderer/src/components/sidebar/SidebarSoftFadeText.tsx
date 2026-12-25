import React, { useCallback, useLayoutEffect, useRef } from 'react'
import { cn } from '@/lib/class-names'

export function isSidebarTitleOverflowing(
  element: Pick<HTMLElement, 'clientWidth' | 'scrollWidth'>
): boolean {
  return element.scrollWidth > element.clientWidth
}

type SidebarSoftFadeTextProps = React.ComponentPropsWithoutRef<'span'> & {
  /** Change token (typically the rendered title string) to re-check overflow when text updates without resizing. */
  contentKey?: string
}

export function SidebarSoftFadeText({
  contentKey,
  className,
  children,
  ...rest
}: SidebarSoftFadeTextProps): React.JSX.Element {
  const nodeRef = useRef<HTMLSpanElement | null>(null)
  const resizeObserverRef = useRef<ResizeObserver | null>(null)
  const removeResizeListenerRef = useRef<(() => void) | null>(null)
  const [overflowing, setOverflowing] = React.useState(false)

  const measureOverflow = useCallback((element: HTMLSpanElement | null) => {
    const nextOverflowing = element ? isSidebarTitleOverflowing(element) : false
    setOverflowing((current) => (current === nextOverflowing ? current : nextOverflowing))
  }, [])

  const handleRef = useCallback(
    (node: HTMLSpanElement | null): void => {
      resizeObserverRef.current?.disconnect()
      resizeObserverRef.current = null
      removeResizeListenerRef.current?.()
      removeResizeListenerRef.current = null

      nodeRef.current = node
      if (!node) {
        return
      }

      let active = true
      measureOverflow(node)
      const updateOverflow = () => {
        if (active) {
          measureOverflow(node)
        }
      }

      const fontSet = typeof document !== 'undefined' ? document.fonts : undefined
      if (fontSet && fontSet.status !== 'loaded') {
        void fontSet.ready.then(updateOverflow)
      }

      if (typeof ResizeObserver === 'undefined') {
        window.addEventListener('resize', updateOverflow)
        removeResizeListenerRef.current = () => {
          active = false
          window.removeEventListener('resize', updateOverflow)
        }
        return
      }

      const observer = new ResizeObserver(updateOverflow)
      observer.observe(node)
      resizeObserverRef.current = observer
      removeResizeListenerRef.current = () => {
        active = false
      }
    },
    [measureOverflow]
  )

  useLayoutEffect(() => {
    measureOverflow(nodeRef.current)
  }, [measureOverflow, contentKey])

  return (
    <span
      ref={handleRef}
      data-sidebar-title-fade={overflowing ? 'true' : undefined}
      className={cn(
        'block min-w-0 overflow-hidden whitespace-nowrap',
        overflowing && 'sidebar-title-fade',
        className
      )}
      {...rest}
    >
      {children}
    </span>
  )
}
