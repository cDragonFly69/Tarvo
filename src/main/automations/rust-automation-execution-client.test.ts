import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type {
  AutomationDispatchResult,
  AutomationRun
} from '../../shared/automations/history/automation-run'
import { AutomationRunCompletionWatcher } from './observation/run-completion-watcher'
import { createRunTerminalRetention } from './terminal-retention/run-terminal-retention'
import { createRustAutomationExecutionClient } from './rust-automation-execution-client'

const rustBinaryPath = resolve(
  process.cwd(),
  'native/tavro-rust/.build',
  `${process.platform}-${process.arch}`,
  process.platform === 'win32' ? 'tavro-rust.exe' : 'tavro-rust'
)

const clients: { dispose(): void }[] = []

afterEach(() => {
  for (const client of clients.splice(0)) {
    client.dispose()
  }
})

function makeRun(overrides: Partial<AutomationRun> = {}): AutomationRun {
  return {
    id: 'run-1',
    automationId: 'auto-1',
    title: 'Nightly',
    scheduledFor: 1_000,
    status: 'dispatched',
    trigger: 'scheduled',
    workspaceId: 'r1::wt1',
    sessionKind: 'terminal',
    chatSessionId: null,
    terminalSessionId: 'tab-1',
    terminalPaneKey: 'tab-1:1',
    terminalPtyId: 'pty-1',
    outputSnapshot: null,
    precheckResult: null,
    usage: null,
    error: null,
    startedAt: 1_000,
    dispatchedAt: 1_000,
    createdAt: 1_000,
    ...overrides
  }
}

