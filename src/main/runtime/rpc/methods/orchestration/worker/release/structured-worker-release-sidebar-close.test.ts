import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { OrchestrationDb } from '../../../../../orchestration/db/orchestration-db'
import { setStructuredAgentSessionHost } from '../../../../../../native-chat/agent-session-wire/host/structured-agent-session-registry'
import type { StructuredAgentSessionHost } from '../../../../../../native-chat/agent-session-wire/host/structured-agent-session-host'
import {
  structuredWorkerIdentities,
  structuredWorkerProcessIncarnation
} from '../../../../../orchestration/terminal-authority/structured-sessions/structured-worker-identity'
import type { WorkerTerminalReleaseRuntime } from '../../../../../orchestration/terminal-authority/release/worker-terminal-release-runtime'
import { closeStructuredAgentSessionChild } from '../../../../../agent-session/lifecycle/structured-agent-session-close'
import { settleProvenExitedWorkerTerminal } from './worker-release-proven-exit'
import { keepPaneOpen } from '../../../../../orchestration/db/worker-terminal/worker-bound-terminals'
import { createTavroSessionId } from '../../../../../../../shared/agent-session/identity/tavro-session-address'
import { randomUUID } from 'node:crypto'

const SESSION_ID = '11111111-1111-4111-8111-111111111111'
const WORKTREE_ID = 'repo-1:wt-child'
const HANDLE = 'structworker_11111111-1111-4111-8111-111111111111'
const PANE_KEY = `agent-session:${SESSION_ID}:${SESSION_ID}`

function createHostStub(initialTabId: string | null = `agent-session:${SESSION_ID}`) {
  let tabId = initialTabId
  let claimStatus: 'live' | 'released' = 'live'
  let deathEvidence: { kind: string } | undefined
  const forgotten: string[] = []
  const hiddenNotices: string[] = []
  const closeMock = vi.fn(async () => {
    claimStatus = 'released'
    deathEvidence = { kind: 'exit' }
  })
  const setSessionTabVisibility = vi.fn(
    async (
      sessionId: string,
      visible: boolean,
      _tabId?: string,
      options?: { check?: () => void; deferHiddenNotice?: boolean }
    ) => {
      options?.check?.()
      if (!visible) {
        tabId = null
        forgotten.push(sessionId)
      }
    }
  )
  const record = () => ({
    sessionId: SESSION_ID,
    provider: 'antigravity',
    location: { executionHostId: 'local', workspaceId: WORKTREE_ID },
    ownerObservation: { claimStatus, ...(deathEvidence ? { deathEvidence } : {}) },
    neverStarted: false
  })
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: test stub covers only members read by close/release.
  const host = {
    close: closeMock,
    hasSession: () => claimStatus === 'live',
    getSessionTabId: (id: string) => (id === SESSION_ID ? tabId : null),
    setSessionTabVisibility,
    notifySessionTabHidden: (id: string) => {
      hiddenNotices.push(id)
    },
    reads: {
      agentStarting: () => false,
      startWindingDown: () => false
    },
    deps: {
      logger: { warn: vi.fn(), info: vi.fn(), debug: vi.fn(), error: vi.fn() },
      store: {
        getConversation: (id: string) => (id === SESSION_ID ? record() : null),
        getRecord: (id: string) => (id === SESSION_ID ? record() : null),
        listRecords: () => [record()],
        listConversations: () => [record()],
        isSessionTabRetired: (id: string) => id === SESSION_ID && tabId === null
      }
    }
  } as unknown as StructuredAgentSessionHost
  return {
    host,
    closeMock,
    setSessionTabVisibility,
    forgotten,
    hiddenNotices,
    setExited: () => {
      claimStatus = 'released'
      deathEvidence = { kind: 'exit' }
    },
    getTabId: () => tabId
  }
}

