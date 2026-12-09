import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setImmediate as nextTask } from 'node:timers/promises'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import {
  closeTestStores,
  createStore,
  makeRepo,
  readPersistedState,
  testState
} from '../../persistence/persistence-test-harness'
import { AutomationService } from '../automation-service'
import type { AutomationLauncher } from '../launch/automation-launch'
import { createRuntimeAutomationRunTerminalObserver } from './runtime-terminal-run-observer'

const FIXTURE_TIME = Date.UTC(2026, 11, 9, 12)

beforeEach(() => {
  testState.dir = mkdtempSync(join(tmpdir(), 'tavro-automation-shutdown-receipt-'))
})

afterEach(async () => {
  try {
    await closeTestStores()
  } finally {
    rmSync(testState.dir, { recursive: true, force: true })
  }
})

async function acceptedRunWithPendingSnapshot() {
  const store = createStore()
  const repo = makeRepo({ path: testState.dir })
  store.addRepo(repo)
  const workspaceId = `${repo.id}::${repo.path}`
  const automation = store.createAutomation({
    name: 'Sample automation',
    prompt: 'Describe the sample.',
    agentId: 'claude',
    projectId: repo.id,
    workspaceMode: 'existing',
    workspaceId,
    timezone: 'UTC',
    rrule: 'FREQ=DAILY;BYHOUR=12',
    dtstart: FIXTURE_TIME
  })
  const paneKey = 'sample-tab:11111111-1111-4111-8111-111111111111'
  const snapshotRequested = Promise.withResolvers<void>()
  const screen = Promise.withResolvers<{ tail: string[] }>()
  const observed = Promise.withResolvers<void>()
  const observer = createRuntimeAutomationRunTerminalObserver({
    getTerminalHandleForPaneKey: (key) => (key === paneKey ? 'term_sample' : null),
    canOpenRunTerminals: () => true,
    waitForTerminal: async () => ({ satisfied: false }),
    readTerminal: () => {
      snapshotRequested.resolve()
      return screen.promise
    }
  })
  const launch = vi.fn<AutomationLauncher>(async () => ({
    workspaceId,
    terminalSessionId: 'sample-tab',
    terminalPaneKey: paneKey,
    terminalPtyId: 'sample-pty'
  }))
  let observedSignal: AbortSignal | undefined
  const service = new AutomationService(store, {
    terminalLauncher: { launch, available: () => true },
    terminalObserver: {
      ...observer,
      observeCompletion: async (handle, options) => {
        observedSignal = options.signal
        try {
          return await observer.observeCompletion(handle, options)
        } finally {
          observed.resolve()
        }
      }
    }
  })
  const run = await service.runNow(automation.id)
  await snapshotRequested.promise
  // The async launch has handed ownership to the observer; wait for its receipt to reach SQLite.
  await service.runInAutomationLane(automation.id, async () => {})
  const receipt = () => readPersistedState().automationRuns?.find((saved) => saved.id === run.id)
  expect(receipt()).toMatchObject({
    status: 'dispatched',
    terminalSessionId: 'sample-tab',
    terminalPaneKey: paneKey
  })
  return {
    service,
    run,
    launch,
    receipt,
    signal: () => observedSignal,
    finishSnapshot: async () => {
      screen.resolve({ tail: ['Sample output'] })
      await observed.promise
      // Cross the observation's result microtask before draining the scheduler's stored write.
      await nextTask()
      await store.flushPendingOrThrowAsync()
    }
  }
}

it('leaves an accepted run recoverable when its terminal snapshot arrives after stop', async () => {
  const running = await acceptedRunWithPendingSnapshot()
  const accepted = running.receipt()
  expect(running.signal()?.aborted).toBe(false)
  running.service.stop()
  expect(running.signal()?.aborted).toBe(true)
  await running.finishSnapshot()
  expect(running.receipt()?.status).toBe('dispatched')
  expect(running.receipt()).toEqual(accepted)
  expect(running.launch).toHaveBeenCalledTimes(1)
})

it('records the terminal result when the same snapshot arrives under a live scheduler', async () => {
  const running = await acceptedRunWithPendingSnapshot()
  try {
    await running.finishSnapshot()
    expect(running.receipt()).toMatchObject({
      status: 'dispatch_failed',
      errorCode: 'agentNoCompletion',
      outputSnapshot: { content: 'Sample output' }
    })
  } finally {
    running.service.stop()
  }
})

it('does not replace a final receipt with an older terminal observation', async () => {
  const running = await acceptedRunWithPendingSnapshot()
  try {
    await running.service.markDispatchResult({
      runId: running.run.id,
      status: 'completed',
      outputSnapshot: {
        format: 'plain_text',
        content: 'Accepted result',
        capturedAt: FIXTURE_TIME,
        truncated: false
      }
    })
    const final = running.receipt()
    await running.finishSnapshot()
    expect(running.receipt()).toEqual(final)
    expect(final).toMatchObject({
      status: 'completed',
      outputSnapshot: { content: 'Accepted result' }
    })
  } finally {
    running.service.stop()
  }
})
