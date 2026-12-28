import { useSyncExternalStore } from 'react'
import { usePrefersReducedMotion } from '@/hooks/theme/usePrefersReducedMotion'
import { observeOffscreenAnimation } from '@/lib/window-activity/offscreen-animation-pause'
import { useWindowVisible } from '@/lib/window-activity/window-engagement'
import {
  getWindowParkVisible,
  subscribeWindowParkVisibility
} from '@/lib/window-activity/window-park-visibility'
import { cn } from '@/lib/class-names'
import type { NativeChatThinkingStyle } from './native-chat-thinking-style'

const CLAUDE_PETAL_ANGLES = [0, 45, 90, 135, 180, 225, 270, 315] as const
const ANTIGRAVITY_MOTE_ANGLES = [0, 90, 180, 270] as const

export type AgentCompactingBrand = Exclude<NativeChatThinkingStyle, 'gpt'>

export function AgentCompactingGlyph({
  agentStyle,
  visible = true,
  className
}: {
  agentStyle: AgentCompactingBrand
  visible?: boolean
  className?: string
}): React.JSX.Element {
  const engaged = useWindowVisible()
  const reduced = usePrefersReducedMotion()
  const windowVisible = useSyncExternalStore(
    subscribeWindowParkVisibility,
    getWindowParkVisible,
    getWindowParkVisible
  )
  const paused = !visible || !engaged || !windowVisible || reduced || undefined

  if (agentStyle === 'gemini') {
    return (
      <svg
        ref={observeOffscreenAnimation}
        aria-hidden
        viewBox="0 0 24 24"
        data-compact-anim="antigravity"
        data-paused={paused}
        className={cn('size-4.5 shrink-0 text-[var(--ag-accent)]', className)}
      >
        <g transform="translate(12 12)">
          <g data-compact-part="ag-ring-outer">
            <ellipse
              cx="0"
              cy="0"
              rx="9.2"
              ry="4.4"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.35"
              strokeLinecap="round"
              strokeDasharray="16 7"
              opacity="0.72"
            />
          </g>
          <g data-compact-part="ag-ring-inner">
            <ellipse
              cx="0"
              cy="0"
              rx="8.4"
              ry="4"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.25"
              strokeLinecap="round"
              strokeDasharray="13 8"
              opacity="0.54"
            />
          </g>
          {ANTIGRAVITY_MOTE_ANGLES.map((angle, index) => (
            <g key={angle} transform={`rotate(${angle + 45})`}>
              <circle
                cx="0"
                cy="0"
                r="1.15"
                fill="currentColor"
                data-compact-part={index % 2 === 0 ? 'ag-mote-a' : 'ag-mote-b'}
              />
            </g>
          ))}
          <path
            data-compact-part="ag-star"
            fill="currentColor"
            d="M0 -4.8C.38 -1.85 1.85 -.38 4.8 0C1.85 .38 .38 1.85 0 4.8C-.38 1.85 -1.85 .38 -4.8 0C-1.85 -.38 -.38 -1.85 0 -4.8Z"
          />
        </g>
      </svg>
    )
  }

  if (agentStyle === 'claude') {
    return (
      <svg
        ref={observeOffscreenAnimation}
        aria-hidden
        viewBox="0 0 24 24"
        data-compact-anim="claude"
        data-paused={paused}
        className={cn('size-5 shrink-0 text-chat-thinking-claude', className)}
      >
        <g transform="translate(12 12)">
          <g data-compact-part="claude-wheel">
            {CLAUDE_PETAL_ANGLES.map((angle, index) => (
              <g key={angle} transform={`rotate(${angle})`}>
                <rect
                  x="-1.05"
                  y="-9.2"
                  width="2.1"
                  height="5.2"
                  rx="1.05"
                  fill="currentColor"
                  data-compact-part={index % 2 === 0 ? 'claude-petal-even' : 'claude-petal-odd'}
                />
              </g>
            ))}
          </g>
          <circle cx="0" cy="0" r="2.3" fill="currentColor" data-compact-part="claude-core" />
        </g>
      </svg>
    )
  }

  if (agentStyle === 'grok') {
    return (
      <svg
        ref={observeOffscreenAnimation}
        aria-hidden
        viewBox="0 0 24 24"
        data-compact-anim="grok"
        data-paused={paused}
        className={cn('size-4.5 shrink-0 text-chat-foreground', className)}
      >
        <g transform="translate(12 12)">
          <g data-compact-part="grok-arc-outer">
            <circle
              cx="0"
              cy="0"
              r="8.8"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
              strokeDasharray="12 15.6"
            />
          </g>
          <g data-compact-part="grok-arc-inner">
            <circle
              cx="0"
              cy="0"
              r="5.6"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.45"
              strokeLinecap="round"
              strokeDasharray="8.5 9.1"
              opacity="0.78"
            />
          </g>
          <g data-compact-part="grok-slash">
            <line
              x1="-3.4"
              y1="3.4"
              x2="3.4"
              y2="-3.4"
              stroke="currentColor"
              strokeWidth="1.75"
              strokeLinecap="round"
            />
            <circle cx="0" cy="0" r="1.5" fill="currentColor" />
          </g>
        </g>
      </svg>
    )
  }

  if (agentStyle === 'deepseek') {
    return (
      <svg
        ref={observeOffscreenAnimation}
        aria-hidden
        viewBox="0 0 24 24"
        data-compact-anim="deepseek"
        data-paused={paused}
        className={cn('size-4.5 shrink-0 text-[#2563eb] dark:text-[#60a5fa]', className)}
      >
        <g transform="translate(12 12)">
          <circle
            cx="0"
            cy="0"
            r="9.2"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.4"
            data-compact-part="ds-wave-1"
          />
          <circle
            cx="0"
            cy="0"
            r="9.2"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.4"
            data-compact-part="ds-wave-2"
          />
          <circle
            cx="0"
            cy="0"
            r="9.2"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.4"
            data-compact-part="ds-wave-3"
          />
          <path
            data-compact-part="ds-core"
            fill="currentColor"
            d="M0 -3.2C1.9 -1.1 3.1 .4 3.1 1.7C3.1 3.4 1.7 4.4 0 4.4C-1.7 4.4 -3.1 3.4 -3.1 1.7C-3.1 .4 -1.9 -1.1 0 -3.2Z"
          />
        </g>
      </svg>
    )
  }

  return (
    <svg
      ref={observeOffscreenAnimation}
      aria-hidden
      viewBox="0 0 24 24"
      data-compact-anim="default"
      data-paused={paused}
      className={cn('size-4.5 shrink-0 text-chat-foreground', className)}
    >
      <g transform="translate(12 12)">
        <g data-compact-part="default-ring">
          <circle
            cx="0"
            cy="0"
            r="8.2"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.45"
            strokeDasharray="4.5 4.1"
            strokeLinecap="round"
            opacity="0.78"
          />
        </g>
        <circle cx="0" cy="0" r="2.2" fill="currentColor" data-compact-part="default-core" />
      </g>
    </svg>
  )
}
