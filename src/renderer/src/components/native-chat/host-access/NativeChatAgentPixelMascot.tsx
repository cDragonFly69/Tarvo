import type { AgentType } from '../../../../../shared/agent-status/contracts/agent-status-types'

export type MascotFamily = 'codex' | 'claude' | 'gemini' | 'deepseek' | 'copilot' | 'prism'

export type MascotExpression =
  | 'neutral'
  | 'blink'
  | 'happy'
  | 'curious'
  | 'sleep'
  | 'working'
  | 'listening'

export type MascotGaze = 'center' | 'left' | 'right'

export const MASCOT_FAMILY_ORDER: readonly MascotFamily[] = [
  'prism',
  'claude',
  'codex',
  'gemini',
  'deepseek',
  'copilot'
] as const

export function resolveMascotFamily(agent: AgentType | null | undefined): MascotFamily {
  if (!agent) {
    return 'prism'
  }
  const normalized = agent.toLowerCase()
  if (normalized === 'codex' || normalized.includes('openai') || normalized.includes('gpt')) {
    return 'codex'
  }
  if (normalized === 'claude' || normalized.startsWith('claude-')) {
    return 'claude'
  }
  if (normalized === 'antigravity' || normalized.includes('gemini')) {
    return 'gemini'
  }
  if (normalized.includes('deepseek')) {
    return 'deepseek'
  }
  if (normalized === 'copilot') {
    return 'copilot'
  }
  return 'prism'
}

function gazeOffset(gaze: MascotGaze): number {
  if (gaze === 'left') {
    return -1
  }
  if (gaze === 'right') {
    return 1
  }
  return 0
}

function PixelEyes({
  leftX,
  rightX,
  y,
  expression,
  gaze,
  eyeColor,
  pupilColor
}: {
  leftX: number
  rightX: number
  y: number
  expression: MascotExpression
  gaze: MascotGaze
  eyeColor: string
  pupilColor?: string
}): React.JSX.Element {
  const dx = gazeOffset(gaze)

  if (expression === 'sleep') {
    return (
      <>
        <rect x={leftX} y={y + 1} width="2" height="1" fill={eyeColor} opacity="0.85" />
        <rect x={rightX} y={y + 1} width="2" height="1" fill={eyeColor} opacity="0.85" />
      </>
    )
  }

  if (expression === 'blink') {
    return (
      <>
        <rect x={leftX} y={y + 1} width="2" height="1" fill={eyeColor} />
        <rect x={rightX} y={y + 1} width="2" height="1" fill={eyeColor} />
      </>
    )
  }

  if (expression === 'happy') {
    return (
      <>
        <rect x={leftX} y={y + 1} width="1" height="1" fill={eyeColor} />
        <rect x={leftX + 1} y={y} width="1" height="1" fill={eyeColor} />
        <rect x={rightX} y={y} width="1" height="1" fill={eyeColor} />
        <rect x={rightX + 1} y={y + 1} width="1" height="1" fill={eyeColor} />
      </>
    )
  }

  if (expression === 'curious') {
    return (
      <>
        <rect x={leftX + dx} y={y} width="2" height="2" fill={eyeColor} />
        <rect x={rightX + dx} y={y} width="2" height="2" fill={eyeColor} />
        {pupilColor ? (
          <>
            <rect x={leftX + dx} y={y} width="1" height="1" fill={pupilColor} />
            <rect x={rightX + dx} y={y} width="1" height="1" fill={pupilColor} />
          </>
        ) : null}
      </>
    )
  }

  return (
    <>
      <rect x={leftX + dx} y={y} width="2" height="2" fill={eyeColor} />
      <rect x={rightX + dx} y={y} width="2" height="2" fill={eyeColor} />
      {pupilColor ? (
        <>
          <rect x={leftX + dx + (dx > 0 ? 1 : 0)} y={y} width="1" height="1" fill={pupilColor} />
          <rect x={rightX + dx + (dx > 0 ? 1 : 0)} y={y} width="1" height="1" fill={pupilColor} />
        </>
      ) : null}
    </>
  )
}

function PixelLegs({
  y,
  walkFrame,
  color,
  sleep
}: {
  y: number
  walkFrame: 0 | 1 | 2
  color: string
  sleep: boolean
}): React.JSX.Element | null {
  if (sleep) {
    return (
      <>
        <rect x="4" y={y} width="3" height="1" fill={color} />
        <rect x="9" y={y} width="3" height="1" fill={color} />
      </>
    )
  }
  if (walkFrame === 1) {
    return (
      <>
        <rect x="4" y={y} width="2" height="2" fill={color} />
        <rect x="10" y={y - 1} width="2" height="2" fill={color} />
      </>
    )
  }
  if (walkFrame === 2) {
    return (
      <>
        <rect x="4" y={y - 1} width="2" height="2" fill={color} />
        <rect x="10" y={y} width="2" height="2" fill={color} />
      </>
    )
  }
  return (
    <>
      <rect x="5" y={y} width="2" height="2" fill={color} />
      <rect x="9" y={y} width="2" height="2" fill={color} />
    </>
  )
}

