import { Sparkles } from 'lucide-react'
import { createContext, useContext, type CSSProperties } from 'react'
import { Orb } from '@yogesharc/thinking-orbs'
import { useWindowEngaged } from '@/lib/window-activity/window-engagement'
import { usePrefersReducedMotion } from '@/hooks/theme/usePrefersReducedMotion'
import './thinking-orbit.css'

import { NativeChatSparkleGlyph } from './NativeChatSparkleGlyph'
import type { NativeChatThinkingStyle } from './native-chat-thinking-style'

export const ThinkingVisibleContext = createContext(true)

export function NativeChatThinkingGlyph({
  style,
  live,
  sparkleClassName
}: {
  style: NativeChatThinkingStyle
  live?: boolean
  sparkleClassName: string
}): React.JSX.Element {
  if (style === 'gemini') {
    return <NativeChatSparkleGlyph className={sparkleClassName} />
  }
  return <ThinkingIcon agentStyle={live ? style : undefined} />
}

const tracks = [
  { tilt: -26, radius: 20, ratio: 0.3, seconds: 2.6, start: 34, direction: 1 },
  { tilt: 34, radius: 16, ratio: 0.38, seconds: 3.4, start: 158, direction: -1 },
  { tilt: 86, radius: 22, ratio: 0.26, seconds: 4.2, start: 262, direction: 1 }
]

function orbitTiming({
  seconds,
  start,
  direction
}: (typeof tracks)[number]): CSSProperties & Record<`--orbit-${string}`, string> {
  return {
    '--orbit-duration': `${seconds}s`,
    '--orbit-start': `${start}deg`,
    '--orbit-turn': `${direction}turn`
  }
}

function ClaudeOrbit({ visible }: { visible: boolean }): React.JSX.Element {
  return (
    <svg
      aria-hidden
      viewBox="0 0 50 50"
      data-thinking-orbit=""
      className="size-5 shrink-0 text-chat-foreground"
      fill="currentColor"
      data-paused={!visible || undefined}
    >
      {tracks.map((track) => (
        <g
          key={track.tilt}
          transform={`translate(25 25) rotate(${track.tilt})`}
          style={orbitTiming(track)}
        >
          <g transform={`scale(1 ${track.ratio})`}>
            <g data-orbit-motion="arm">
              <g transform={`translate(${track.radius} 0)`}>
                <g data-orbit-motion="counter">
                  <circle r="3.5" transform={`scale(1 ${1 / track.ratio})`} />
                </g>
              </g>
            </g>
          </g>
        </g>
      ))}
    </svg>
  )
}

function CodexOrb({ visible }: { visible: boolean }): React.JSX.Element {
  const engaged = useWindowEngaged()
  const reduced = usePrefersReducedMotion()
  return (
    <Orb
      key={reduced ? 'still' : 'motion'}
      state="reasoning"
      size={20}
      dotSize={1.25}
      paused={!visible || !engaged || reduced}
      className="size-5 shrink-0 text-chat-foreground"
    />
  )
}

export function ThinkingIcon({
  agentStyle
}: {
  agentStyle?: NativeChatThinkingStyle
}): React.JSX.Element {
  const visible = useContext(ThinkingVisibleContext)
  if (agentStyle === 'claude') {
    return <ClaudeOrbit visible={visible} />
  }
  if (agentStyle === 'gpt') {
    return <CodexOrb visible={visible} />
  }
  return <Sparkles aria-hidden strokeWidth={1.7} className="size-4.5 shrink-0" />
}
