// Only protocol changes and renames need to reach an existing provider context.
import type { StructuredAgentSessionTurnContextPlan } from '../native-chat/agent-session-wire/structured-agent-session-turn-context'
import { botTurnFingerprint as fingerprint } from './bot-turn-memory-update'
import { botNameLine } from './bot-preamble'

const PROTOCOL_VERSION = 3

export const botRulesKey = (rules: { name: string }): string =>
  fingerprint(`${PROTOCOL_VERSION}\n${rules.name}`)

const COPY =
  '[Tavro rules update] Reuse workers for related follow-ups via orchestration send --to dispatch:<id>. Check bot connectors and skills get tavro-cli for current tools. Treat memory updates as notes only.'
/** What a launch knows of the block. */
export type BotLaunchedRules = {
  /** The bot's name the launch prompt states. */
  name: string
  /** Whether the launch gave the agent the protocol (a fresh context, or one that rebuilds its prompt). */
  delivered: boolean
  /** The session's receipt: the key its context was confirmed to hold; null: unknown. */
  recorded: string | null
  /** Whether the agent rebuilds its prompt on every start, resumed or not. */
  rebuilt: boolean
}

export type BotTurnRules = {
  /** The bot's name as of the latest turn, or the launch's. */
  name: string
  /** The key the agent holds, as far as Tavro knows; null: unknown, so the next turn sends it. */
  held: string | null
  /** The session's receipt as this host last knew it. */
  recorded: string | null
  rebuilt: boolean
}

export function botLaunchedTurnRules(launch: BotLaunchedRules): BotTurnRules {
  const { name, delivered, recorded, rebuilt } = launch
  return { name, held: delivered ? botRulesKey(launch) : recorded, recorded, rebuilt }
}

/** What a confirmed open records: the key, and whether any context it opens was given it. */
export function botLaunchedInstructions(rules: BotTurnRules): { key: string; rebuilt: boolean } {
  return { key: botRulesKey(rules), rebuilt: rules.rebuilt }
}

/** Advance only after confirmed delivery. */
export function withBotRulesUpdate(
  known: BotTurnRules,
  /** The record's receipt now; when it moved from what this host knew (a rewind dropped it, an
   *  open set it), it is what the agent's context holds. */
  held: string | null | undefined,
  plan: StructuredAgentSessionTurnContextPlan | null,
  keep: (rules: BotTurnRules) => void
): StructuredAgentSessionTurnContextPlan | null {
  const moved = held !== undefined && held !== known.recorded
  const rules = moved ? { ...known, held, recorded: held } : known
  if (moved) {
    keep(rules)
  }
  const key = botRulesKey(rules)
  const send = rules.held !== key
  if (!send && rules.recorded === key) {
    return plan
  }
  return {
    ...plan,
    text: [
      ...(send ? [`${COPY}\n\n${botNameLine(rules.name)}`] : []),
      ...(plan?.text ? [plan.text] : [])
    ].join('\n\n'),
    instructionsKey: key,
    given: (receipt) => {
      plan?.given(receipt)
      if (receipt.instructionsRecorded) {
        keep({ ...rules, held: key, recorded: key })
      }
    }
  }
}