describe('structured worker release auto-closes sidebar session and drops worktree status', () => {
  let directory: string
  let db: OrchestrationDb
  let runId: string

  beforeEach(() => {
    directory = mkdtempSync(join(tmpdir(), 'tavro-structured-worker-release-'))
    db = new OrchestrationDb(join(directory, 'orchestration.db'))
    runId = db.createRun({
      objective: 'release structured worker',
      coordinatorHandle: null,
      coordinatorPaneKey: null
    }).id
  })

  afterEach(() => {
    setStructuredAgentSessionHost(null)
    structuredWorkerIdentities.forget(HANDLE)
    db.close()
    rmSync(directory, { recursive: true, force: true })
  })

  function seedStructuredWorker(state: 'succeeded' | 'stopped' = 'succeeded') {
    const task = db.createTask({ runId, spec: 'one-shot task' })
    const { dispatch } = db.createStartingWorkerDispatch({
      creator: { kind: 'session', tavroSessionId: createTavroSessionId(randomUUID) },
      maxDepth: Number.MAX_SAFE_INTEGER,
      taskId: task.id,
      startOptions: {}
    })
    const incarnation = structuredWorkerProcessIncarnation(SESSION_ID)
    structuredWorkerIdentities.register({
      handle: HANDLE,
      sessionId: SESSION_ID,
      agent: 'antigravity',
      paneKey: PANE_KEY,
      processIncarnation: incarnation,
      worktreeId: WORKTREE_ID,
      hostScope: { kind: 'local', hostId: 'local' }
    })
    db.prepareStartingWorkerAuthority({
      dispatchId: dispatch.id,
      handle: HANDLE,
      paneKey: PANE_KEY,
      processIncarnation: incarnation,
      worktreeId: WORKTREE_ID,
      setupState: 'not_applicable',
      effects: [{ kind: 'worktree', id: WORKTREE_ID, action: 'created_child' }],
      terminalOwnership: 'created'
    })
    db.db
      .prepare(`UPDATE worker_dispatches SET state = ?, stage = 'settled' WHERE dispatch_id = ?`)
      .run(state, dispatch.id)
    db.db.prepare(`UPDATE dispatch_contexts SET status = 'completed' WHERE id = ?`).run(dispatch.id)
    return {
      dispatchId: dispatch.id,
      resource: db.getWorkerTerminalResourceByOwner(dispatch.id)!
    }
  }

  it('closes tab visibility, retires snapshot, notifies renderer, and preserves conversation record', async () => {
    const stub = createHostStub()
    setStructuredAgentSessionHost(stub.host)
    const retiredSnapshot = vi.fn(() => true)
    const removedSaved = vi.fn()
    const notifiedRenderer = vi.fn(async () => {})
    const runtime = {
      currentLocalStructuredSessionPresentation: () => ({
        worktreeId: WORKTREE_ID,
        tabId: `agent-session:${SESSION_ID}`
      }),
      captureStructuredAgentSessionPresentation: () => ({
        raw: { worktreeId: WORKTREE_ID, tabId: `agent-session:${SESSION_ID}` },
        saved: [{ worktreeId: WORKTREE_ID, tabId: `agent-session:${SESSION_ID}` }]
      }),
      retireStructuredAgentSessionTabFromSnapshot: retiredSnapshot,
      removeCapturedStructuredSessionSavedTabs: removedSaved,
      notifyRendererOfStructuredSessionTabClose: notifiedRenderer
    }

    const outcome = await closeStructuredAgentSessionChild(SESSION_ID, { runtime })

    expect(outcome).toEqual({ stopped: true, closeAttempted: true })
    expect(stub.getTabId()).toBeNull()
    expect(stub.forgotten).toEqual([SESSION_ID])
    expect(retiredSnapshot).toHaveBeenCalledWith(
      SESSION_ID,
      `agent-session:${SESSION_ID}`,
      WORKTREE_ID
    )
    expect(removedSaved).toHaveBeenCalledWith(SESSION_ID, [
      { worktreeId: WORKTREE_ID, tabId: `agent-session:${SESSION_ID}` }
    ])
    expect(notifiedRenderer).toHaveBeenCalledWith(`agent-session:${SESSION_ID}`, WORKTREE_ID)
    // Transcript / conversation record on disk remains intact for worker-read.
    expect(stub.host.deps.store.getConversation(SESSION_ID)).not.toBeNull()
  })

  it('still hides tab, forgets status, and notifies renderer when presentation capture throws', async () => {
    const stub = createHostStub()
    setStructuredAgentSessionHost(stub.host)
    const notifiedRenderer = vi.fn(async () => {})
    const runtime = {
      currentLocalStructuredSessionPresentation: () => {
        throw new Error('Chat presentation scope is unavailable')
      },
      captureStructuredAgentSessionPresentation: () => {
        throw new Error('Chat presentation scope is unavailable')
      },
      retireStructuredAgentSessionTabFromSnapshot: vi.fn(() => false),
      removeCapturedStructuredSessionSavedTabs: vi.fn(),
      notifyRendererOfStructuredSessionTabClose: notifiedRenderer
    }

    const outcome = await closeStructuredAgentSessionChild(SESSION_ID, { runtime })

    expect(outcome).toEqual({ stopped: true, closeAttempted: true })
    expect(stub.getTabId()).toBeNull()
    expect(stub.forgotten).toEqual([SESSION_ID])
    expect(notifiedRenderer).toHaveBeenCalledWith(`agent-session:${SESSION_ID}`, WORKTREE_ID)
  })

  it('retires structured worker surface when settleProvenExitedWorkerTerminal settles an exited worker', async () => {
    const stub = createHostStub()
    stub.setExited()
    setStructuredAgentSessionHost(stub.host)
    const { dispatchId, resource } = seedStructuredWorker('stopped')
    const retiredSnapshot = vi.fn(() => true)
    const notifiedRenderer = vi.fn(async () => {})
    const forgetMail = vi.fn()
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: test stub supplies only members used by settleProvenExitedWorkerTerminal.
    const runtime = {
      inspectTerminalProcessIncarnationLiveness: async () => 'exited' as const,
      notifyMessageArrived: vi.fn(),
      forgetStructuredSessionMail: forgetMail,
      currentLocalStructuredSessionPresentation: () => ({
        worktreeId: WORKTREE_ID,
        tabId: `agent-session:${SESSION_ID}`
      }),
      captureStructuredAgentSessionPresentation: () => ({
        raw: { worktreeId: WORKTREE_ID, tabId: `agent-session:${SESSION_ID}` },
        saved: []
      }),
      retireStructuredAgentSessionTabFromSnapshot: retiredSnapshot,
      removeCapturedStructuredSessionSavedTabs: vi.fn(),
      notifyRendererOfStructuredSessionTabClose: notifiedRenderer
    } as unknown as WorkerTerminalReleaseRuntime

    const settled = await settleProvenExitedWorkerTerminal({ runtime, db, dispatchId, resource })

    expect(settled?.release_state).toBe('released')
    expect(stub.getTabId()).toBeNull()
    expect(stub.forgotten).toEqual([SESSION_ID])
    expect(retiredSnapshot).toHaveBeenCalledWith(
      SESSION_ID,
      `agent-session:${SESSION_ID}`,
      WORKTREE_ID
    )
    expect(notifiedRenderer).toHaveBeenCalledWith(`agent-session:${SESSION_ID}`, WORKTREE_ID)
    expect(forgetMail).toHaveBeenCalledWith(SESSION_ID)
    expect(stub.host.deps.store.getConversation(SESSION_ID)).not.toBeNull()
  })

  it('preserves --keep-open (user_kept) structured worker tab on settleProvenExitedWorkerTerminal', async () => {
    const stub = createHostStub()
    stub.setExited()
    setStructuredAgentSessionHost(stub.host)
    const { dispatchId } = seedStructuredWorker('succeeded')
    keepPaneOpen(db, PANE_KEY)
    const keptResource = db.getWorkerTerminalResourceByOwner(dispatchId)!
    const notifiedRenderer = vi.fn(async () => {})
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: test stub supplies only members used by settleProvenExitedWorkerTerminal.
    const runtime = {
      inspectTerminalProcessIncarnationLiveness: async () => 'exited' as const,
      notifyMessageArrived: vi.fn(),
      forgetStructuredSessionMail: vi.fn(),
      currentLocalStructuredSessionPresentation: () => ({
        worktreeId: WORKTREE_ID,
        tabId: `agent-session:${SESSION_ID}`
      }),
      captureStructuredAgentSessionPresentation: () => ({
        raw: { worktreeId: WORKTREE_ID, tabId: `agent-session:${SESSION_ID}` },
        saved: []
      }),
      retireStructuredAgentSessionTabFromSnapshot: vi.fn(() => true),
      removeCapturedStructuredSessionSavedTabs: vi.fn(),
      notifyRendererOfStructuredSessionTabClose: notifiedRenderer
    } as unknown as WorkerTerminalReleaseRuntime

    const settled = await settleProvenExitedWorkerTerminal({
      runtime,
      db,
      dispatchId,
      resource: keptResource
    })

    expect(settled).toBeNull()
    expect(stub.getTabId()).toBe(`agent-session:${SESSION_ID}`)
    expect(stub.forgotten).toEqual([])
    expect(notifiedRenderer).not.toHaveBeenCalled()
  })
})
