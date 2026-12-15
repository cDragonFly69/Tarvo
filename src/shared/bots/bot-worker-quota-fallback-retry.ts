// Safe retry command and structured parameters for continuing a quota-stopped worker.
import {
  antigravityGatewayAccountId,
  subscriptionAccountId
} from '../cc-switch/cc-switch-subscriptions'
import { isCcSwitchProviderId } from '../cc-switch/cc-switch-types'
import { WorkerStartParams } from '../rpc-contract/orchestration/orchestration-worker-start-params'
import type {
  BotWorkerQuotaFallbackChoice,
  BotWorkerQuotaFallbackRetryTarget
} from './bot-worker-quota-fallback-retry-types'

export type {
  BotWorkerQuotaFallbackRetryTarget,
  BotWorkerQuotaFallbackChoice
} from './bot-worker-quota-fallback-retry-types'

const AGENT = /^[a-z0-9][a-z0-9-]{0,31}$/
const ACCOUNT = /^[A-Za-z0-9_-]{1,128}$/
const EFFORT = /^[a-z0-9][a-z0-9_-]{0,31}$/i
const IDENTIFIER = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,191}$/
const MODEL = /^[A-Za-z0-9][A-Za-z0-9 ._:@+()/-]{0,127}$/
const WORKTREE = /^[A-Za-z0-9][A-Za-z0-9 ._:@+()/:-]{0,255}$/
const SERVER = /^[A-Za-z0-9][A-Za-z0-9 ._:@+()/=-]{0,255}$/
const SHELL_SAFE = /^[A-Za-z0-9_@%+=:,./-]+$/

function check(condition: boolean, message: string): void {
  if (!condition) {
    throw new Error(message)
  }
}

/** Strictly rejects anything that is not a well-formed identifier for the selected route. */
export function validateBotWorkerQuotaFallbackChoice(
  choice: BotWorkerQuotaFallbackChoice
): string | null {
  if (!AGENT.test(choice.agent)) {
    return 'Invalid agent id.'
  }
  if (!MODEL.test(choice.model)) {
    return 'Invalid model id.'
  }
  if (
    choice.effort !== undefined &&
    (!EFFORT.test(choice.effort) || choice.effort.toLowerCase() === 'default')
  ) {
    return 'Invalid effort level.'
  }
  if (choice.providerId !== undefined && !isCcSwitchProviderId(choice.providerId)) {
    return 'Invalid provider id.'
  }
  if (choice.accountId !== undefined) {
    if (!ACCOUNT.test(choice.accountId)) {
      return 'Invalid account id.'
    }
    if (!choice.providerId) {
      return 'Account id requires a provider id.'
    }
    const derived =
      subscriptionAccountId(choice.providerId) ?? antigravityGatewayAccountId(choice.providerId)
    if (derived !== choice.accountId) {
      return 'Account id does not match provider id.'
    }
  }
  return null
}

function assertChoice(choice: BotWorkerQuotaFallbackChoice): void {
  const error = validateBotWorkerQuotaFallbackChoice(choice)
  check(error === null, error ?? 'Invalid fallback choice.')
}

function safeIdentifier(value: string, label: string, pattern: RegExp): string {
  check(pattern.test(value), `Invalid ${label}.`)
  return value
}

function sanitizeTitle(value: string): string {
  let out = ''
  for (const ch of value) {
    const code = ch.codePointAt(0) ?? 0
    out += code < 32 || code === 127 ? ' ' : ch
  }
  return out.replace(/\s+/g, ' ').trim().slice(0, 200) || 'the stopped worker'
}

