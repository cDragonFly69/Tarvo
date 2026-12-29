import type {
  NativeChatActivityActionHint,
  NativeChatActivityPhase
} from './native-chat-activity-phase'
import type { ThinkingOrbVariant } from './thinking-orbs-engine'

/**
 * All 24 monochrome pure-SVG+CSS Circle Loaders adapted from Domi Kissi
 * (https://circleloaders.dominikakissi.com/), mapped 1-to-1 onto Claude's
 * 24 live activity states.
 */
export const CLAUDE_CIRCLE_LOADER_IDS = [
  'latitude',
  'meridian',
  'cascade',
  'venetian',
  'gyroscope',
  'scanline',
  'radar',
  'orbit',
  'constellation',
  'aperture',
  'iris',
  'gooey',
  'volute',
  'tunnel',
  'escapement',
  'tide',
  'corona',
  'lissajous',
  'halftone',
  'waveform',
  'rotor',
  'moire',
  'cardioid',
  'helix'
] as const

export type ClaudeCircleLoaderId = (typeof CLAUDE_CIRCLE_LOADER_IDS)[number]

export type ClaudeCircleLoaderMeta = {
  id: ClaudeCircleLoaderId
  phase: NativeChatActivityPhase
  variant: ThinkingOrbVariant
  actionHint?: NativeChatActivityActionHint
  stateKey: string
  meaning: string
}

export const CLAUDE_CIRCLE_LOADER_REGISTRY: readonly ClaudeCircleLoaderMeta[] = [
  {
    id: 'latitude',
    phase: 'reasoning',
    variant: 'default',
    stateKey: 'reasoning:default',
    meaning: 'Thinking / reasoning'
  },
  {
    id: 'meridian',
    phase: 'reasoning',
    variant: 'twins',
    stateKey: 'reasoning:twins',
    meaning: 'Planning / reviewing / todo'
  },
  {
    id: 'cascade',
    phase: 'working',
    variant: 'default',
    stateKey: 'working:default',
    meaning: 'Running shell commands / builds'
  },
  {
    id: 'venetian',
    phase: 'working',
    variant: 'default',
    actionHint: 'edit',
    stateKey: 'working:default:edit',
    meaning: 'Editing / writing files'
  },
  {
    id: 'gyroscope',
    phase: 'working',
    variant: 'gyro',
    stateKey: 'working:gyro',
    meaning: 'MCP / external tool / drafting'
  },
  {
    id: 'scanline',
    phase: 'searching',
    variant: 'default',
    stateKey: 'searching:default',
    meaning: 'Reading / grepping / listing files'
  },
  {
    id: 'radar',
    phase: 'searching',
    variant: 'lighthouse',
    stateKey: 'searching:lighthouse',
    meaning: 'Web search / web fetch'
  },
  {
    id: 'orbit',
    phase: 'background',
    variant: 'default',
    stateKey: 'background:default',
    meaning: 'Background task / shell'
  },
  {
    id: 'constellation',
    phase: 'background',
    variant: 'spiral',
    stateKey: 'background:spiral',
    meaning: 'Subagents / multi-agent'
  },
  {
    id: 'aperture',
    phase: 'compacting',
    variant: 'default',
    stateKey: 'compacting:default',
    meaning: 'Compacting context'
  },
  {
    id: 'iris',
    phase: 'compacting',
    variant: 'squeeze',
    stateKey: 'compacting:squeeze',
    meaning: 'Compressing / squeezing'
  },
  {
    id: 'gooey',
    phase: 'compacting',
    variant: 'fuse',
    stateKey: 'compacting:fuse',
    meaning: 'Merging / fusing summary'
  },
  {
    id: 'volute',
    phase: 'retrying',
    variant: 'default',
    stateKey: 'retrying:default',
    meaning: 'Retrying / reconnecting'
  },
  {
    id: 'tunnel',
    phase: 'retrying',
    variant: 'surge',
    stateKey: 'retrying:surge',
    meaning: 'Recovery surge / retry attempt ≥ 2'
  },
  {
    id: 'escapement',
    phase: 'waiting',
    variant: 'default',
    stateKey: 'waiting:default',
    meaning: 'Waiting / approval / rate limit'
  },
  {
    id: 'tide',
    phase: 'idle',
    variant: 'default',
    stateKey: 'idle:default',
    meaning: 'Connecting / starting'
  },
  {
    id: 'corona',
    phase: 'idle',
    variant: 'blink',
    stateKey: 'idle:blink',
    meaning: 'Idle / standing by'
  },
  {
    id: 'lissajous',
    phase: 'using',
    variant: 'default',
    stateKey: 'using:default',
    meaning: 'Browser / CUA general'
  },
  {
    id: 'halftone',
    phase: 'using',
    variant: 'tap',
    stateKey: 'using:tap',
    meaning: 'Browser tap / click'
  },
  {
    id: 'waveform',
    phase: 'using',
    variant: 'scroll',
    stateKey: 'using:scroll',
    meaning: 'Browser scroll'
  },
  {
    id: 'rotor',
    phase: 'using',
    variant: 'type',
    stateKey: 'using:type',
    meaning: 'Browser typing / input'
  },
  {
    id: 'moire',
    phase: 'using',
    variant: 'zoom',
    stateKey: 'using:zoom',
    meaning: 'Browser zoom'
  },
  {
    id: 'cardioid',
    phase: 'using',
    variant: 'snap',
    stateKey: 'using:snap',
    meaning: 'Browser screenshot / snap'
  },
  {
    id: 'helix',
    phase: 'using',
    variant: 'record',
    stateKey: 'using:record',
    meaning: 'Browser record'
  }
] as const

export function resolveClaudeCircleLoaderId(
  phase: NativeChatActivityPhase,
  variant?: ThinkingOrbVariant,
  actionHint?: NativeChatActivityActionHint
): ClaudeCircleLoaderId {
  switch (phase) {
    case 'reasoning':
      return variant === 'twins' ? 'meridian' : 'latitude'
    case 'working':
      if (variant === 'gyro') {
        return 'gyroscope'
      }
      return actionHint === 'edit' ? 'venetian' : 'cascade'
    case 'searching':
      return variant === 'lighthouse' ? 'radar' : 'scanline'
    case 'background':
      return variant === 'spiral' ? 'constellation' : 'orbit'
    case 'compacting':
      if (variant === 'squeeze') {
        return 'iris'
      }
      if (variant === 'fuse') {
        return 'gooey'
      }
      return 'aperture'
    case 'retrying':
      return variant === 'surge' ? 'tunnel' : 'volute'
    case 'waiting':
      return 'escapement'
    case 'idle':
      return variant === 'blink' ? 'corona' : 'tide'
    case 'using':
      switch (variant) {
        case 'tap':
          return 'halftone'
        case 'scroll':
          return 'waveform'
        case 'type':
          return 'rotor'
        case 'zoom':
          return 'moire'
        case 'snap':
          return 'cardioid'
        case 'record':
          return 'helix'
        default:
          return 'lissajous'
      }
  }
}
