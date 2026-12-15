import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Bot } from '../../shared/bot-types'
import type * as NativeCliRoute from '../cc-switch/native-cli-route'
import type * as StructuredSessionLineage from '../runtime/orchestration/addressing/session-lineage/structured-session-lineage'
import type { BotChatTreeIndex } from './bot-chat-tree-index'
import { readBotWorkerRoutes } from './bot-worker-routes'

const state = vi.hoisted(() => ({
  records: new Map<string, unknown>(),
  providers: [] as unknown[],
  antigravityListAccounts: null as null | (() => unknown),
  throwNativeFor: new Set<string>()
}))

vi.mock(
  '../runtime/orchestration/addressing/session-lineage/structured-session-lineage',
  async (importOriginal) => {
    const actual = await importOriginal<typeof StructuredSessionLineage>()
    return {
      ...actual,
      readAgentSessionRecordStore: () => ({
        getRecord: (sessionId: string) => state.records.get(sessionId) ?? null,
        listRecords: () => [...state.records.values()]
      })
    }
  }
)

vi.mock('../cc-switch/cc-switch-route-worker-client', () => ({
  listCcSwitchProvidersOffMain: async () => state.providers
}))

vi.mock('../antigravity/native-account-host', () => ({
  getAntigravityAccountService: async () => ({
    listAccounts: async () => state.antigravityListAccounts?.()
  })
}))

vi.mock('../cc-switch/native-cli-route', async (importOriginal) => {
  const actual = await importOriginal<typeof NativeCliRoute>()
  return {
    ...actual,
    readNativeCliRoute: async (...args: Parameters<typeof actual.readNativeCliRoute>) => {
      const record = args[0] as { sessionId?: string }
      if (record.sessionId && state.throwNativeFor.has(record.sessionId)) {
        throw new Error('route resolution failed')
      }
      return actual.readNativeCliRoute(...args)
    }
  }
})

const localLocation = {
  executionHostId: 'local',
  wslDistro: null,
  workspaceId: 'workspace',
  workspaceKind: 'folder'
} as const

const recordOf = (sessionId: string, overrides: Record<string, unknown>) => ({
  sessionId,
  location: localLocation,
  accountHome: { variable: 'CODEX_HOME', path: join(tmpdir(), `absent-${sessionId}`) },
  options: {},
  ...overrides
})

const indexOf = (
  workers: readonly { sessionId: string; dispatch: { id: string; title?: string } }[]
) =>
  ({
    base: () => ({
      placement: {
        directWorkers: (ids?: ReadonlySet<string>) =>
          workers.filter((worker) => !ids || ids.has(worker.dispatch.id))
      }
    })
  }) as unknown as BotChatTreeIndex

const bot = { id: 'bot-a' } as unknown as Bot

