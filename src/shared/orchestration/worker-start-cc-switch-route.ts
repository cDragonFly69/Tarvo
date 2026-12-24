// Validates and builds the CC Switch route a worker-start uses to run on a chosen provider/account.
import {
  antigravityGatewayAccountId,
  subscriptionAccountId
} from '../cc-switch/cc-switch-subscriptions'
import {
  isCcSwitchApp,
  isCcSwitchProviderId,
  isCcSwitchRoute,
  type CcSwitchRoute
} from '../cc-switch/cc-switch-types'

const ACCOUNT_ID = /^[A-Za-z0-9_-]{1,128}$/

export type WorkerStartCcSwitchRouteInput = {
  agent?: string | null
  model?: string | null
  effort?: string | null
  providerId?: string | null
  accountId?: string | null
}

/** The route for a structured worker, or undefined when no provider/account was selected. */
export function resolveWorkerStartCcSwitchRoute(
  input: WorkerStartCcSwitchRouteInput
): CcSwitchRoute | undefined {
  if (input.providerId == null && input.accountId == null) {
    return undefined
  }
  const providerId = input.providerId?.trim()
  const accountId = input.accountId?.trim()
  if (!providerId) {
    throw new Error('--account-id requires --provider-id.')
  }
  if (!isCcSwitchProviderId(providerId)) {
    throw new Error('Invalid --provider-id.')
  }
  if (!input.agent || !isCcSwitchApp(input.agent) || input.agent === 'dsh') {
    throw new Error('--provider-id requires a CC Switch agent: claude, codex or antigravity.')
  }
  if (!input.model) {
    throw new Error('--provider-id requires --model.')
  }
  const derived = subscriptionAccountId(providerId) ?? antigravityGatewayAccountId(providerId)
  if (accountId !== undefined && accountId !== '') {
    if (!ACCOUNT_ID.test(accountId)) {
      throw new Error('Invalid --account-id.')
    }
    if (derived !== accountId) {
      throw new Error('--account-id does not match --provider-id.')
    }
  }
  const route: CcSwitchRoute = {
    app: input.agent,
    providerId,
    model: input.model,
    ...(input.effort ? { effort: input.effort } : {})
  }
  if (!isCcSwitchRoute(route)) {
    throw new Error('The selected provider, model or effort is not a valid CC Switch route.')
  }
  return route
}
