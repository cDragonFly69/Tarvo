// Pure policy and ranking for switching a quota-blocked worker to an available route.
import type { WorkerQuotaSwitchPolicy } from '../settings/worker-quota-switch-policy'
import type { BotWorkerQuotaFallbackChoice } from './bot-worker-quota-fallback-retry-types'

export type WorkerQuotaSwitchQuotaBadge = {
  label: string
  remainingPercent: number
}

export type WorkerQuotaSwitchCandidate = {
  /** Stable key for list rendering and selection. */
  key: string
  /** Engine id: claude, codex, antigravity, opencode, cursor, grok, minimax, zcode… */
  agent: string
  providerId?: string
  providerName: string
  accountId?: string
  accountName?: string
  model: string
  effort?: string
  quota: readonly WorkerQuotaSwitchQuotaBadge[]
  /** Lowest reported remaining percent, null when the route has no quota window. */
  remainingPercent: number | null
  exhausted: boolean
  /** The route that hit the limit (not offered as a switch target). */
  current?: boolean
}

export type WorkerQuotaSwitchDecision =
  | {
      action: 'handover'
      candidate: WorkerQuotaSwitchCandidate
      reason: 'same-family' | 'fallback-route'
    }
  | {
      action: 'ask'
      reason: 'policy-ask' | 'no-same-family' | 'no-candidates'
    }

export function workerQuotaCandidateAvailable(candidate: WorkerQuotaSwitchCandidate): boolean {
  if (candidate.exhausted) {
    return false
  }
  return candidate.remainingPercent === null || candidate.remainingPercent > 0
}

function sameFamily(blockAgent: string | null | undefined, candidate: WorkerQuotaSwitchCandidate) {
  return Boolean(blockAgent) && candidate.agent === blockAgent
}

export function workerQuotaCandidateCurrent(
  block: { agent?: string | null; providerLabel?: string | null; model?: string | null },
  candidate: Pick<WorkerQuotaSwitchCandidate, 'agent' | 'providerName' | 'accountName'>
): boolean {
  if (!block.agent || block.agent !== candidate.agent) {
    return false
  }
  const label = block.providerLabel?.trim().toLowerCase()
  if (!label) {
    return false
  }
  return [candidate.providerName, candidate.accountName]
    .filter((value): value is string => Boolean(value))
    .some((value) => value.trim().toLowerCase() === label)
}

/** Quick recommendations: available same-engine accounts first, then other available routes, exhausted last. */
export function rankWorkerQuotaCandidates(input: {
  blockAgent: string | null | undefined
  candidates: readonly WorkerQuotaSwitchCandidate[]
}): WorkerQuotaSwitchCandidate[] {
  const rank = (candidate: WorkerQuotaSwitchCandidate): number => {
    if (candidate.current || !workerQuotaCandidateAvailable(candidate)) {
      return candidate.current ? 4 : 3
    }
    return sameFamily(input.blockAgent, candidate) ? 0 : 1
  }
  const score = (candidate: WorkerQuotaSwitchCandidate) =>
    candidate.remainingPercent === null ? -1 : candidate.remainingPercent
  return [...input.candidates].sort(
    (a, b) => rank(a) - rank(b) || score(b) - score(a) || a.key.localeCompare(b.key)
  )
}

/** The switch action for the active policy: auto handover on a candidate, or ask the owner. */
export function decideWorkerQuotaSwitch(input: {
  policy: WorkerQuotaSwitchPolicy
  blockAgent: string | null | undefined
  candidates: readonly WorkerQuotaSwitchCandidate[]
}): WorkerQuotaSwitchDecision {
  if (input.policy === 'ask') {
    return { action: 'ask', reason: 'policy-ask' }
  }
  const ranked = rankWorkerQuotaCandidates(input)
  const available = ranked.filter(
    (candidate) => !candidate.current && workerQuotaCandidateAvailable(candidate)
  )
  const family = available.find((candidate) => sameFamily(input.blockAgent, candidate))
  if (family) {
    return { action: 'handover', candidate: family, reason: 'same-family' }
  }
  if (input.policy === 'smart') {
    return { action: 'ask', reason: available.length > 0 ? 'no-same-family' : 'no-candidates' }
  }
  const fallback = available[0]
  if (fallback) {
    return { action: 'handover', candidate: fallback, reason: 'fallback-route' }
  }
  return { action: 'ask', reason: 'no-candidates' }
}

/** The route selection sent to the worker handover endpoint. */
export function workerQuotaSwitchChoice(
  candidate: WorkerQuotaSwitchCandidate
): BotWorkerQuotaFallbackChoice {
  const accountId = candidate.accountId?.trim()
  return {
    agent: candidate.agent,
    ...(candidate.providerId ? { providerId: candidate.providerId } : {}),
    ...(accountId ? { accountId } : {}),
    ...(candidate.providerName ? { providerName: candidate.providerName } : {}),
    ...(candidate.accountName ? { accountName: candidate.accountName } : {}),
    model: candidate.model,
    ...(candidate.effort && candidate.effort !== 'default' ? { effort: candidate.effort } : {})
  }
}