describe('RustAutomationExecutionClient (Domain 8.5)', () => {
  it('fails explicitly when tavro-rust binary is missing without silent fallback', async () => {
    const client = createRustAutomationExecutionClient('/nonexistent/tavro-rust-binary')
    clients.push(client)

    await expect(client.planRetainedRunRecovery([])).rejects.toThrow()
    await expect(client.evaluateRetainedRunSweep({ pendingRuns: [], now: 1_000 })).rejects.toThrow()
    await expect(
      client.evaluateWakeGate({
        hasEnabledAutomations: true,
        systemSettled: true,
        now: 1_000,
        tickMs: 60_000,
        wakeSettleMs: 120_000
      })
    ).rejects.toThrow()
    await expect(
      client.evaluateDispatchPreflight({
        isActive: true,
        runExists: true,
        automationExists: true,
        runStatus: 'pending',
        expectedStatus: 'pending',
        targetOk: true,
        targetKind: 'repo',
        hasRepoLauncher: true
      })
    ).rejects.toThrow()
    await expect(
      client.planRunTerminalRetention({
        automationId: 'auto-1',
        runs: [],
        now: 1_000
      })
    ).rejects.toThrow()
    await expect(
      client.selectReusableAutomationRun({
        automationId: 'auto-1',
        agentId: 'claude',
        worktreeId: 'r1::wt1',
        target: { hostId: 'local', repoId: 'r1', path: '/repo' },
        currentRunId: 'run-now',
        runs: []
      })
    ).rejects.toThrow()
  })

  it('executes recovery, sweep, wake gate, preflight, retention, and reuse against real tavro-rust binary', async () => {
    expect(existsSync(rustBinaryPath)).toBe(true)
    const client = createRustAutomationExecutionClient(rustBinaryPath)
    clients.push(client)

    const recovery = await client.planRetainedRunRecovery([
      {
        id: 'pending-normal',
        status: 'pending',
        trigger: 'scheduled',
        hasTerminalHandle: false
      },
      {
        id: 'pending-deferred-bot',
        status: 'pending',
        trigger: 'event',
        errorCode: 'botOutsideWorkHours',
        hasTerminalHandle: false
      },
      {
        id: 'dispatched-ready',
        status: 'dispatched',
        trigger: 'scheduled',
        hasTerminalHandle: true
      },
      {
        id: 'dispatching-waiting',
        status: 'dispatching',
        trigger: 'scheduled',
        hasTerminalHandle: false
      }
    ])
    expect(recovery.strandImmediately).toEqual([
      { runId: 'pending-normal', error: 'Tavro stopped before this run could launch.' }
    ])
    expect(recovery.keepDeferredPending).toEqual(['pending-deferred-bot'])
    expect(recovery.attachImmediately).toEqual(['dispatched-ready'])
    expect(recovery.trackPendingReattach).toEqual(['dispatching-waiting'])

    const sweepBeforeReady = await client.evaluateRetainedRunSweep({
      pendingRuns: [
        { id: 'dispatching-waiting', status: 'dispatching', stillRetained: true, attached: false }
      ],
      surfaceReadyAt: null,
      now: 500_000
    })
    expect(sweepBeforeReady.keepArmed).toBe(true)
    expect(sweepBeforeReady.remainingRunIds).toEqual(['dispatching-waiting'])

    const sweepAfterGrace = await client.evaluateRetainedRunSweep({
      pendingRuns: [
        { id: 'dispatching-waiting', status: 'dispatching', stillRetained: true, attached: false },
        { id: 'dispatched-lost', status: 'dispatched', stillRetained: true, attached: false }
      ],
      surfaceReadyAt: 10_000,
      now: 130_000,
      surfaceSettleMs: 120_000
    })
    expect(sweepAfterGrace.keepArmed).toBe(false)
    expect(sweepAfterGrace.actions).toEqual([
      {
        action: 'strand',
        runId: 'dispatching-waiting',
        error: 'Tavro stopped before this run reported that its agent started.'
      },
      {
        action: 'strand',
        runId: 'dispatched-lost',
        error: 'Tavro lost the terminal for this run before it reported completion.'
      }
    ])

    const held = await client.evaluateWakeGate({
      hasEnabledAutomations: true,
      systemSettled: false,
      heldSince: null,
      now: 100_000,
      tickMs: 60_000,
      wakeSettleMs: 120_000
    })
    expect(held).toEqual({ admitted: false, nextHeldSince: 100_000, creditedDelayMs: 0 })

    const admitted = await client.evaluateWakeGate({
      hasEnabledAutomations: true,
      systemSettled: true,
      heldSince: held.nextHeldSince,
      now: 900_000,
      tickMs: 60_000,
      wakeSettleMs: 120_000
    })
    expect(admitted).toEqual({ admitted: true, nextHeldSince: null, creditedDelayMs: 180_000 })

    const preflightProceed = await client.evaluateDispatchPreflight({
      isActive: true,
      runExists: true,
      automationExists: true,
      runStatus: 'pending',
      expectedStatus: 'pending',
      targetOk: true,
      targetKind: 'repo',
      surface: 'chat',
      hasChatLauncher: true
    })
    expect(preflightProceed).toEqual({ outcome: 'proceed', launcherKind: 'chat' })

    const preflightWsl = await client.evaluateDispatchPreflight({
      isActive: true,
      runExists: true,
      automationExists: true,
      runStatus: 'pending',
      expectedStatus: 'pending',
      targetOk: true,
      targetKind: 'repo',
      wslDistroStopped: 'Ubuntu',
      hasRepoLauncher: true
    })
    expect(preflightWsl.outcome).toBe('refuse')
    expect(preflightWsl.failure?.errorCode).toBe('wslDistroStopped')
    expect(preflightWsl.failure?.errorParams).toEqual({ distro: 'Ubuntu' })

    const retentionPlan = await client.planRunTerminalRetention({
      automationId: 'auto-1',
      now: 2_000_000,
      keep: 1,
      graceMs: 600_000,
      runs: [
        {
          id: 'r-newest',
          automationId: 'auto-1',
          status: 'completed',
          dispatchedAt: 1_000_000,
          createdAt: 1_000_000,
          terminalPaneKey: 'pane-1',
          terminalPtyId: 'pty-1',
          firstSeenAt: 1_000_000,
          terminalAlive: true,
          clientUse: 'unused',
          ownsWorkspace: false
        },
        {
          id: 'r-old-close',
          automationId: 'auto-1',
          status: 'completed',
          dispatchedAt: 900_000,
          createdAt: 900_000,
          terminalPaneKey: 'pane-2',
          terminalPtyId: 'pty-2',
          firstSeenAt: 1_000_000,
          terminalAlive: true,
          clientUse: 'unused',
          ownsWorkspace: false
        }
      ]
    })
    expect(retentionPlan.actions).toEqual([
      { action: 'keep_within_quota', runId: 'r-newest' },
      { action: 'close_and_forget', runId: 'r-old-close' }
    ])

    const reuse = await client.selectReusableAutomationRun({
      automationId: 'auto-1',
      agentId: 'claude',
      worktreeId: 'r1::wt1',
      target: { hostId: 'local', repoId: 'r1', path: '\\\\wsl.localhost\\Ubuntu\\home\\dev\\Repo' },
      currentRunId: 'r-current',
      runs: [
        {
          id: 'r-wsl-match',
          automationId: 'auto-1',
          status: 'completed',
          workspaceId: 'r1::wt1',
          dispatchedAt: 500,
          createdAt: 500,
          terminalPaneKey: 'pane-wsl',
          terminalPtyId: 'pty-wsl',
          runContext: {
            hostId: 'local',
            repoId: 'r1',
            path: '\\\\wsl$\\ubuntu\\home\\dev\\Repo\\'
          },
          paneAgentState: 'done',
          paneAgentType: 'claude'
        }
      ]
    })
    expect(reuse.candidateRunIds).toEqual(['r-wsl-match'])

    // BUG-001 bounded capacity enforcement
    const oversized = Array.from({ length: 4097 }, (_, idx) => ({
      id: `r-${idx}`,
      status: 'completed',
      trigger: 'scheduled',
      hasTerminalHandle: false
    }))
    await expect(client.planRetainedRunRecovery(oversized)).rejects.toThrow(/exceeds limit/)
  })

  it('reconciles retained runs and drains run terminals end-to-end via Rust host bridges', async () => {
    expect(existsSync(rustBinaryPath)).toBe(true)

    const results: AutomationDispatchResult[] = []
    const pendingNormal = makeRun({
      id: 'run-pending-unclaimed',
      status: 'pending',
      terminalPaneKey: null,
      terminalPtyId: null
    })
    const pendingDeferred = makeRun({
      id: 'run-pending-deferred',
      status: 'pending',
      trigger: 'event',
      errorCode: 'botOutsideWorkHours',
      terminalPaneKey: null,
      terminalPtyId: null
    })
    const dispatchedReady = makeRun({
      id: 'run-dispatched-ready',
      status: 'dispatched'
    })
    const allRuns = new Map<string, AutomationRun>([
      [pendingNormal.id, pendingNormal],
      [pendingDeferred.id, pendingDeferred],
      [dispatchedReady.id, dispatchedReady]
    ])

    const watcher = new AutomationRunCompletionWatcher({
      observer: {
        resolveRunTerminal: (run) => (run.id === dispatchedReady.id ? 'handle-1' : null),
        observeCompletion: async () => ({ status: 'completed' })
      },
      readRun: (_automationId, runId) => allRuns.get(runId) ?? null,
      markDispatchResult: async (result) => {
        results.push(result)
        const current = allRuns.get(result.runId)
        if (current) {
          allRuns.set(result.runId, { ...current, status: result.status })
        }
      }
    })

    await watcher.reconcileRetainedRunsViaRust([...allRuns.values()])
    await vi.waitFor(() => expect(results).toHaveLength(2))
    expect(allRuns.get('run-pending-unclaimed')?.status).toBe('dispatch_failed')
    expect(allRuns.get('run-pending-deferred')?.status).toBe('pending')
    expect(allRuns.get('run-dispatched-ready')?.status).toBe('completed')
    watcher.dispose()

    const closed: string[] = []
    const forgotten: string[] = []
    const retention = createRunTerminalRetention({
      listRuns: () => [
        makeRun({
          id: 'r-close-1',
          status: 'completed',
          dispatchedAt: 1000,
          terminalPaneKey: 'pane-a',
          terminalPtyId: 'pty-a'
        })
      ],
      terminalClientUse: () => 'unused',
      runTerminalAlive: () => true,
      runPaneKept: () => false,
      shellAloneAtPrompt: async () => true,
      closeRunTerminal: async (run) => {
        closed.push(run.id)
        return true
      },
      runOwnsWorkspace: () => false,
      sleepRunWorkspace: async () => false,
      forgetRunTerminal: async (run) => {
        forgotten.push(run.id)
      },
      inAutomationLane: (_id, op) => op(),
      now: () => 5_000_000
    })

    const released = await retention.drain()
    expect(released).toBe(1)
    expect(closed).toEqual(['r-close-1'])
    expect(forgotten).toEqual(['r-close-1'])
  })
})
