import { afterEach, describe, expect, it, vi } from 'vitest'
import type { AgentStatusIpcPayload } from '../../shared/agent-status/contracts/agent-status-ipc-payload'
import type { ClaudeGuardManagedAccount } from './claude-guard'

const ipcHandleHandlers = new Map<string, (...args: unknown[]) => unknown>()
const ipcOnHandlers = new Map<string, (...args: unknown[]) => unknown>()

vi.mock('electron', () => ({
  app: {
    once: vi.fn(),
    getPath: vi.fn(() => '/tmp')
  },
  ipcMain: {
    handle: vi.fn((channel: string, handler: (...args: unknown[]) => unknown) => {
      ipcHandleHandlers.set(channel, handler)
    }),
    on: vi.fn((channel: string, handler: (...args: unknown[]) => unknown) => {
      ipcOnHandlers.set(channel, handler)
    })
  }
}))

import {
  collectActiveClaudeSessions,
  registerClaudeGuardHandlers,
  resetClaudeGuardForTests
} from './claude-guard'
import {
  recordManagedNetworkMonitorTraffic,
  resetNetworkMonitorTapForTests
} from '../security/network-monitor/network-monitor-tap'

function makeRow(overrides: Partial<AgentStatusIpcPayload>): AgentStatusIpcPayload {
  return {
    paneKey: 'pane-1',
    agentType: 'claude',
    state: 'working',
    ...overrides
  } as AgentStatusIpcPayload
}

function makeAccount(overrides: Partial<ClaudeGuardManagedAccount>): ClaudeGuardManagedAccount {
  return {
    id: 'acc-1',
    email: 'a@example.com',
    managedAuthPath: '/Users/demo/.tavro/claude-accounts/acc-1',
    authMethod: 'subscription-oauth',
    createdAt: 1,
    updatedAt: 1,
    lastAuthenticatedAt: 1,
    ...overrides
  }
}

afterEach(() => {
  resetClaudeGuardForTests()
  resetNetworkMonitorTapForTests()
  ipcHandleHandlers.clear()
  ipcOnHandlers.clear()
  vi.restoreAllMocks()
})

