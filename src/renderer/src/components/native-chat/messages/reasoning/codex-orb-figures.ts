import {
  THINKING_ORB_VARIANTS,
  isThinkingOrbState,
  type ThinkingOrbState,
  type ThinkingOrbVariant
} from './thinking-orbs-types'
import type { NativeChatActivityOrbLook } from './native-chat-activity-phase'

export type CodexOrb = { state: ThinkingOrbState; variant: ThinkingOrbVariant }

/** All 23 looks of thinkingorbs.com: its 17 cards, with the browser card's 7 actions apart. */
const ORBS_BY_STATE = new Map(
  Object.entries(THINKING_ORB_VARIANTS).flatMap(([state, variants]) =>
    isThinkingOrbState(state)
      ? [[state, variants.map((variant): CodexOrb => ({ state, variant }))] as const]
      : []
  )
)

/** One stable list per orb, so a render that changes nothing keeps its figure. */
const SINGLE = new Map(
  [...ORBS_BY_STATE.values()].flat().map((orb) => [`${orb.state}:${orb.variant}`, [orb]] as const)
)
const IDLE: readonly CodexOrb[] = [{ state: 'idle', variant: 'default' }]

/** The orbs Codex shows for what it is doing; more than one take turns. */
export function codexOrbFigures({
  phase,
  variant = 'default',
  action
}: NativeChatActivityOrbLook): readonly CodexOrb[] {
  if (phase === 'compacting') {
    return ORBS_BY_STATE.get(phase) ?? IDLE
  }
  if (action === 'service') {
    return SINGLE.get('background:default') ?? IDLE
  }
  return SINGLE.get(`${phase}:${variant}`) ?? SINGLE.get(`${phase}:default`) ?? IDLE
}
