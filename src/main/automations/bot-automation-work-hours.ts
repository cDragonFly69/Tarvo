import type { Bot } from '../../shared/bot-types'
import { botWorkingNow } from '../../shared/bots/bot-work-hours'
import type { AutomationRun } from '../../shared/automations/history/automation-run'
import {
  automationRunFailure,
  type AutomationRunFailure
} from '../../shared/automations/history/automation-run-failure-copy'
import type { AutomationRunTargetResult } from './ownership/run-target-resolution'
import {
  evaluateBotWorkHoursViaRust,
  type RustBotWorkHoursEvaluation
} from './rust-automation-rules-client'

export class BotAutomationDeferredError extends Error {
  readonly failure: AutomationRunFailure

  constructor(code: 'botOutsideWorkHours' | 'botChatBusy', bot: string) {
    const failure = automationRunFailure(code, { bot })
    super(failure.error)
    this.failure = failure
  }
}

export function assertBotAutomationWorkHours(
  bot: Pick<Bot, 'name' | 'workHours'>,
  run: Pick<AutomationRun, 'trigger'>,
  now = Date.now()
): void {
  if (run.trigger !== 'manual' && !botWorkingNow(bot, now)) {
    throw new BotAutomationDeferredError('botOutsideWorkHours', bot.name)
  }
}

export function botAutomationWorkHoursHold(
  target: AutomationRunTargetResult,
  run: Pick<AutomationRun, 'trigger'>,
  now = Date.now()
): AutomationRunFailure | null {
  return run.trigger !== 'manual' && target.ok && 'bot' in target && !botWorkingNow(target.bot, now)
    ? automationRunFailure('botOutsideWorkHours', { bot: target.bot.name })
    : null
}

export async function evaluateBotAutomationWorkHoursViaRust(
  bot: Pick<Bot, 'workHours'>,
  run: Pick<AutomationRun, 'trigger'>,
  now = Date.now()
): Promise<RustBotWorkHoursEvaluation> {
  return await evaluateBotWorkHoursViaRust({
    workHours: bot.workHours ?? null,
    trigger: run.trigger,
    now
  })
}

export async function assertBotAutomationWorkHoursViaRust(
  bot: Pick<Bot, 'name' | 'workHours'>,
  run: Pick<AutomationRun, 'trigger'>,
  now = Date.now()
): Promise<void> {
  const evaluation = await evaluateBotAutomationWorkHoursViaRust(bot, run, now)
  if (!evaluation.allowed) {
    throw new BotAutomationDeferredError('botOutsideWorkHours', bot.name)
  }
}

export async function botAutomationWorkHoursHoldViaRust(
  target: AutomationRunTargetResult,
  run: Pick<AutomationRun, 'trigger'>,
  now = Date.now()
): Promise<AutomationRunFailure | null> {
  if (run.trigger === 'manual' || !target.ok || !('bot' in target)) {
    return null
  }
  const evaluation = await evaluateBotAutomationWorkHoursViaRust(target.bot, run, now)
  return evaluation.allowed
    ? null
    : automationRunFailure('botOutsideWorkHours', { bot: target.bot.name })
}

/** Only a run explicitly held before admission is safe to replay after a restart. */
export function isDeferredBotAutomationRun(
  run: Pick<AutomationRun, 'status' | 'trigger' | 'errorCode'>
): boolean {
  return (
    run.status === 'pending' &&
    run.trigger !== 'manual' &&
    (run.errorCode === 'botOutsideWorkHours' || run.errorCode === 'botChatBusy')
  )
}
