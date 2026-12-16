import { createContext, useContext, useLayoutEffect, useRef, useMemo } from 'react'
import { useTranslate } from '@/i18n/use-translate'
import type { NativeChatThinkingStyle } from './native-chat-thinking-style'
import { createThinkingPainter } from './native-chat-thinking-painter'

export const ThinkingVisibleContext = createContext(true)

const MAX_FRAME_MS = 50
const LABEL_INTERVAL_MS = 3600
const painters = new Set<(now: number) => void>()
let frame: number | undefined
function tick(now: number): void {
  frame = undefined
  painters.forEach((draw) => draw(now))
  if (painters.size) {
    frame = requestAnimationFrame(tick)
  }
}

export function nextThinkingIndex(current: number, count: number): number {
  return (current + 1 + Math.floor(Math.random() * (count - 1))) % count
}

export function NativeChatThinkingMotion({
  style,
  label,
  chevron = false,
  rotate = false
}: {
  style: NativeChatThinkingStyle
  label: string
  chevron?: boolean
  rotate?: boolean
}): React.JSX.Element {
  const ref = useRef<HTMLCanvasElement>(null)
  const visible = useContext(ThinkingVisibleContext)
  const t = useTranslate()
  const labels = useMemo(
    () =>
      rotate
        ? [
            label,
            t('components.native-chat.status.reviewContext', 'Reviewing context'),
            t('components.native-chat.status.planApproach', 'Planning an approach'),
            t('components.native-chat.status.checkDetails', 'Checking details')
          ]
        : [label],
    [label, rotate, t]
  )
  useLayoutEffect(() => {
    const canvas = ref.current
    if (!visible || !canvas) {
      return
    }
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)')
    let intersecting = false
    let elapsed = 0
    let last: number | undefined
    let index = 0
    let changed = 0
    let paint: ReturnType<typeof createThinkingPainter> | undefined
    let width = 0,
      height = 0,
      ink = '',
      background = '',
      highlight = ''
    function draw(now: number): void {
      if (!canvas || !paint || !height || !width) {
        return
      }
      if (last !== undefined) {
        elapsed += Math.min(MAX_FRAME_MS, Math.max(0, now - last))
      }
      last = now
      if (labels.length > 1 && elapsed - changed >= LABEL_INTERVAL_MS) {
        index = nextThinkingIndex(index, labels.length)
        changed = elapsed
      }
      const w = Math.round(width * window.devicePixelRatio),
        h = Math.round(height * window.devicePixelRatio)
      if (canvas.width !== w) {
        canvas.width = w
      }
      if (canvas.height !== h) {
        canvas.height = h
      }
      paint(elapsed, labels[index], ink, background, highlight, h / 46)
    }
    function stop(): void {
      last = undefined
      painters.delete(draw)
      if (!painters.size && frame !== undefined) {
        cancelAnimationFrame(frame)
        frame = undefined
      }
    }
    function sync(): void {
      if (!canvas || !intersecting || document.visibilityState !== 'visible') {
        stop()
        return
      }
      if (!paint) {
        const ctx = canvas.getContext('2d')
        if (!ctx) {
          throw new Error('Thinking animation requires Canvas 2D')
        }
        paint = createThinkingPainter(ctx, style, chevron)
      }
      const css = getComputedStyle(canvas)
      width = canvas.clientWidth
      height = canvas.clientHeight
      ink = css.color
      background = css.colorScheme === 'dark' ? '#171719' : '#fff'
      highlight = css.colorScheme === 'dark' ? '#fff' : '#dedede'
      if (motion.matches || !width || !height) {
        stop()
        draw(performance.now())
        last = undefined
        return
      }
      painters.add(draw)
      if (frame === undefined) {
        frame = requestAnimationFrame(tick)
      }
    }
    const observer = new IntersectionObserver((entries) => {
      intersecting = entries.at(-1)?.isIntersecting === true
      sync()
    })
    observer.observe(canvas)
    const resize = new ResizeObserver(sync)
    resize.observe(canvas)
    const theme = new MutationObserver(sync)
    theme.observe(canvas.closest('[data-native-chat-root]') ?? document.documentElement, {
      attributes: true,
      attributeFilter: ['style', 'class', 'data-native-chat-scheme']
    })
    motion.addEventListener('change', sync)
    document.addEventListener('visibilitychange', sync)
    return () => {
      intersecting = false
      stop()
      observer.disconnect()
      resize.disconnect()
      theme.disconnect()
      motion.removeEventListener('change', sync)
      document.removeEventListener('visibilitychange', sync)
    }
  }, [labels, style, visible, chevron])
  return (
    <span
      className="relative inline-flex h-7 align-middle max-w-full items-center truncate"
      style={{
        paddingInlineEnd: style === 'grok' ? '7em' : style === 'gpt' ? '1.25em' : '2em',
        minWidth: rotate ? 'min(100%, 14em)' : undefined
      }}
    >
      <span className="opacity-0">{label}</span>
      <canvas
        ref={ref}
        aria-hidden
        data-thinking-motion={style}
        className="absolute inset-0 size-full text-chat-foreground-faint"
      />
    </span>
  )
}
