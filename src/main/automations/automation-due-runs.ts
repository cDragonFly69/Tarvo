// One scheduler tick: each automation whose time came, a wait at its deadline or expiry included.
import type { Automation } from '../../shared/automations/automation-definition'
import { AutomationDispatchCancelledError } from './dispatch/automation-dispatch-cancelled-error'
import { recordUnevaluableAutomation } from './dispatch/dispatch-refusal'
import { runScheduledOccurrence, type AutomationTriggerRunContext } from './automation-trigger-runs'
import { botAutomationWorkHoursHoldViaRust } from './bot-automation-work-hours'
import {
  evaluateAutomationDueWindowViaRust,
  toRustDueRunWindowInput
} from './rust-automation-rules-client'

/** Runs what is due, in list order; a malformed one never stops the rest. */
export async function runDueAutomations(input: {
  ctx: AutomationTriggerRunContext
  now: number
  /** False once the service stops or restarts; nothing more starts. */
  isActive: () => boolean
  captureTarget: (listed: Automation) => Automation
}): Promise<void> {
  const { ctx, now } = input
  for (const automation of ctx.store.listAutomations()) {
    if (!input.isActive()) {
      break
    }
    const runs = ctx.store.listAutomationRuns(automation.id)
    const hasPendingBotRuns =
      automation.enabled &&
      Boolean(automation.bot) &&
      runs.some((entry) => entry.status === 'pending' && entry.trigger !== 'manual')
    if (
      !hasPendingBotRuns &&
      !automation.once &&
      (!automation.enabled || automation.nextRunAt > now)
    ) {
      continue
    }
    let decision
    try {
      decision = await evaluateAutomationDueWindowViaRust(
        toRustDueRunWindowInput({
          automation,
          runs,
          now,
          wakeGateDelayMs: ctx.wakeGateDelayMs
        })
      )
    } catch (error) {
      if (
        !(error instanceof AutomationDispatchCancelledError) &&
        input.isActive() &&
        ctx.store.listAutomations().some((current) => current.id === automation.id)
      ) {
        await recordUnevaluableAutomation({ runs: ctx.runs, automation, error })
      }
      continue
    }

    if (automation.enabled && automation.bot && decision.deferredRunIds.length > 0) {
      const deferredSet = new Set(decision.deferredRunIds)
      for (const run of runs.filter((entry) => deferredSet.has(entry.id))) {
        if (!input.isActive()) {
          return
        }
        try {
          const target = ctx.resolveTarget(automation)
          if (await botAutomationWorkHoursHoldViaRust(target, run, now)) {
            continue
          }
          // A paused bot or an unavailable host remains governed by the original dispatch checks.
          if (await ctx.describeRefusal(target)) {
            continue
          }
          await ctx.dispatch(input.captureTarget(automation), run, target)
        } catch (error) {
          if (!(error instanceof AutomationDispatchCancelledError) && input.isActive()) {
            await ctx.runs.updateRun({
              runId: run.id,
              status: 'dispatch_failed',
              error: error instanceof Error ? error.message : String(error)
            })
          }
        }
      }
    }
    if (decision.removeFinishedWait && (await removeFinishedWait(ctx, automation.id))) {
      continue
    }
    if (!decision.due) {
      continue
    }
    try {
      await (automation.once
        ? runOnceDue(ctx, automation.id, now)
        : runScheduledOccurrence(ctx, input.captureTarget(automation), now, decision))
    } catch (error) {
      if (
        !(error instanceof AutomationDispatchCancelledError) &&
        input.isActive() &&
        ctx.store.listAutomations().some((current) => current.id === automation.id)
      ) {
        await recordUnevaluableAutomation({ runs: ctx.runs, automation, error })
      }
    }
  }
}

/** A wait goes once its one run has finished, however it ended; true when it went. */
async function removeFinishedWait(
  ctx: AutomationTriggerRunContext,
  automationId: string
): Promise<boolean> {
  if (!ctx.once) {
    return false
  }
  try {
    await ctx.once.remove(automationId)
    return true
  } catch (error) {
    console.warn('[automations] could not remove a finished wait:', error)
    return false
  }
}

/**
 * A wait at its deadline runs once, knowing the deadline came first; one with no deadline expires
 * unrun. Claimed in the automation's lane, so an event admitted there first wins and this starts nothing.
 */
export async function runOnceDue(
  ctx: AutomationTriggerRunContext,
  automationId: string,
  now: number
): Promise<void> {
  const admitted = await ctx.inLane(automationId, async () => {
    const automation = ctx.store.listAutomations().find((entry) => entry.id === automationId)
    if (!automation?.once) {
      return null
    }
    const decision = await evaluateAutomationDueWindowViaRust(
      toRustDueRunWindowInput({
        automation,
        runs: ctx.store.listAutomationRuns(automationId),
        now,
        wakeGateDelayMs: ctx.wakeGateDelayMs
      })
    )
    if (decision.action === 'once_expire') {
      await ctx.once?.expire(automation)
      return null
    }
    if (decision.action !== 'once_run_deadline' || decision.dueAt === undefined) {
      return null
    }
    const dueAt = decision.dueAt
    const target = ctx.resolveTarget(automation)
    const refusal = await ctx.describeRefusal(target)
    // A refused deadline run claims nothing, so the next tick tries again.
    if (refusal && (await ctx.runs.repeatSkip(automationId, refusal.error, dueAt))) {
      return null
    }
    const run = await ctx.runs.createRun(automation, dueAt, 'scheduled')
    return { automation, run, target }
  })
  if (admitted) {
    await ctx.dispatch(admitted.automation, admitted.run, admitted.target)
  }
}