describe('claude-guard hardening (P1 + P2)', () => {
  it('counts working, blocked, and waiting Claude sessions while excluding idle/done/error/sleeping', () => {
    const rows: AgentStatusIpcPayload[] = [
      makeRow({ paneKey: 'p-working', state: 'working' }),
      makeRow({ paneKey: 'p-blocked', state: 'blocked' }),
      makeRow({ paneKey: 'p-waiting', state: 'waiting' }),
      makeRow({ paneKey: 'p-idle', state: 'idle' as unknown as AgentStatusIpcPayload['state'] }),
      makeRow({ paneKey: 'p-done', state: 'done' }),
      makeRow({ paneKey: 'p-sleep', state: 'working', paneSleep: { ptyId: 'pty-1' } }),
      makeRow({ paneKey: 'p-codex', agentType: 'codex', state: 'working' })
    ]

    const sessions = collectActiveClaudeSessions({
      getSettings: () => ({ claudeManagedAccounts: [], activeClaudeManagedAccountId: null }),
      getAgentStatusSnapshot: () => rows,
      getDefaultExitIp: () => '1.2.3.4'
    })

    expect(sessions.map((s) => s.sessionId)).toEqual(['p-working', 'p-blocked', 'p-waiting'])
  })

  it('attributes system-default transcripts to system-default unless runsOnSystemDefault maps an account', () => {
    const accA = makeAccount({ id: 'acc-a', managedAuthPath: '/Users/demo/.tavro/acc-a' })
    const accSys = makeAccount({
      id: 'acc-sys',
      managedAuthPath: '/Users/demo/.tavro/acc-sys',
      runsOnSystemDefault: true
    })
    const sysRow = makeRow({
      paneKey: 'p-sys',
      state: 'working',
      providerSession: {
        id: 's1',
        transcriptPath: '/Users/demo/.claude/projects/demo/session.jsonl'
      } as AgentStatusIpcPayload['providerSession']
    })

    // Without runsOnSystemDefault, do NOT fall back to activeClaudeManagedAccountId
    const withoutMapping = collectActiveClaudeSessions({
      getSettings: () => ({
        claudeManagedAccounts: [accA],
        activeClaudeManagedAccountId: 'acc-a'
      }),
      getAgentStatusSnapshot: () => [sysRow],
      getDefaultExitIp: () => '1.2.3.4'
    })
    expect(withoutMapping[0]?.accountId).toBe('system-default')

    // With runsOnSystemDefault explicitly set on a managed account, map to that account
    const withMapping = collectActiveClaudeSessions({
      getSettings: () => ({
        claudeManagedAccounts: [accA, accSys],
        activeClaudeManagedAccountId: 'acc-a'
      }),
      getAgentStatusSnapshot: () => [sysRow],
      getDefaultExitIp: () => '1.2.3.4'
    })
    expect(withMapping[0]?.accountId).toBe('acc-sys')
  })

  it('wakes ClaudeRuntimeWatchdog on agent status mutation and managed Claude traffic when panel opened first', async () => {
    let rows: AgentStatusIpcPayload[] = []
    const listenerHolder: { current: ((paneKey: string) => void) | null } = { current: null }

    registerClaudeGuardHandlers({
      getSettings: () => ({ claudeManagedAccounts: [], activeClaudeManagedAccountId: null }),
      getAgentStatusSnapshot: () => rows,
      subscribeAgentStatusRowChanges: (listener) => {
        listenerHolder.current = listener
        return () => {
          listenerHolder.current = null
        }
      },
      getDefaultExitIp: () => '1.2.3.4'
    })

    const fakeSender = {
      isDestroyed: () => false,
      send: vi.fn(),
      once: vi.fn()
    }

    // 1. Open network panel before Claude starts
    const setVisible = ipcOnHandlers.get('claudeGuard:setWindowVisible')
    expect(setVisible).toBeTypeOf('function')
    setVisible?.({ sender: fakeSender }, true)

    const getSnapshot = ipcHandleHandlers.get('claudeGuard:getWatchdogSnapshot')
    const initial = (await getSnapshot?.()) as {
      running: boolean
      activeClaudeSessionCount: number
    }
    expect(initial.running).toBe(false)
    expect(initial.activeClaudeSessionCount).toBe(0)

    // 2. Claude becomes blocked (waiting for permission) -> status mutation wakes watchdog immediately
    rows = [makeRow({ paneKey: 'p-1', state: 'blocked' })]
    listenerHolder.current?.('p-1')
    const afterWake = (await getSnapshot?.()) as {
      running: boolean
      activeClaudeSessionCount: number
    }
    expect(afterWake.running).toBe(true)
    expect(afterWake.activeClaudeSessionCount).toBe(1)

    // 3. Claude enters sleep -> status mutation stops watchdog
    rows = [makeRow({ paneKey: 'p-1', state: 'blocked', paneSleep: { ptyId: 'pty-1' } })]
    listenerHolder.current?.('p-1')
    const afterSleep = (await getSnapshot?.()) as {
      running: boolean
      activeClaudeSessionCount: number
    }
    expect(afterSleep.running).toBe(false)
    expect(afterSleep.activeClaudeSessionCount).toBe(0)

    // 4. Managed Claude traffic wakes watchdog even without another status mutation
    rows = [makeRow({ paneKey: 'p-1', state: 'working' })]
    recordManagedNetworkMonitorTraffic({
      connectionId: 'conn-1',
      channel: { key: 'claude', source: 'claude', processName: 'claude' },
      host: 'api.anthropic.com',
      port: 443,
      route: 'proxied',
      bytesSent: 100,
      bytesReceived: 200,
      firstObservation: true,
      final: false
    })
    const afterTraffic = (await getSnapshot?.()) as {
      running: boolean
      activeClaudeSessionCount: number
    }
    expect(afterTraffic.running).toBe(true)
    expect(afterTraffic.activeClaudeSessionCount).toBe(1)
  })
})
