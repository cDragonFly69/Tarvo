import { failedPrecheckResult, runAutomationPrecheck } from './precheck-runner'
import { isDeepStrictEqual } from 'node:util'
import type { Automation } from '../../../shared/automations/automation-definition'
import type {
  AutomationRun,
  AutomationPrecheckResult
} from '../../../shared/automations/history/automation-run'
import type { Store } from '../../persistence/loading-store/store'
import type { AutomationRunWriter } from '../run-history/run-writer'
import type {
  AutomationBotLauncher,
  AutomationLauncher,
  AutomationMainLauncher
} from '../launch/automation-launch'
import type { AutomationLaunchContext } from './automation-launch-runner'
import { AutomationDispatchRefusedError, runAutomationLaunch } from './automation-launch-runner'
import type {
  AutomationRepoRunTarget,
  AutomationRunTargetResult
} from '../ownership/run-target-resolution'
import type { AutomationBotRunTarget } from '../bot-run-target'
import { describeScheduledRefusal } from './dispatch-refusal'
import {
  automationRunFailure,
  type AutomationRunFailure
} from '../../../shared/automations/history/automation-run-failure-copy'
import {
  isTavrodFencedAutomation,
  TAVROD_FENCED_AUTOMATION
} from '../ownership/tavrod-fenced-automation'
import { AutomationDispatchCancelledError } from './automation-dispatch-cancelled-error'
import { isTuiAgent } from '../../../shared/agent-launch/catalog/tui-agent-config'
import {
  botAutomationWorkHoursHoldViaRust,
  BotAutomationDeferredError
} from '../bot-automation-work-hours'
import { fromRustFailurePayload } from '../rust-automation-execution-client'
import {
  automationDispatchDefinition,
  automationDispatchDestination,
  runAutomationDispatchPreflightViaRust
} from './automation-dispatch-preflight'

export { AutomationDispatchCancelledError }

const UNSUPPORTED_AUTOMATION_AGENT_MESSAGE =
  "This automation's agent is no longer supported. Edit the automation to pick another agent."

type RunTarget = Extract<AutomationRunTargetResult, { ok: true }>

type DispatchContext = Pick<
  AutomationLaunchContext,
  'runPrecheck' | 'markDispatchResult' | 'watchRun'
> & {
  store: Store
  runs: AutomationRunWriter
  isActive(): boolean
  /** Read at each check: a window graph can close while the claim is acknowledged. */
  launcher(): AutomationLauncher | null
  botDispatcher: AutomationBotLauncher | null
  chatDispatcher?: AutomationLauncher | null
  resolveTarget(automation: Automation): AutomationRunTargetResult
  /** A claimed run skipped before launch; repeats of one refusal fold before the claim. */
  onRunRefused?(automation: Automation, error: string): void
}

