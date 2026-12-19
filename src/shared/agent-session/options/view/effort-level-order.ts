const EFFORT_RANK: ReadonlyMap<string, number> = new Map([
  ['none', 0],
  ['off', 0],
  ['minimal', 1],
  ['low', 2],
  ['medium', 3],
  ['high', 4],
  ['xhigh', 5],
  ['max', 6],
  ['ultra', 7]
])

export const effortLevelRank = (value: string): number | undefined =>
  EFFORT_RANK.get(value.toLowerCase())
const effortRank = effortLevelRank

/** Display order only: agents may report levels highest-first. Unranked entries (Default, Auto,
 *  unknown levels) keep their slots; a known level appended to a listing moves to its rank. */
export function orderEffortLevels<T extends { value: string }>(choices: readonly T[]): T[] {
  const ranked = choices
    .filter((choice) => effortRank(choice.value) !== undefined)
    .sort((a, b) => effortRank(a.value)! - effortRank(b.value)!)
  let next = 0
  return choices.map((choice) =>
    effortRank(choice.value) === undefined ? choice : ranked[next++]!
  )
}

/** Trim a reported effort and drop the unset sentinel so callers can treat it as absent. */
export function effortCandidateValue(value: unknown): string | undefined {
  if (typeof value !== 'string') {
    return undefined
  }
  const trimmed = value.trim()
  return trimmed && trimmed.toLowerCase() !== 'default' ? trimmed : undefined
}

export function matchEffortChoice<T extends { value: string }>(
  choices: readonly T[],
  value: string | undefined | null
): T | undefined {
  const key = typeof value === 'string' ? value.trim().toLowerCase() : ''
  if (!key) {
    return undefined
  }
  return (
    choices.find((choice) => choice.value === value!.trim()) ??
    choices.find((choice) => choice.value.trim().toLowerCase() === key)
  )
}

function rankedChoices<T extends { value: string }>(
  choices: readonly T[]
): { choice: T; rank: number }[] {
  return choices
    .flatMap((choice) => {
      const rank = effortLevelRank(choice.value)
      return rank === undefined ? [] : [{ choice, rank }]
    })
    .sort((a, b) => a.rank - b.rank)
}

function lowestPositiveChoice<T extends { value: string }>(choices: readonly T[]): T | undefined {
  const ranked = rankedChoices(choices)
  return ranked.find((entry) => entry.rank > 0)?.choice ?? ranked[0]?.choice ?? choices[0]
}

export type EffortChoiceResolution<T> = {
  choice: T
  source: 'requested' | 'stepped' | 'default' | 'fallback'
}

/** Keep a supported value, step a ranked value down to the closest supported tier, then use the
 *  caller's supported default or the lowest positive tier so the control always has a real stop. */
export function resolveEffortChoice<T extends { value: string }>(
  choices: readonly T[],
  args: {
    requested?: string | undefined | null
    defaults?: readonly (string | undefined | null)[]
  } = {}
): EffortChoiceResolution<T> | undefined {
  if (choices.length === 0) {
    return undefined
  }
  const { requested, defaults = [] } = args
  const exact = matchEffortChoice(choices, requested)
  if (exact) {
    return { choice: exact, source: 'requested' }
  }
  const requestedKey = effortCandidateValue(requested)
  const requestedRank = requestedKey ? effortLevelRank(requestedKey) : undefined
  if (requestedRank !== undefined) {
    const ranked = rankedChoices(choices)
    const stepped = ranked.toReversed().find((entry) => entry.rank <= requestedRank) ?? ranked[0]
    if (stepped) {
      return { choice: stepped.choice, source: 'stepped' }
    }
  }
  for (const candidate of defaults) {
    const match = matchEffortChoice(choices, candidate)
    if (match) {
      return { choice: match, source: 'default' }
    }
  }
  const fallback = lowestPositiveChoice(choices)
  return fallback ? { choice: fallback, source: 'fallback' } : undefined
}
