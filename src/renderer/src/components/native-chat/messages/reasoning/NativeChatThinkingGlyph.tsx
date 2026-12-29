import { Atom, Sparkles } from 'lucide-react'
import { createContext, useContext } from 'react'
import { useWindowVisible } from '@/lib/window-activity/window-engagement'
import './thinking-orbit.css'

import { AgentCompactingGlyph } from './AgentCompactingGlyph'
import { ClaudeCircleLoader } from './ClaudeCircleLoader'
import { useClaudeCircleLoader } from './claude-circle-loader-rotation'
import {
  claudeCircleLoaderActivity,
  type ClaudeCircleLoaderActivity
} from './claude-circle-loaders'
import { NativeChatSparkleGlyph } from './NativeChatSparkleGlyph'
import { ThinkingOrb } from './ThinkingOrb'
import type {
  NativeChatActivityAction,
  NativeChatActivityPhase
} from './native-chat-activity-phase'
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

function ClaudeCircleGlyph({
  visible,
  activity
}: {
  visible: boolean
  activity: ClaudeCircleLoaderActivity
}): React.JSX.Element {
  const windowVisible = useWindowVisible()
  const paused = !visible || !windowVisible
  const loader = useClaudeCircleLoader(activity, paused)
  return (
    <span
      key={loader}
      className="inline-flex size-5 shrink-0 animate-in fade-in duration-300 motion-reduce:animate-none"
    >
      <ClaudeCircleLoader
        loader={loader}
        size={20}
        paused={paused}
        className="size-5 shrink-0 text-chat-foreground"
      />
    </span>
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
  variant,
  action
}: {
  agentStyle?: NativeChatThinkingStyle
  live?: boolean
  phase?: NativeChatActivityPhase
  variant?: ThinkingOrbVariant
  action?: NativeChatActivityAction
}): React.JSX.Element {
  const visible = useContext(ThinkingVisibleContext)
  if (agentStyle === 'claude') {
    return live ? (
      <ClaudeCircleGlyph
        visible={visible}
        activity={claudeCircleLoaderActivity({ phase, variant, action })}
      />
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