/** Claim durably, then recheck everything that an acknowledgement wait can invalidate. */
export async function requestAutomationDispatch(
  ctx: DispatchContext,
  automation: Automation,
  run: AutomationRun,
  expectedTarget: AutomationRunTargetResult
): Promise<AutomationRun> {
  const expectedDefinition = structuredClone(automationDispatchDefinition(automation))
  const expectedDestination = expectedTarget.ok
    ? automationDispatchDestination(expectedTarget)
    : undefined
  const readRun = (): AutomationRun => {
    if (!ctx.isActive()) {
      throw new AutomationDispatchCancelledError(
        'Tavro stopped before this automation could launch.'
      )
    }
    const current = ctx.store.listAutomationRuns(automation.id).find((entry) => entry.id === run.id)
    if (!current || !ctx.store.listAutomations().some((entry) => entry.id === automation.id)) {
      throw new AutomationDispatchCancelledError(
        'The automation was removed before it could launch.'
      )
    }
    // A refusal row would change the fenced export; restart strands the run instead.
    if (isTavrodFencedAutomation(ctx.store, automation)) {
      throw new AutomationDispatchCancelledError(TAVROD_FENCED_AUTOMATION)
    }
    return current
  }
  const resolveCurrentTarget = (): AutomationRunTargetResult => {
    const current = ctx.store.listAutomations().find((entry) => entry.id === automation.id)
    if (!current || !isDeepStrictEqual(expectedDefinition, automationDispatchDefinition(current))) {
      return { ok: false, ...automationRunFailure('automationChanged') }
    }
    const target = ctx.resolveTarget(current)
    if (
      target.ok &&
      expectedDestination &&
      !isDeepStrictEqual(expectedDestination, automationDispatchDestination(target))
    ) {
      return { ok: false, ...automationRunFailure('destinationChanged') }
    }
    return target
  }
  const refuse = (failure: AutomationRunFailure) => {
    ctx.onRunRefused?.(automation, failure.error)
    return ctx.runs.updateRun({
      runId: run.id,
      status: 'skipped_unavailable',
      workspaceId: automation.workspaceId,
      ...failure
    })
  }
  const returnDurable = async (current: AutomationRun) => {
    await ctx.store.flushPendingOrThrowAsync({ drainToStableGeneration: false })
    return current
  }
  const defer = (failure: AutomationRunFailure) =>
    ctx.runs.updateRun({
      runId: run.id,
      status: 'pending',
      workspaceId: automation.workspaceId,
      ...failure
    })

  const checkPreflight = async (
    expectedStatus: 'pending' | 'dispatching',
    opts: { checkWslStopped: boolean; checkLaunchers: boolean }
  ): Promise<
    { ok: true; run: AutomationRun; target: RunTarget } | { ok: false; settled: AutomationRun }
  > => {
    const currentRun = ctx.store
      .listAutomationRuns(automation.id)
      .find((entry) => entry.id === run.id)
    const { decision, target: resolvedTarget } = await runAutomationDispatchPreflightViaRust({
      store: ctx.store,
      automation,
      expectedDefinition,
      expectedDestination,
      isActive: ctx.isActive,
      resolveTarget: ctx.resolveTarget,
      launcher: ctx.launcher,
      botDispatcher: ctx.botDispatcher,
      chatDispatcher: ctx.chatDispatcher,
      expectedStatus,
      currentRun,
      ...opts
    })
    if (decision.outcome === 'cancel') {
      throw new AutomationDispatchCancelledError(
        decision.cancelReason ?? 'Tavro stopped before this automation could launch.'
      )
    }
    if (decision.outcome === 'already_settled') {
      return { ok: false, settled: await returnDurable(currentRun!) }
    }
    if (decision.outcome === 'refuse' || !resolvedTarget.ok) {
      return {
        ok: false,
        settled: await refuse(
          decision.failure
            ? fromRustFailurePayload(decision.failure)
            : automationRunFailure('noDispatchHost')
        )
      }
    }
    return { ok: true, run: currentRun!, target: resolvedTarget }
  }

  const initial = await checkPreflight('pending', { checkWslStopped: true, checkLaunchers: true })
  if (!initial.ok) {
    return initial.settled
  }
  run = initial.run
  let target: RunTarget = initial.target
  const workHoursHold = await botAutomationWorkHoursHoldViaRust(target, run)
  if (workHoursHold) {
    return defer(workHoursHold)
  }
  await ctx.runs.updateRun({
    runId: run.id,
    status: 'dispatching',
    workspaceId: automation.workspaceId,
    error: null
  })

  const claimed = await checkPreflight('dispatching', {
    checkWslStopped: false,
    checkLaunchers: false
  })
  if (!claimed.ok) {
    return claimed.settled
  }
  run = claimed.run
  target = claimed.target
  const lateWorkHoursHold = await botAutomationWorkHoursHoldViaRust(target, run)
  if (lateWorkHoursHold) {
    return defer(lateWorkHoursHold)
  }
  // Launch in main, rechecking what a long precheck can invalidate.
  const launchInMain = <Target extends RunTarget>(
    launchTarget: Target,
    dispatcher: AutomationMainLauncher<Target>,
    sameKind: (latest: RunTarget) => latest is Target
  ) =>
    runAutomationLaunch({
      ...ctx,
      automation,
      run,
      target: launchTarget,
      // The status check and the store write share one synchronous step, so a settled run stays settled.
      transition: (result) => {
        const current = readRun()
        return current.status === 'dispatching'
          ? { applied: true, run: ctx.runs.updateRun({ runId: run.id, ...result }) }
          : { applied: false, run: returnDurable(current) }
      },
      dispatcher: async (request) => {
        if (readRun().status !== 'dispatching') {
          throw new AutomationDispatchCancelledError(
            'The run changed before its agent could launch.'
          )
        }
        // Saved automations can name a removed agent (Gemini CLI); refuse before either surface looks it up.
        if (!isTuiAgent(automation.agentId)) {
          throw new Error(UNSUPPORTED_AUTOMATION_AGENT_MESSAGE)
        }
        const latestTarget = resolveCurrentTarget()
        if (!latestTarget.ok) {
          if ('bot' in launchTarget) {
            ctx.onRunRefused?.(automation, latestTarget.error)
          }
          // A bot paused or removed during the precheck skips the run, as it would at the claim.
          const { ok: _ok, ...failure } = latestTarget
          throw 'bot' in launchTarget
            ? new AutomationDispatchRefusedError(failure)
            : new AutomationDispatchCancelledError(latestTarget.error)
        }
        // Recheck WSL moves after a potentially long precheck so refusal remains a skip.
        const latestRefusal = describeScheduledRefusal({
          target: latestTarget,
          canDispatch: true
        })
        if (latestRefusal) {
          throw new AutomationDispatchRefusedError(latestRefusal)
        }
        if ((await botAutomationWorkHoursHoldViaRust(latestTarget, run)) && 'bot' in latestTarget) {
          throw new BotAutomationDeferredError('botOutsideWorkHours', latestTarget.bot.name)
        }
        // The destination check already refuses a changed kind; this narrows the type.
        if (!sameKind(latestTarget)) {
          throw new AutomationDispatchCancelledError(
            'The automation destination changed before this run could launch.'
          )
        }
        return dispatcher({ ...request, target: latestTarget })
      }
    })
  if ('bot' in target) {
    return ctx.botDispatcher
      ? launchInMain(
          target,
          ctx.botDispatcher,
          (latest): latest is AutomationBotRunTarget => 'bot' in latest
        )
      : refuse(automationRunFailure('noDispatchHost'))
  }
  const dispatcher = automation.surface === 'chat' ? ctx.chatDispatcher : ctx.launcher()
  return dispatcher
    ? launchInMain(
        target,
        dispatcher,
        (latest): latest is AutomationRepoRunTarget => 'repo' in latest
      )
    : refuse(automationRunFailure('noDispatchHost'))
}

export async function runAutomationRequestPrecheck(
  store: Store,
  automationId: string,
  runId: string,
  resolveTarget: (automation: Automation) => AutomationRunTargetResult
): Promise<AutomationPrecheckResult | null> {
  const automation = store.listAutomations().find((entry) => entry.id === automationId)
  if (!automation) {
    throw new Error('Automation not found.')
  }
  const run = store.listAutomationRuns(automationId).find((entry) => entry.id === runId)
  if (!run) {
    throw new Error('Automation run not found.')
  }
  if (run.trigger !== 'scheduled' || !automation.precheck) {
    return null
  }
  const target = resolveTarget(automation)
  if (!target.ok) {
    return failedPrecheckResult(automation.precheck, Date.now(), target.error)
  }
  return await runAutomationPrecheck({
    precheck: automation.precheck,
    target:
      automation.executionTargetType === 'ssh'
        ? { type: 'ssh', cwd: target.cwd, connectionId: automation.executionTargetId }
        : { type: 'local', cwd: target.cwd }
  })
}
