// When a nightly memory tidy-up's failures turn it off, and which reach the owner: only runs since
// the owner last turned it on count, so an old streak never ends a new one.
import { botTidyUp } from '../../shared/bots/bot-tidy-up'
import type { Bot } from '../../shared/bot-types'
import { lookFailureIsQuiet } from './bot-look-around-failures'
import type { BotTidyUpState } from './bot-memory-tidy-up'

export const TIDY_FAILURE_LIMIT = 3
const DAY_MS = 86_400_000

// Sleep interruptions also cost provider calls. Count them toward scheduled admission.
export function tidyRetryAllowed(
  state: BotTidyUpState,
  bot: Pick<Bot, 'tidyUp'>,
  now: number
): boolean {
  const streak = tidyFailures(state, bot)
  const last = streak.at(-1)
  return (
    !last ||
    (streak.length < TIDY_FAILURE_LIMIT &&
      now - (last.endedAt ?? last.startedAt) >= DAY_MS * 2 ** (streak.length - 1))
  )
}

export function tidyFailures(state: BotTidyUpState, bot: Pick<Bot, 'tidyUp'>) {
  const { runs } = tidyUpRunsSinceOn(state, bot)
  return runs.slice(runs.findLastIndex((run) => !run.error) + 1)
}

/** Its runs since the owner last turned it on: a streak of failures from before never counts. */
export function tidyUpRunsSinceOn(state: BotTidyUpState, bot: Pick<Bot, 'tidyUp'>): BotTidyUpState {
  const since = botTidyUp(bot).since ?? 0
  return { ...state, runs: state.runs.filter((run) => run.startedAt >= since) }
}

/** Whether Tavro, not the owner, turned it off: the error it stopped on, else null. */
export function tidyUpTurnedOff(state: BotTidyUpState, bot: Pick<Bot, 'tidyUp'>): string | null {
  return !botTidyUp(bot).on && tidyFailures(state, bot).length >= TIDY_FAILURE_LIMIT
    ? (state.runs.at(-1)?.error ?? null)
    : null
}

/** A failed run the owner needn't hear of: its streak since Tidy-up was turned on already alerted. */
export function tidyUpFailureIsQuiet(
  state: BotTidyUpState,
  bot: Pick<Bot, 'tidyUp'>,
  sessionId: string
): boolean {
  return lookFailureIsQuiet(tidyUpRunsSinceOn(state, bot), sessionId)
}
