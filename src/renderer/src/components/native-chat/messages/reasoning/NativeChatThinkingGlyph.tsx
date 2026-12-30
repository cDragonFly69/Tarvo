import { Atom, Lightbulb, Sparkles } from 'lucide-react'
import { createContext, useContext } from 'react'
import { useWindowVisible } from '@/lib/window-activity/window-engagement'
import './thinking-orbit.css'

import { AgentCompactingGlyph } from './AgentCompactingGlyph'
import { ClaudeCircleLoader } from './ClaudeCircleLoader'
import { useLiveFigure } from './live-figure-rotation'
import {
  CLAUDE_CIRCLE_LOADERS_BY_ACTIVITY,
  claudeCircleLoaderActivity,
  type ClaudeCircleLoaderActivity,
  type ClaudeCircleLoaderId
} from './claude-circle-loaders'
import { NativeChatSparkleGlyph } from './NativeChatSparkleGlyph'
import { ThinkingOrb } from './ThinkingOrb'
import { codexOrbFigures } from './codex-orb-figures'
import type {
  NativeChatActivityAction,
  NativeChatActivityOrbLook,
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

// A finished thought must not look like a paused loader; history also stays free of animation clocks.
function StillThinkingIcon({ style }: { style: 'claude' | 'gpt' }): React.JSX.Element {
  return (
    <span className="flex size-4 shrink-0 items-center justify-center">
      <Lightbulb
        aria-hidden
        data-thinking-still={style}
        className="size-3.5 text-chat-foreground-faint"
      />
    </span>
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
  const figures: readonly ClaudeCircleLoaderId[] = CLAUDE_CIRCLE_LOADERS_BY_ACTIVITY[activity]
  const loader = useLiveFigure(figures, paused)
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
  look
}: {
  visible: boolean
  look: NativeChatActivityOrbLook
}): React.JSX.Element {
  const windowVisible = useWindowVisible()
  const paused = !visible || !windowVisible
  const orb = useLiveFigure(codexOrbFigures(look), paused)
  return (
    <span
      key={`${orb.state}:${orb.variant}`}
      className="inline-flex size-5 shrink-0 animate-in items-center justify-center text-chat-foreground fade-in duration-300 motion-reduce:animate-none"
      data-thinking-orb=""
      data-thinking-orb-phase={orb.state}
      data-thinking-orb-variant={orb.variant}
    >
      <ThinkingOrb
        state={orb.state}
        variant={orb.variant}
        size={20}
        paused={paused}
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
      <CodexOrb visible={visible} look={{ phase, variant, action }} />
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
