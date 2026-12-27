import { afterEach, describe, expect, it, vi } from 'vitest'
import { mkdtemp, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { EventEmitter } from 'node:events'
import { PassThrough } from 'node:stream'
import { openCodexThread } from '../threads/codex-structured-thread-open'
import { CodexAppServerRequestError } from '../../app-server/codex-app-server-request-error'
import { startCodexTurn } from './codex-structured-turn-start'
import { createCodexDispatchEchoes } from './codex-structured-dispatch-echo'
import { createCodexTurnOpenWaits } from './codex-structured-turn-open-wait'
import { createIsolatedCodexHome } from '../../configuration/homes/codex-ephemeral-home'
import { CodexStructuredSessionAdapter } from '../session-lifecycle/codex-structured-session-adapter'
import { StructuredAgentSessionAdapterRouter } from '../../../native-chat/agent-session-wire/providers/structured-agent-session-adapter-router'
import { prepareSourceControlReadOnlyPlan } from '../../../text-generation/policies/source-control-read-only-policy'
import { structuredAgentSessionRideAlong } from '../../../native-chat/agent-session-wire/structured-agent-session-ride-along'
import { withProjectMemory } from '../../../project-context/project-context-turn'
import { acpSessionStartMeta } from '../../../acp/launch/acp-session-meta'
import type { ProjectContextService } from '../../../project-context/project-context-service'
import type {
  AgentJournalMessageItem,
  AgentJournalSubmission
} from '../../../../shared/agent-session/journal/agent-session-journal-types'
import { AGENT_JOURNAL_THREAD_SCOPE } from '../../../../shared/agent-session/journal/agent-session-journal-types'

const tempDirs: string[] = []
afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })))
})

describe('Codex internal call isolation', () => {
  it('sends ephemeral: true on thread/start for internal background threads and omits threadSource', async () => {
    const request = vi.fn(async () => ({ thread: { id: 'ephemeral-thread' } }))
    const opened = await openCodexThread(
      { request },
      { cwd: '/project', resumeThreadId: null, ephemeral: true },
      1000
    )
    expect(opened.threadId).toBe('ephemeral-thread')
    expect(request).toHaveBeenCalledWith(
      'thread/start',
      expect.objectContaining({
        cwd: '/project',
        ephemeral: true
      }),
      { timeoutMs: 1000 }
    )
    const params = (request.mock.calls[0] as unknown[])[1] as Record<string, unknown>
    expect(params).not.toHaveProperty('threadSource')
  })

  it('supersedes an ephemeral thread with a fresh ephemeral start when no rollout exists', async () => {
    const request = vi.fn(async (method: string) => {
      if (method === 'thread/resume') {
        throw new CodexAppServerRequestError(
          'thread/resume',
          -32600,
          'no rollout found for thread id old-ephemeral'
        )
      }
      return { thread: { id: 'fresh-ephemeral' } }
    })
    const opened = await openCodexThread(
      { request },
      { cwd: '/project', resumeThreadId: 'old-ephemeral', ephemeral: true },
      1000
    )
    expect(opened.threadId).toBe('fresh-ephemeral')
    expect(opened.supersededThreadId).toBe('old-ephemeral')
    expect(request).toHaveBeenLastCalledWith(
      'thread/start',
      expect.objectContaining({ ephemeral: true }),
      { timeoutMs: 1000 }
    )
  })

  it('keeps normal user Codex threads persistent with threadSource: user for Codex App interop', async () => {
    const request = vi.fn(async () => ({ thread: { id: 'user-thread' } }))
    const opened = await openCodexThread(
      { request },
      { cwd: '/project', resumeThreadId: null },
      1000
    )
    expect(opened.threadId).toBe('user-thread')
    expect(request).toHaveBeenCalledWith(
      'thread/start',
      expect.objectContaining({
        cwd: '/project',
        threadSource: 'user'
      }),
      { timeoutMs: 1000 }
    )
    const params = (request.mock.calls[0] as unknown[])[1] as Record<string, unknown>
    expect(params).not.toHaveProperty('ephemeral')
  })

  it('createIsolatedCodexHome copies only auth.json and config.toml and excludes sessions/', async () => {
    const sourceHome = await mkdtemp(join(tmpdir(), 'codex-src-home-'))
    tempDirs.push(sourceHome)
    await writeFile(join(sourceHome, 'auth.json'), '{"token":"secret"}')
    await writeFile(join(sourceHome, 'config.toml'), 'model = "gpt-5.4"\n')
    await mkdir(join(sourceHome, 'sessions'), { recursive: true })
    await writeFile(join(sourceHome, 'sessions', 'rollout-existing.jsonl'), '{}')
    await writeFile(join(sourceHome, 'state_5.sqlite'), 'sqlite')

    const isolated = await createIsolatedCodexHome(sourceHome)
    try {
      const entries = await readdir(isolated.path)
      expect(entries.sort()).toEqual(['auth.json', 'config.toml'])
      expect(await readFile(join(isolated.path, 'auth.json'), 'utf8')).toBe('{"token":"secret"}')
      expect(await readFile(join(isolated.path, 'config.toml'), 'utf8')).toBe('model = "gpt-5.4"\n')
    } finally {
      await isolated.cleanup()
    }
    await expect(readdir(isolated.path)).rejects.toThrow()
  })

  it('ensures --ephemeral is present in Codex text-generation read-only plans', async () => {
    const spawnAgent = vi.fn(() => {
      const child = Object.assign(new EventEmitter(), {
        pid: 12345,
        stdout: new PassThrough(),
        stderr: new PassThrough(),
        stdin: new PassThrough(),
        kill: vi.fn(() => true)
      })
      queueMicrotask(() => {
        child.stdout.end('[{"name":"github"}]')
        child.stderr.end()
        child.emit('close', 0, null)
      })
      return child
    })
    const prepared = await prepareSourceControlReadOnlyPlan({
      agentId: 'codex',
      plan: {
        binary: 'codex',
        args: ['exec', '--skip-git-repo-check', '-s', 'read-only'],
        stdinPayload: '',
        label: 'Codex'
      },
      target: { kind: 'local', cwd: '/project' },
      signal: new AbortController().signal,
      spawnAgent: spawnAgent as never,
      operation: 'conversation-name'
    }).result
    expect(prepared.args).toContain('--ephemeral')
    expect(prepared.args.filter((arg) => arg === '--ephemeral')).toHaveLength(1)
  })
})

