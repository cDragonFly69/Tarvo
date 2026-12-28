import { Atom, Sparkles } from 'lucide-react'
import { createContext, useContext, type CSSProperties } from 'react'
import { useWindowVisible } from '@/lib/window-activity/window-engagement'
import './thinking-orbit.css'

import { AgentCompactingGlyph } from './AgentCompactingGlyph'
import { NativeChatSparkleGlyph } from './NativeChatSparkleGlyph'
import { ThinkingOrb } from './ThinkingOrb'
import type { NativeChatActivityPhase } from './native-chat-activity-phase'
import type { NativeChatThinkingStyle } from './native-chat-thinking-style'
import type { ThinkingOrbVariant } from './thinking-orbs-engine'

export const ThinkingVisibleContext = createContext(true)

export function NativeChatThinkingGlyph({
  style,
  live,
  phase = 'reasoning',
  variant,
  sparkleClassName
}: {
  style: NativeChatThinkingStyle
  live?: boolean
  phase?: NativeChatActivityPhase
  variant?: ThinkingOrbVariant
  sparkleClassName: string
}): React.JSX.Element {
  const visible = useContext(ThinkingVisibleContext)
  if (style === 'gemini') {
    if (live && phase === 'compacting') {
      return (
        <AgentCompactingGlyph agentStyle="gemini" visible={visible} className={sparkleClassName} />
      )
    }
    return <NativeChatSparkleGlyph className={sparkleClassName} />
  }
  return <ThinkingIcon agentStyle={style} phase={phase} variant={variant} live={live === true} />
}

// History can contain hundreds of rows. Keep it free of animation clocks and orb observers.
function StillThinkingIcon({ style }: { style: 'claude' | 'gpt' }): React.JSX.Element {
  return (
    <svg
      aria-hidden
      data-thinking-still={style}
      viewBox="0 0 20 20"
      className="size-4.5 shrink-0 text-chat-foreground-faint"
    >
      {style === 'claude' ? (
        <g fill="currentColor">
          <circle cx="4" cy="7" r="1.55" />
          <circle cx="10" cy="14" r="1.55" />
          <circle cx="16" cy="6" r="1.55" />
        </g>
      ) : (
        <g fill="none" stroke="currentColor" strokeLinecap="round" strokeWidth="1.65">
          <circle cx="10" cy="10" r="8" pathLength="18" strokeDasharray="0 1" opacity=".55" />
          <circle
            cx="10"
            cy="10"
            r="5.4"
            pathLength="12"
            strokeDasharray="0 1"
            strokeDashoffset=".5"
            opacity=".75"
          />
          <circle cx="10" cy="10" r="2.7" pathLength="6" strokeDasharray="0 1" />
          <circle cx="10" cy="10" r="1" fill="currentColor" stroke="none" />
        </g>
      )}
    </svg>
  )
}

const REASONING_TRACKS = [
  { tilt: -26, radius: 20, ratio: 0.3, seconds: 2.6, start: 34, direction: 1 },
  { tilt: 34, radius: 16, ratio: 0.38, seconds: 3.4, start: 158, direction: -1 },
  { tilt: 86, radius: 22, ratio: 0.26, seconds: 4.2, start: 262, direction: 1 }
]

const SEARCHING_DOTS = [
  { start: 0, opacity: 1, radius: 3.8 },
  { start: -36, opacity: 0.62, radius: 3.3 },
  { start: -72, opacity: 0.3, radius: 2.8 }
]

const COMPACT_ANGLES = [0, 120, 240]

const BACKGROUND_TRACKS = [
  { tilt: -18, radius: 18, ratio: 0.55, seconds: 3.6, start: 20, direction: 1 },
  { tilt: 42, radius: 12, ratio: 0.68, seconds: 4.4, start: 140, direction: -1 },
  { tilt: -18, radius: 18, ratio: 0.55, seconds: 3.6, start: 200, direction: 1 }
]

const WAITING_DOTS = [
  { cx: 12, delay: '0s' },
  { cx: 25, delay: '0.24s' },
  { cx: 38, delay: '0.48s' }
]

function orbitDelay(delay: string): CSSProperties & Record<'--orbit-delay', string> {
  return { '--orbit-delay': delay }
}

function orbitTiming({
  seconds,
  start,
  direction
}: {
  seconds: number
  start: number
  direction: number
}): CSSProperties & Record<`--orbit-${string}`, string> {
  return {
    '--orbit-duration': `${seconds}s`,
    '--orbit-start': `${start}deg`,
    '--orbit-turn': `${direction}turn`
  }
}

