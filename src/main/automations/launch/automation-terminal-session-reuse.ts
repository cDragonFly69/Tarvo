import type { Automation } from '../../../shared/automations/automation-definition'
import type { AutomationRun } from '../../../shared/automations/history/automation-run'
import type { ReusableAutomationRun } from '../../../shared/automations/history/automation-session-reuse'
import {
  getRepoExecutionHostId,
  parseExecutionHostId
} from '../../../shared/execution-host/execution-host'
import type { TavroRuntimeService } from '../../runtime/tavro-runtime'
import type { AutomationRepoRunTarget } from '../ownership/run-target-resolution'
import { selectReusableAutomationRunViaRust } from '../rust-automation-execution-client'

export async function selectReusableTerminalSessionViaRust(args: {
  runtime: TavroRuntimeService
  automation: Automation
  currentRunId: string
  runs: readonly AutomationRun[]
  target: AutomationRepoRunTarget
  worktreeId: string
  physicalHostId: string
  runOwnHandle: (runtime: TavroRuntimeService, previous: ReusableAutomationRun) => string | null
}): Promise<{ handle: string; previous: ReusableAutomationRun } | null> {
  const { runtime, automation, worktreeId, physicalHostId } = args
  const selection = await selectReusableAutomationRunViaRust({
    automationId: automation.id,
    agentId: automation.agentId,
    worktreeId,
    target: {
      hostId: getRepoExecutionHostId(args.target.repo),
      repoId: args.target.repo.id,
      path: args.target.repo.path.normalize('NFC')
    },
    currentRunId: args.currentRunId,
    runs: args.runs.map((entry) => {
      const latestStatus = entry.terminalPaneKey
        ? runtime
            .getAgentStatusRowsForPane(entry.terminalPaneKey)
            .filter((row) => !row.providerSessionOnly)
            .toSorted((left, right) => right.receivedAt - left.receivedAt)[0]
        : undefined
      return {
        id: entry.id,
        automationId: entry.automationId,
        status: entry.status,
        workspaceId: entry.workspaceId ?? null,
        dispatchedAt: entry.dispatchedAt ?? null,
        startedAt: entry.startedAt ?? null,
        createdAt: entry.createdAt,
        terminalPaneKey: entry.terminalPaneKey ?? null,
        terminalPtyId: entry.terminalPtyId ?? null,
        runContext: entry.runContext
          ? {
              hostId: parseExecutionHostId(entry.runContext.hostId)?.id ?? entry.runContext.hostId,
              repoId: entry.runContext.repoId,
              path: entry.runContext.path.normalize('NFC')
            }
          : null,
        paneAgentState: latestStatus?.state ?? null,
        paneAgentType: latestStatus?.agentType ?? null
      }
    })
  })
  const byId = new Map(args.runs.map((entry) => [entry.id, entry]))
  for (const candidateId of selection.candidateRunIds) {
    const previous = byId.get(candidateId)
    if (!previous?.terminalPaneKey || !previous.terminalPtyId) {
      continue
    }
    const reusable: ReusableAutomationRun = {
      ...previous,
      terminalPaneKey: previous.terminalPaneKey,
      terminalPtyId: previous.terminalPtyId
    }
    const handle = args.runOwnHandle(runtime, reusable)
    const liveWorktreeId = handle ? runtime.getTerminalWorktreeIdForHandle(handle) : null
    const liveHostId = handle
      ? runtime.getPtyExecutionHostMetadata(runtime.getTerminalPtyIdForHandle(handle))
          .executionHostId
      : undefined
    if (handle && liveWorktreeId === worktreeId && liveHostId === physicalHostId) {
      return { handle, previous: reusable }
    }
  }
  return null
}