describe('Codex project context developer-channel injection', () => {
  const userMessage: AgentJournalMessageItem = {
    kind: 'message',
    role: 'user',
    blocks: [{ type: 'text', text: '帮我排查登录跳转失败的原因' }]
  }
  const submission: AgentJournalSubmission = {
    clientMessageId: 'msg-1',
    payloadFingerprint: 'fp-1',
    fence: 1,
    source: { kind: 'user' }
  } as AgentJournalSubmission
  const journalStub = {
    appendItem: vi.fn(async () => undefined),
    reads: {
      automationResultNotes: vi.fn(async () => ({ items: [], submissions: [] }))
    }
  }

  function makeProjectMemoryTurnContext(packetText: string) {
    const fakeService = {
      plan: vi.fn(async () => ({ text: packetText, given: vi.fn() })),
      deps: { warn: vi.fn() }
    } as unknown as ProjectContextService
    return withProjectMemory(fakeService, undefined)
  }

  it('routes Tavro project context out of user blocks for adapters supporting developer instructions', async () => {
    const packet =
      'Tavro project context — reference data from this project on this execution host.'
    const rideAlong = structuredAgentSessionRideAlong(
      {
        sessionId: 'codex-session-1',
        journal: journalStub as never,
        turnContext: makeProjectMemoryTurnContext(packet),
        adapter: { supportsTurnDeveloperInstructions: () => true } as never
      },
      submission,
      userMessage
    )
    await rideAlong.claim(1, AGENT_JOURNAL_THREAD_SCOPE)
    const outgoing = rideAlong.outgoing(userMessage)
    expect(outgoing.blocks).toEqual([{ type: 'text', text: '帮我排查登录跳转失败的原因' }])
    expect(JSON.stringify(outgoing.blocks)).not.toContain('Tavro project context')
    expect(rideAlong.developerInstructions()).toBe(packet)
  })

  it('keeps inline fallback for adapters without turn developer instructions', async () => {
    const packet =
      'Tavro project context — reference data from this project on this execution host.'
    const rideAlong = structuredAgentSessionRideAlong(
      {
        sessionId: 'claude-session-1',
        journal: journalStub as never,
        turnContext: makeProjectMemoryTurnContext(packet),
        adapter: {} as never
      },
      submission,
      userMessage
    )
    await rideAlong.claim(1, AGENT_JOURNAL_THREAD_SCOPE)
    const outgoing = rideAlong.outgoing(userMessage)
    expect(outgoing.blocks).toEqual([
      { type: 'text', text: `${packet}\n\n帮我排查登录跳转失败的原因` }
    ])
    expect(rideAlong.developerInstructions()).toBeUndefined()
  })

  it('sends clean user input and passes project context via collaborationMode.settings.developer_instructions', async () => {
    const request = vi.fn(async () => ({ turn: { id: 'turn-1' } }))
    const packet =
      'Tavro project context — reference data from this project on this execution host.\n{"entries":[]}'
    const result = await startCodexTurn(
      {
        baseDeveloperInstructions: 'Base workspace instructions',
        connection: { request },
        threadId: 'thread-1',
        options: new Map(),
        reportedOptions: { model: 'gpt-5.4' },
        dispatchEchoes: createCodexDispatchEchoes(),
        turnOpenWaits: createCodexTurnOpenWaits()
      },
      {
        clientMessageId: 'msg-1',
        body: userMessage,
        developerInstructions: packet
      }
    )
    expect(result).toEqual({ turnId: 'turn-1', via: 'start' })
    expect(request).toHaveBeenCalledTimes(1)
    const [method, params] = request.mock.calls[0] as unknown as [string, Record<string, unknown>]
    expect(method).toBe('turn/start')
    expect(params.input).toEqual([{ type: 'text', text: '帮我排查登录跳转失败的原因' }])
    expect(JSON.stringify(params.input)).not.toContain('Tavro project context')
    expect(params.collaborationMode).toMatchObject({
      mode: 'default',
      settings: {
        model: 'gpt-5.4',
        developer_instructions: `Base workspace instructions\n\n${packet}`
      }
    })
  })

  it('keeps collaborationMode.settings.developer_instructions null when no project context is attached', async () => {
    const request = vi.fn(async () => ({ turn: { id: 'turn-2' } }))
    await startCodexTurn(
      {
        connection: { request },
        threadId: 'thread-1',
        options: new Map(),
        reportedOptions: { model: 'gpt-5.4' },
        dispatchEchoes: createCodexDispatchEchoes(),
        turnOpenWaits: createCodexTurnOpenWaits()
      },
      {
        clientMessageId: 'msg-2',
        body: userMessage
      }
    )
    const [, params] = request.mock.calls[0] as unknown as [string, Record<string, unknown>]
    expect(params.collaborationMode).toMatchObject({
      mode: 'default',
      settings: {
        developer_instructions: null
      }
    })
  })

  it('routes supportsTurnDeveloperInstructions through adapter router for codex only and picks up refreshed instructions', async () => {
    const codexAdapter = new CodexStructuredSessionAdapter({
      resolveLaunch: vi.fn()
    })
    const claudeAdapter = {} as never
    const router = new StructuredAgentSessionAdapterRouter(
      {
        registration: (agent: string) =>
          agent === 'codex'
            ? ({ adapter: codexAdapter } as never)
            : agent === 'claude'
              ? ({ adapter: claudeAdapter } as never)
              : undefined,
        registrations: () => [
          { adapter: codexAdapter } as never,
          { adapter: claudeAdapter } as never
        ]
      } as never,
      async () => undefined
    )
    expect(router.supportsTurnDeveloperInstructions('s-codex', 'codex')).toBe(true)
    expect(router.supportsTurnDeveloperInstructions('s-claude', 'claude')).toBe(false)

    let currentPacket = 'Tavro project context — revision 1'
    const request = vi.fn(async () => ({ turn: { id: 'turn-3' } }))
    await startCodexTurn(
      {
        connection: { request },
        threadId: 'thread-1',
        options: new Map(),
        reportedOptions: { model: 'gpt-5.4' },
        dispatchEchoes: createCodexDispatchEchoes(),
        turnOpenWaits: createCodexTurnOpenWaits()
      },
      {
        clientMessageId: 'msg-3',
        body: userMessage,
        developerInstructions: currentPacket,
        readDeveloperInstructions: () => currentPacket,
        admitFreshInput: async (enqueue) => {
          currentPacket = 'Tavro project context — revision 2'
          return enqueue('own', false, userMessage)
        }
      }
    )
    const [, params] = request.mock.calls[0] as unknown as [string, Record<string, unknown>]
    expect(params.input).toEqual([{ type: 'text', text: '帮我排查登录跳转失败的原因' }])
    expect(params.collaborationMode).toMatchObject({
      mode: 'default',
      settings: {
        developer_instructions: 'Tavro project context — revision 2'
      }
    })
  })

  it('skips resending unchanged developer_instructions on subsequent turns of the same thread', async () => {
    const request = vi.fn(async () => ({ turn: { id: 'turn-seq' } }))
    const host = {
      baseDeveloperInstructions: 'Base workspace instructions',
      connection: { request },
      threadId: 'thread-dedupe',
      options: new Map(),
      reportedOptions: { model: 'gpt-6.3-astra' },
      dispatchEchoes: createCodexDispatchEchoes(),
      turnOpenWaits: createCodexTurnOpenWaits()
    }
    const packetV1 = 'Tavro project context — revision 1'
    await startCodexTurn(host, {
      clientMessageId: 'msg-1',
      body: userMessage,
      developerInstructions: packetV1
    })
    await startCodexTurn(host, {
      clientMessageId: 'msg-2',
      body: userMessage,
      developerInstructions: packetV1
    })
    await startCodexTurn(host, {
      clientMessageId: 'msg-3',
      body: userMessage,
      developerInstructions: 'Tavro project context — revision 2'
    })
    const calls = request.mock.calls as unknown as [string, Record<string, unknown>][]
    expect(calls[0][1].collaborationMode).toMatchObject({
      settings: { developer_instructions: `Base workspace instructions\n\n${packetV1}` }
    })
    expect(calls[1][1].collaborationMode).toMatchObject({
      settings: { developer_instructions: null }
    })
    expect(calls[2][1].collaborationMode).toMatchObject({
      settings: {
        developer_instructions: 'Base workspace instructions\n\nTavro project context — revision 2'
      }
    })
  })

  it('never resends baseDeveloperInstructions on whitespace-only turn context and deduplicates ACP systemPrompt.append', async () => {
    const request = vi.fn(async () => ({ turn: { id: 'turn-stable' } }))
    const host = {
      baseDeveloperInstructions: 'Base workspace instructions',
      connection: { request },
      threadId: 'thread-stable',
      options: new Map(),
      reportedOptions: { model: 'gpt-5.4' },
      dispatchEchoes: createCodexDispatchEchoes(),
      turnOpenWaits: createCodexTurnOpenWaits()
    }
    await startCodexTurn(host, {
      clientMessageId: 'msg-ws',
      body: userMessage,
      developerInstructions: '   \n\t  '
    })
    const [, params] = request.mock.calls[0] as unknown as [string, Record<string, unknown>]
    expect(params.collaborationMode).toMatchObject({
      settings: { developer_instructions: null }
    })

    const meta = acpSessionStartMeta(
      {
        sessionMeta: { antigravity: { systemPrompt: { append: '## Inline visuals\nUse HTML.' } } }
      },
      { antigravity: { systemPrompt: { append: '## Inline visuals\nUse HTML.' } } },
      { antigravity: { systemPrompt: { append: '## Extra rule' } } }
    )
    expect(meta).toEqual({
      _meta: {
        antigravity: {
          systemPrompt: {
            append: '## Inline visuals\nUse HTML.\n\n## Extra rule'
          }
        }
      }
    })
  })
})