function ClaudeOrbit({
  visible,
  phase
}: {
  visible: boolean
  phase: NativeChatActivityPhase
}): React.JSX.Element {
  const paused = !visible || undefined
  const commonProps = {
    'aria-hidden': true,
    viewBox: '0 0 50 50',
    'data-thinking-orbit': '',
    'data-orbit-phase': phase,
    className: 'size-5 shrink-0 text-chat-foreground',
    fill: 'currentColor',
    'data-paused': paused
  } as const

  if (phase === 'searching') {
    return (
      <svg {...commonProps}>
        {SEARCHING_DOTS.map((dot) => (
          <g
            key={dot.start}
            transform="translate(25 25)"
            style={orbitTiming({ seconds: 1.35, start: dot.start, direction: 1 })}
          >
            <g data-orbit-motion="arm">
              <circle cx="16.5" cy="0" r={dot.radius} opacity={dot.opacity} />
            </g>
          </g>
        ))}
      </svg>
    )
  }

  if (phase === 'working') {
    return (
      <svg {...commonProps}>
        <g
          transform="translate(25 25)"
          style={orbitTiming({ seconds: 1.25, start: 0, direction: 1 })}
        >
          <g data-orbit-motion="arm">
            {COMPACT_ANGLES.map((angle) => (
              <g key={angle} transform={`rotate(${angle})`}>
                <circle cx="14.5" cy="0" r="3.6" />
              </g>
            ))}
          </g>
        </g>
      </svg>
    )
  }

  if (phase === 'using') {
    return (
      <svg {...commonProps}>
        <g transform="translate(25 25)">
          <circle cx="0" cy="-14" r="3.4" data-orbit-motion="tap-top" />
          <circle cx="12.5" cy="7.5" r="3.4" data-orbit-motion="tap-right" />
          <circle cx="-12.5" cy="7.5" r="3.4" data-orbit-motion="tap-left" />
        </g>
      </svg>
    )
  }

  if (phase === 'compacting') {
    return <AgentCompactingGlyph agentStyle="claude" visible={visible} />
  }

  if (phase === 'waiting') {
    return (
      <svg {...commonProps}>
        {WAITING_DOTS.map((dot) => (
          <g key={dot.cx} transform={`translate(${dot.cx} 25)`} style={orbitDelay(dot.delay)}>
            <circle cx="0" cy="0" r="3.6" data-orbit-motion="pulse" />
          </g>
        ))}
      </svg>
    )
  }

  const tracks = phase === 'background' ? BACKGROUND_TRACKS : REASONING_TRACKS
  return (
    <svg {...commonProps}>
      {tracks.map((track, index) => (
        <g
          key={`${track.tilt}-${index}`}
          transform={`translate(25 25) rotate(${track.tilt})`}
          style={orbitTiming(track)}
        >
          <g transform={`scale(1 ${track.ratio})`}>
            <g data-orbit-motion="arm">
              <g transform={`translate(${track.radius} 0)`}>
                <g data-orbit-motion="counter">
                  <circle
                    r="3.5"
                    opacity={phase === 'background' ? 0.85 : 1}
                    transform={`scale(1 ${1 / track.ratio})`}
                  />
                </g>
              </g>
            </g>
          </g>
        </g>
      ))}
    </svg>
  )
}

function CodexOrb({
  visible,
  phase,
  variant
}: {
  visible: boolean
  phase: NativeChatActivityPhase
  variant?: ThinkingOrbVariant
}): React.JSX.Element {
  const windowVisible = useWindowVisible()
  return (
    <span
      className="inline-flex size-5 shrink-0 items-center justify-center text-chat-foreground"
      data-thinking-orb=""
      data-thinking-orb-phase={phase}
      data-thinking-orb-variant={variant ?? 'default'}
    >
      <ThinkingOrb
        state={phase}
        variant={variant}
        size={20}
        dotSize={1}
        paused={!visible || !windowVisible}
        className="size-5 shrink-0 text-chat-foreground"
      />
    </span>
  )
}

export function ThinkingIcon({
  agentStyle,
  live = true,
  phase = 'reasoning',
  variant
}: {
  agentStyle?: NativeChatThinkingStyle
  live?: boolean
  phase?: NativeChatActivityPhase
  variant?: ThinkingOrbVariant
}): React.JSX.Element {
  const visible = useContext(ThinkingVisibleContext)
  if (agentStyle === 'claude') {
    return live ? (
      <ClaudeOrbit visible={visible} phase={phase} />
    ) : (
      <StillThinkingIcon style={agentStyle} />
    )
  }
  if (agentStyle === 'gpt') {
    return live ? (
      <CodexOrb visible={visible} phase={phase} variant={variant} />
    ) : (
      <StillThinkingIcon style={agentStyle} />
    )
  }
  if (live && phase === 'compacting') {
    return <AgentCompactingGlyph agentStyle={agentStyle ?? 'default'} visible={visible} />
  }
  if (agentStyle === 'deepseek') {
    return <Atom aria-hidden strokeWidth={1.5} className="size-4 shrink-0" />
  }
  return <Sparkles aria-hidden strokeWidth={1.7} className="size-4.5 shrink-0" />
}