/** Original 16x16 animated pixel-art companion sprite matched to the active agent family. */
export function NativeChatAgentPixelMascot({
  agent,
  familyOverride,
  size = 42,
  expression = 'neutral',
  gaze = 'center',
  walkFrame = 0,
  earTwitch = false,
  className
}: {
  agent?: AgentType | null
  familyOverride?: MascotFamily | null
  size?: number
  expression?: MascotExpression
  gaze?: MascotGaze
  walkFrame?: 0 | 1 | 2
  earTwitch?: boolean
  className?: string
}): React.JSX.Element {
  const family = familyOverride ?? resolveMascotFamily(agent)
  const isSleep = expression === 'sleep'
  const bodyDrop = isSleep ? 2 : 0
  const leftEarDrop = earTwitch ? 1 : 0

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      shapeRendering="crispEdges"
      aria-hidden="true"
      data-empty-mascot={family}
      className={className}
    >
      {family === 'codex' ? (
        // Pixel white cyber-dragon
        <>
          <rect x="4" y={1 + bodyDrop + leftEarDrop} width="1" height="2" fill="#38bdf8" />
          <rect x="11" y={1 + bodyDrop} width="1" height="2" fill="#38bdf8" />
          <rect x="5" y={2 + bodyDrop} width="6" height="1" fill="#e2e8f0" />
          <rect x="4" y={3 + bodyDrop} width="8" height="5" fill="#f8fafc" />
          <rect x="3" y={4 + bodyDrop} width="1" height="3" fill="#cbd5e1" />
          <rect x="12" y={4 + bodyDrop} width="1" height="3" fill="#cbd5e1" />
          <PixelEyes
            leftX={5}
            rightX={9}
            y={5 + bodyDrop}
            expression={expression}
            gaze={gaze}
            eyeColor="#0f172a"
            pupilColor="#2dd4bf"
          />
          <rect x="2" y={8 + bodyDrop} width="2" height="3" fill="#94a3b8" />
          <rect x="12" y={8 + bodyDrop} width="2" height="3" fill="#94a3b8" />
          <rect x="4" y={8 + bodyDrop} width="8" height={isSleep ? 3 : 4} fill="#e2e8f0" />
          <rect
            x="6"
            y={9 + bodyDrop}
            width="4"
            height={isSleep ? 2 : 3}
            fill="#38bdf8"
            opacity="0.55"
          />
          <PixelLegs
            y={12 + (isSleep ? 1 : 0)}
            walkFrame={walkFrame}
            color="#cbd5e1"
            sleep={isSleep}
          />
        </>
      ) : family === 'claude' ? (
        // Pixel warm terracotta fox / spark sprite
        <>
          <rect x="3" y={1 + bodyDrop + leftEarDrop} width="2" height="2" fill="#d97757" />
          <rect x="11" y={1 + bodyDrop} width="2" height="2" fill="#d97757" />
          <rect x="4" y={2 + bodyDrop + leftEarDrop} width="1" height="1" fill="#fde68a" />
          <rect x="11" y={2 + bodyDrop} width="1" height="1" fill="#fde68a" />
          <rect x="4" y={3 + bodyDrop} width="8" height="5" fill="#d97757" />
          <rect x="3" y={4 + bodyDrop} width="10" height="4" fill="#e08463" />
          <rect x="4" y={6 + bodyDrop} width="8" height="2" fill="#fef3c7" />
          <PixelEyes
            leftX={5}
            rightX={9}
            y={4 + bodyDrop}
            expression={expression}
            gaze={gaze}
            eyeColor="#1c1917"
          />
          <rect x="7" y={6 + bodyDrop} width="2" height="1" fill="#44403c" />
          <rect x="4" y={8 + bodyDrop} width="8" height={isSleep ? 3 : 4} fill="#d97757" />
          <rect x="6" y={8 + bodyDrop} width="4" height="3" fill="#fef3c7" />
          <rect
            x="12"
            y={9 + bodyDrop - (walkFrame === 1 ? 1 : 0)}
            width="2"
            height="2"
            fill="#f59e0b"
          />
          <PixelLegs
            y={12 + (isSleep ? 1 : 0)}
            walkFrame={walkFrame}
            color="#b45309"
            sleep={isSleep}
          />
        </>
      ) : family === 'gemini' ? (
        // Pixel starlight crystal spirit
        <>
          <rect x="7" y={1 + bodyDrop} width="2" height="2" fill="#60a5fa" />
          <rect x="6" y={3 + bodyDrop} width="4" height="2" fill="#818cf8" />
          <rect x="4" y={5 + bodyDrop} width="8" height="4" fill="#6366f1" />
          <rect x="2" y={6 + bodyDrop} width="12" height="2" fill="#60a5fa" />
          <rect x="5" y={5 + bodyDrop} width="6" height="4" fill="#a5b4fc" />
          <PixelEyes
            leftX={5}
            rightX={9}
            y={6 + bodyDrop}
            expression={expression}
            gaze={gaze}
            eyeColor="#0f172a"
          />
          <rect x="5" y={9 + bodyDrop} width="6" height="2" fill="#818cf8" />
          <rect x="7" y={11 + bodyDrop} width="2" height={isSleep ? 1 : 2} fill="#60a5fa" />
          <rect x="2" y={2 + (walkFrame === 1 ? 1 : 0)} width="1" height="1" fill="#e0e7ff" />
          <rect x="13" y={3 + (walkFrame === 2 ? 1 : 0)} width="1" height="1" fill="#93c5fd" />
          <rect x="12" y="12" width="1" height="1" fill="#c7d2fe" />
        </>
      ) : family === 'deepseek' ? (
        // Pixel deep-sea blue whale with tiny water spout
        <>
          {!isSleep ? (
            <>
              <rect x="6" y={1 + (walkFrame === 1 ? 1 : 0)} width="1" height="1" fill="#bae6fd" />
              <rect x="9" y={1 + (walkFrame === 2 ? 1 : 0)} width="1" height="1" fill="#bae6fd" />
              <rect x="7" y="2" width="2" height="2" fill="#38bdf8" />
            </>
          ) : null}
          <rect x="4" y={4 + bodyDrop} width="8" height="2" fill="#2563eb" />
          <rect x="3" y={6 + bodyDrop} width="10" height="4" fill="#3b82f6" />
          <rect x="1" y={7 + bodyDrop} width="2" height="2" fill="#1d4ed8" />
          <rect
            x="1"
            y={6 + bodyDrop - (walkFrame === 1 ? 1 : 0)}
            width="1"
            height="1"
            fill="#60a5fa"
          />
          <rect x="5" y={9 + bodyDrop} width="8" height="2" fill="#dbeafe" />
          <PixelEyes
            leftX={6}
            rightX={10}
            y={6 + bodyDrop}
            expression={expression}
            gaze={gaze}
            eyeColor="#0f172a"
            pupilColor="#f8fafc"
          />
          <rect x="5" y={11 + bodyDrop} width="6" height="1" fill="#93c5fd" />
        </>
      ) : family === 'copilot' ? (
        // Pixel aviator helmet bot
        <>
          <rect x="5" y={2 + bodyDrop} width="6" height="2" fill="#64748b" />
          <rect x="3" y={4 + bodyDrop} width="10" height="5" fill="#94a3b8" />
          <rect x="4" y={5 + bodyDrop} width="3" height="3" fill="#0f172a" />
          <rect x="9" y={5 + bodyDrop} width="3" height="3" fill="#0f172a" />
          <PixelEyes
            leftX={5}
            rightX={9}
            y={6 + bodyDrop}
            expression={expression}
            gaze={gaze}
            eyeColor="#38bdf8"
          />
          <rect x="4" y={9 + bodyDrop} width="8" height={isSleep ? 2 : 3} fill="#475569" />
          <rect x="6" y={10 + bodyDrop} width="4" height="1" fill="#e2e8f0" />
          <PixelLegs
            y={12 + (isSleep ? 1 : 0)}
            walkFrame={walkFrame}
            color="#64748b"
            sleep={isSleep}
          />
        </>
      ) : (
        // Pixel Obsidian Shadow Cat (high-contrast silhouette with bright expressive pixel eyes)
        <>
          <rect x="3" y={2 + bodyDrop + leftEarDrop} width="2" height="2" fill="#18181b" />
          <rect x="11" y={2 + bodyDrop} width="2" height="2" fill="#18181b" />
          <rect x="3" y={4 + bodyDrop} width="10" height="5" fill="#18181b" />
          <rect x="2" y={5 + bodyDrop} width="12" height="3" fill="#18181b" />
          <PixelEyes
            leftX={5}
            rightX={9}
            y={5 + bodyDrop}
            expression={expression}
            gaze={gaze}
            eyeColor="#fafafa"
          />
          <rect x="3" y={9 + bodyDrop} width="10" height={isSleep ? 3 : 4} fill="#18181b" />
          <rect
            x="13"
            y={8 + bodyDrop - (walkFrame === 1 ? 1 : 0)}
            width="2"
            height="2"
            fill="#27272a"
          />
          <rect
            x="14"
            y={7 + bodyDrop - (walkFrame === 1 ? 1 : 0)}
            width="1"
            height="1"
            fill="#27272a"
          />
          <PixelLegs y={13} walkFrame={walkFrame} color="#18181b" sleep={isSleep} />
        </>
      )}
    </svg>
  )
}