describe('readBotWorkerRoutes', () => {
  let scratch = ''
  beforeEach(async () => {
    state.records.clear()
    state.providers = []
    state.antigravityListAccounts = null
    state.throwNativeFor.clear()
    scratch = await mkdtemp(join(tmpdir(), 'bot-worker-routes-'))
    vi.spyOn(console, 'warn').mockImplementation(() => {})
  })
  afterEach(async () => {
    vi.restoreAllMocks()
    await rm(scratch, { recursive: true, force: true })
  })

  it('reconciles a worker route with the managed account catalog', async () => {
    const home = join(scratch, 'codex-managed')
    state.records.set(
      'worker-account',
      recordOf('worker-account', {
        provider: 'codex',
        accountHome: { variable: 'CODEX_HOME', path: home },
        options: { model: 'gpt-6.3-astra', effort: 'max' }
      })
    )
    const workers = await readBotWorkerRoutes(
      indexOf([
        {
          sessionId: 'worker-account',
          dispatch: { id: 'ctx_account123', title: 'Account route' }
        }
      ]),
      bot,
      {
        codexManagedAccounts: [
          {
            id: 'acct-one',
            email: 'dev@example.com',
            managedHomePath: home,
            createdAt: 1,
            updatedAt: 1,
            lastAuthenticatedAt: 1
          }
        ]
      }
    )
    expect(workers).toEqual([
      {
        dispatchId: 'ctx_account123',
        sessionId: 'worker-account',
        title: 'Account route',
        agent: 'codex',
        providerId: 'account:acct-one',
        providerLabel: 'dev@example.com',
        model: 'gpt-6.3-astra',
        effort: 'max'
      }
    ])
  })

  it('keeps other workers when one has corrupt config and another throws', async () => {
    const claudeHome = join(scratch, 'claude-bad')
    await mkdir(claudeHome, { recursive: true })
    await writeFile(join(claudeHome, 'settings.json'), '{broken')
    state.records.set(
      'worker-corrupt',
      recordOf('worker-corrupt', {
        provider: 'claude',
        accountHome: { variable: 'CLAUDE_CONFIG_DIR', path: claudeHome },
        options: { model: 'sonnet' }
      })
    )
    state.records.set(
      'worker-throws',
      recordOf('worker-throws', {
        provider: 'claude',
        accountHome: { variable: 'CLAUDE_CONFIG_DIR', path: claudeHome },
        options: { model: 'sonnet' }
      })
    )
    state.throwNativeFor.add('worker-throws')
    const goodHome = join(scratch, 'codex-good')
    state.records.set(
      'worker-good',
      recordOf('worker-good', {
        provider: 'codex',
        accountHome: { variable: 'CODEX_HOME', path: goodHome },
        options: { model: 'gpt-6.3-astra' }
      })
    )
    const workers = await readBotWorkerRoutes(
      indexOf([
        { sessionId: 'worker-corrupt', dispatch: { id: 'ctx_corrupt12' } },
        { sessionId: 'worker-throws', dispatch: { id: 'ctx_throws123' } },
        { sessionId: 'worker-good', dispatch: { id: 'ctx_good12345', title: 'Good' } }
      ]),
      bot,
      {
        codexManagedAccounts: [
          {
            id: 'acct-good',
            email: 'good@example.com',
            managedHomePath: goodHome,
            createdAt: 1,
            updatedAt: 1,
            lastAuthenticatedAt: 1
          }
        ]
      }
    )
    expect(workers).toEqual([
      {
        dispatchId: 'ctx_good12345',
        sessionId: 'worker-good',
        title: 'Good',
        agent: 'codex',
        providerId: 'account:acct-good',
        providerLabel: 'good@example.com',
        model: 'gpt-6.3-astra'
      }
    ])
    expect(console.warn).toHaveBeenCalledWith(
      '[bots] Skipping a worker route that could not be resolved.',
      expect.any(Error)
    )
  })

  it('isolates an antigravity account listing failure from other workers', async () => {
    state.records.set(
      'worker-agy',
      recordOf('worker-agy', {
        provider: 'antigravity',
        accountHome: { variable: 'ANTIGRAVITY_HOME', path: join(scratch, 'agy') },
        options: { model: 'gemini-3-pro' }
      })
    )
    state.antigravityListAccounts = () => {
      throw new Error('vault unavailable')
    }
    const goodHome = join(scratch, 'codex-good')
    state.records.set(
      'worker-good',
      recordOf('worker-good', {
        provider: 'codex',
        accountHome: { variable: 'CODEX_HOME', path: goodHome },
        options: { model: 'gpt-6.3-astra' }
      })
    )
    const workers = await readBotWorkerRoutes(
      indexOf([
        { sessionId: 'worker-agy', dispatch: { id: 'ctx_agy123456' } },
        { sessionId: 'worker-good', dispatch: { id: 'ctx_good12345' } }
      ]),
      bot,
      {
        codexManagedAccounts: [
          {
            id: 'acct-good',
            email: 'good@example.com',
            managedHomePath: goodHome,
            createdAt: 1,
            updatedAt: 1,
            lastAuthenticatedAt: 1
          }
        ]
      }
    )
    expect(workers.map((worker) => worker.sessionId)).toEqual(['worker-good'])
    expect(console.warn).toHaveBeenCalledWith(
      '[bots] Antigravity accounts unavailable for worker routes.',
      expect.any(Error)
    )
  })
})
