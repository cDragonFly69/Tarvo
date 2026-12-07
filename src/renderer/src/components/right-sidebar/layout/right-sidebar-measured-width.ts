import { useCallback, useRef } from 'react'

export function useMeasuredWidth(onWidth: (width: number | null) => void) {
  const observerRef = useRef<ResizeObserver | null>(null)
  const widthRef = useRef<number | null>(null)
  const rafRef = useRef<number | null>(null)

  return useCallback(
    (node: HTMLDivElement | null) => {
      observerRef.current?.disconnect()
      observerRef.current = null
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current)
        rafRef.current = null
      }

      const commitWidth = (width: number | null): void => {
        const rounded = width === null ? null : Math.round(width)
        if (Object.is(widthRef.current, rounded)) {
          return
        }
        widthRef.current = rounded
        onWidth(rounded)
      }

      if (!node || typeof ResizeObserver === 'undefined') {
        commitWidth(node ? node.getBoundingClientRect().width : null)
        return
      }

      commitWidth(node.getBoundingClientRect().width)
      const observer = new ResizeObserver((entries) => {
        const nextWidth = entries[0]?.contentRect.width ?? node.getBoundingClientRect().width
        if (rafRef.current !== null) {
          window.cancelAnimationFrame(rafRef.current)
        }
        rafRef.current = window.requestAnimationFrame(() => {
          rafRef.current = null
          commitWidth(nextWidth)
        })
      })
      observer.observe(node)
      observerRef.current = observer
    },
    [onWidth]
  )
}
