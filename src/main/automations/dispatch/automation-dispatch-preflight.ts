import { isDeepStrictEqual } from 'node:util'
import type { Automation } from '../../../shared/automations/automation-definition'
import type { AutomationRun } from '../../../shared/automations/history/automation-run'
import { automationRunFailure } from '../../../shared/automations/history/automation-run-failure-copy'
import { getRepoExecutionHostId } from '../../../shared/execution-host/execution-host'
import type { Store } from '../../persistence/loading-store/store'
import { wslMoveRepoBackoff } from '../../persistence/moving-wsl-projects/orchestration/wsl-move-background-backoff'
import type { AutomationBotLauncher, AutomationLauncher } from '../launch/automation-launch'
import type { AutomationRunTargetResult } from '../ownership/run-target-resolution'
import { isTavrodFencedAutomation } from '../ownership/tavrod-fenced-automation'
import {
  evaluateDispatchPreflightViaRust,
  toRustFailurePayload,
  type RustDispatchPreflightDecision
} from '../rust-automation-execution-client'
import { describeStoppedWslDistroRefusal } from './dispatch-refusal'

type RunTarget = Extract<AutomationRunTargetResult, { ok: true }>

export function automationDispatchDefinition(automation: Automation) {
  const { lastRunAt: _last, updatedAt: _updated, nextRunAt: _next, ...configured } = automation
  return configured
}

export function automationDispatchDestination(target: RunTarget) {
  if ('bot' in target) {
    return { cwd: target.cwd, botId: target.bot.id, workspaceId: target.workspaceId }
  }
  return {
    cwd: target.cwd,
    repoId: target.repo.id,
    repoPath: target.repo.path,
    host: getRepoExecutionHostId(target.repo),
    setupId: target.setup?.id
  }
}

export async function runAutomationDispatchPreflightViaRust(args: {
  store: Store
  automation: Automation
  expectedDefinition: ReturnType<typeof automationDispatchDefinition>
  expectedDestination: ReturnType<typeof automationDispatchDestination> | undefined
  isActive: () => boolean
  resolveTarget: (automation: Automation) => AutomationRunTargetResult
  launcher: () => AutomationLauncher | null
  botDispatcher: AutomationBotLauncher | null
  chatDispatcher?: AutomationLauncher | null
  expectedStatus: 'pending' | 'dispatching'
  currentRun: AutomationRun | undefined
  checkWslStopped: boolean
  checkLaunchers: boolean
}): Promise<{ decision: RustDispatchPreflightDecision; target: AutomationRunTargetResult }> {
  const currentAutomation = args.store
    .listAutomations()
    .find((entry) => entry.id === args.automation.id)
  const automationExists = Boolean(currentAutomation)
  const definitionChanged =
    !currentAutomation ||
    !isDeepStrictEqual(args.expectedDefinition, automationDispatchDefinition(currentAutomation))
  const resolvedTarget: AutomationRunTargetResult =
    !definitionChanged && currentAutomation
      ? args.resolveTarget(currentAutomation)
      : { ok: false, ...automationRunFailure('automationChanged') }
  const destinationChanged =
    !definitionChanged &&
    resolvedTarget.ok &&
    Boolean(args.expectedDestination) &&
    !isDeepStrictEqual(args.expectedDestination, automationDispatchDestination(resolvedTarget))
  const wslMove =
    resolvedTarget.ok && 'repo' in resolvedTarget ? wslMoveRepoBackoff(resolvedTarget.repo) : null
  const stoppedFailure =
    args.checkWslStopped && resolvedTarget.ok && args.currentRun?.trigger === 'scheduled'
      ? await describeStoppedWslDistroRefusal(args.store, resolvedTarget)
      : null
  const stoppedDistro =
    stoppedFailure?.errorParams && typeof stoppedFailure.errorParams.distro === 'string'
      ? stoppedFailure.errorParams.distro
      : null
  const decision = await evaluateDispatchPreflightViaRust({
    isActive: args.isActive(),
    runExists: Boolean(args.currentRun),
    automationExists,
    isTavrodFenced: isTavrodFencedAutomation(args.store, args.automation),
    runStatus: args.currentRun?.status ?? '',
    expectedStatus: args.expectedStatus,
    definitionChanged,
    destinationChanged,
    targetOk: resolvedTarget.ok,
    targetKind: resolvedTarget.ok ? ('bot' in resolvedTarget ? 'bot' : 'repo') : null,
    targetFailure: !resolvedTarget.ok ? toRustFailurePayload(resolvedTarget) : null,
    wslMoveBackoff: wslMove === 'owned' ? 'owned_by_host' : wslMove,
    wslDistroStopped: stoppedDistro,
    surface: args.automation.surface ?? null,
    hasRepoLauncher: args.checkLaunchers ? Boolean(args.launcher()) : true,
    hasBotLauncher: args.checkLaunchers ? Boolean(args.botDispatcher) : true,
    hasChatLauncher: args.checkLaunchers ? Boolean(args.chatDispatcher) : true
  })
  return { decision, target: resolvedTarget }
}
