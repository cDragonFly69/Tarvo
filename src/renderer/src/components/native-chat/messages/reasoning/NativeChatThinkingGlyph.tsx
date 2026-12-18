import { Sparkles } from 'lucide-react'
import { createContext, useContext, type CSSProperties } from 'react'
import { Orb } from '@yogesharc/thinking-orbs'
import { useWindowEngaged } from '@/lib/window-activity/window-engagement'
import { usePrefersReducedMotion } from '@/hooks/theme/usePrefersReducedMotion'
import './thinking-orbit.css'

import { NativeChatSparkleGlyph } from './NativeChatSparkleGlyph'
import type { NativeChatActivityPhase } from './native-chat-activity-phase'
import type { NativeChatThinkingStyle } from './native-chat-thinking-style'

export const ThinkingVisibleContext = createContext(true)

export function NativeChatThinkingGlyph({
  style,
  live,
  phase = 'reasoning',
  sparkleClassName
}: {
  style: NativeChatThinkingStyle
  live?: boolean
  phase?: NativeChatActivityPhase
  sparkleClassName: string
}): React.JSX.Element {
  if (style === 'gemini') {
    return <NativeChatSparkleGlyph className={sparkleClassName} />
  }
  return <ThinkingIcon agentStyle={live ? style : undefined} phase={phase} />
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
    return (
      <svg {...commonProps}>
        <g
          transform="translate(25 25)"
          style={orbitTiming({ seconds: 3.2, start: 0, direction: 1 })}
        >
          <g data-orbit-motion="arm">
            {COMPACT_ANGLES.map((angle) => (
              <g key={angle} transform={`rotate(${angle})`}>
                <g data-orbit-motion="compress">
                  <circle cx="0" cy="0" r="3.6" />
                </g>
              </g>
            ))}
          </g>
        </g>
      </svg>
    )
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
  phase
}: {
  visible: boolean
  phase: NativeChatActivityPhase
}): React.JSX.Element {
  const engaged = useWindowEngaged()
  const reduced = usePrefersReducedMotion()
  return (
    <span
      className="inline-flex size-5 shrink-0 items-center justify-center text-chat-foreground"
      data-thinking-orb=""
      data-thinking-orb-phase={phase}
    >
      <Orb
        key={reduced ? 'still' : 'motion'}
        state={phase}
        size={20}
        dotSize={1.25}
        paused={!visible || !engaged || reduced}
        className="size-5 shrink-0 text-chat-foreground"
      />
    </span>
  )
}

export function ThinkingIcon({
  agentStyle,
  phase = 'reasoning'
}: {
  agentStyle?: NativeChatThinkingStyle
  phase?: NativeChatActivityPhase
}): React.JSX.Element {
  const visible = useContext(ThinkingVisibleContext)
  if (agentStyle === 'claude') {
    return <ClaudeOrbit visible={visible} phase={phase} />
  }
  if (agentStyle === 'gpt') {
    return <CodexOrb visible={visible} phase={phase} />
  }
  return <Sparkles aria-hidden strokeWidth={1.7} className="size-4.5 shrink-0" />
}