/** Quotes one shell argument safely; safe tokens stay bare for readable commands. */
export function shellQuoteArg(value: string): string {
  check(!value.includes('\0'), 'Invalid shell argument.')
  return SHELL_SAFE.test(value) ? value : `'${value.replaceAll("'", `'\\''`)}'`
}

/** Builds and validates the structured worker-start params that continue the worker. */
export function botWorkerQuotaFallbackStartParams(
  target: BotWorkerQuotaFallbackRetryTarget
): BotWorkerQuotaFallbackRetryParams {
  assertChoice(target.choice)
  const { choice } = target
  const from = safeIdentifier(target.from, 'caller handle', IDENTIFIER)
  const task = safeIdentifier(target.taskId, 'task id', IDENTIFIER)
  const retryOf = safeIdentifier(target.dispatchId, 'dispatch id', IDENTIFIER)
  const worktree = safeIdentifier(target.worktree, 'worktree', WORKTREE)
  const on = target.on === undefined ? undefined : safeIdentifier(target.on, 'server', SERVER)
  const params: BotWorkerQuotaFallbackRetryParams = {
    from,
    task,
    retryOf,
    worktree,
    ...(on ? { on } : {}),
    agent: choice.agent,
    model: choice.model,
    ...(choice.effort ? { effort: choice.effort } : {}),
    ...(choice.providerId ? { providerId: choice.providerId } : {}),
    ...(choice.accountId ? { accountId: choice.accountId } : {})
  }
  const parsed = WorkerStartParams.safeParse(params)
  if (!parsed.success) {
    throw new Error(parsed.error.issues[0]?.message ?? 'Invalid retry parameters.')
  }
  return params
}

type BotWorkerQuotaFallbackRetryParams = {
  from: string
  task: string
  retryOf: string
  worktree: string
  on?: string
  agent: string
  model: string
  effort?: string
  providerId?: string
  accountId?: string
}

/** The exact CLI command the bot runs to continue the worker with the selected route. */
export function botWorkerQuotaFallbackCommand(target: BotWorkerQuotaFallbackRetryTarget): string {
  const params = botWorkerQuotaFallbackStartParams(target)
  const args = [
    'tavro',
    'orchestration',
    'worker-start',
    '--from',
    params.from,
    '--task',
    params.task,
    '--retry-of',
    params.retryOf,
    '--worktree',
    params.worktree,
    ...(params.on ? ['--on', params.on] : []),
    '--agent',
    params.agent,
    '--model',
    params.model,
    ...(params.effort ? ['--effort', params.effort] : []),
    ...(params.providerId ? ['--provider-id', params.providerId] : []),
    ...(params.accountId ? ['--account-id', params.accountId] : [])
  ]
  return args.map(shellQuoteArg).join(' ')
}

/** The owner comment that wakes the bot chat and tells it the validated retry payload and command. */
export function botWorkerQuotaFallbackComment(input: {
  taskTitle: string
  target: BotWorkerQuotaFallbackRetryTarget
}): string {
  const target = input.target
  const choice = target.choice
  const params = botWorkerQuotaFallbackStartParams(target)
  const command = botWorkerQuotaFallbackCommand(target)
  const providerName = choice.providerName ? sanitizeTitle(choice.providerName) : undefined
  const accountName = choice.accountName ? sanitizeTitle(choice.accountName) : undefined
  const providerLine =
    choice.providerId || providerName
      ? `- Provider: ${JSON.stringify(providerName ?? choice.providerId)}${choice.providerId ? ` (providerId: ${choice.providerId})` : ''}`
      : null
  const accountLine =
    choice.accountId || accountName
      ? `- Account: ${JSON.stringify(accountName ?? choice.accountId)}${choice.accountId ? ` (accountId: ${choice.accountId})` : ''}`
      : null
  return [
    `Quota fallback for worker ${JSON.stringify(sanitizeTitle(input.taskTitle))} (dispatch:${params.retryOf}): continue the work now with the settings below instead of waiting for the original quota to reset.`,
    ...(providerLine ? [providerLine] : []),
    ...(accountLine ? [accountLine] : []),
    `- Agent: ${params.agent}`,
    `- Model: ${params.model}`,
    ...(params.effort ? [`- Effort: ${params.effort}`] : []),
    `Retry the failed dispatch with \`${command}\` from this chat, and do not ask me to repeat the configuration.`,
    `[quota-fallback] ${JSON.stringify(params)}`
  ].join('\n')
}
