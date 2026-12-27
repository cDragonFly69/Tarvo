import { afterEach, expect, it } from 'vitest'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ProjectContextStore } from './project-context-store'
import { ProjectContextService } from './project-context-service'
import { createTrackedJournalOpener } from '../native-chat/agent-session-journal/store-lifecycle/journal-host-database-test-support'
import type { AgentJournalMessageItem } from '../../shared/agent-session/journal/agent-session-journal-types'
import { assertProjectContextReviewer } from '../runtime/rpc/methods/projects/project-context'

const journals = createTrackedJournalOpener()
const roots: string[] = []
afterEach(async () => {
  await journals.closeAll()
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })))
})

it('records delivery only after journal acceptance, with the exact sent revision and retained retry after storage failure', async () => {
  const root = await mkdtemp(join(tmpdir(), 'context-delivery-'))
  roots.push(root)
  const scope = {
    projectId: 'project',
    repoId: 'repo',
    name: 'Project',
    hostId: 'local',
    wslDistro: null
  }
  const store = new ProjectContextStore(join(root, 'shared'))
  let unavailable = true
  const warnings: unknown[] = []
  const service = new ProjectContextService({
    store,
    resolveSession: async (sessionId) => {
      if (unavailable) {
        throw new Error('fixture storage unavailable')
      }
      return {
        scope,
        origin: {
          sessionId,
          sessionName: sessionId,
          agent: sessionId === 'source-chat' ? 'claude' : 'codex',
          workspaceId: 'workspace',
          worktreePath: '/project',
          branch: 'main',
          head: 'abc'
        }
      }
    },
    warn: (_message, error) => {
      warnings.push(error)
    }
  })
  const source = await journals.open({
    stateDirectory: root,
    identity: {
      sessionId: 'source-chat',
      workspaceId: 'workspace',
      hostId: 'local',
      agent: 'claude',
      providerHandle: null
    }
  })
  source.observeCommits((commit) => service.observe('source-chat', source, commit))
  const message: AgentJournalMessageItem = {
    kind: 'message',
    role: 'user',
    blocks: [{ type: 'text', text: '接口必须支持分页' }]
  }
  await source.appendSubmission({
    clientMessageId: 'requirement',
    payloadFingerprint: 'requirement-fingerprint',
    body: message,
    fence: 1,
    source: { kind: 'user' }
  })
  const required = { text: 'Required host policy', instructionsKey: 'required', given: () => {} }
  const degraded = await service
    .withTurnContext({ plan: async () => required })
    .plan('source-chat', message, null, { clientMessageId: 'degraded' })
  expect(degraded?.text).toContain('Required host policy')
  expect(degraded?.developerContext).toContain('Project memory unavailable')
  expect(degraded?.instructionsKey).toBe('required')
  expect(degraded?.note?.kind).toBe('status')
  await expect(
    service
      .withTurnContext({
        plan: async () => {
          throw new Error('mandatory')
        }
      })
      .plan('source-chat', message, null, { clientMessageId: 'denied' })
  ).rejects.toThrow('mandatory')
  expect(warnings.length).toBeGreaterThan(0)
  unavailable = false
  expect((await service.snapshot(scope)).entries[0]).toMatchObject({
    summary: '接口必须支持分页',
    status: 'confirmed'
  })
  const recipient = await journals.open({
    stateDirectory: root,
    identity: {
      sessionId: 'recipient-chat',
      workspaceId: 'workspace',
      hostId: 'local',
      agent: 'codex',
      providerHandle: null
    }
  })
  recipient.observeCommits((commit) => service.observe('recipient-chat', recipient, commit))
  const turn = service.withTurnContext(undefined)
  const plan = await turn.plan('recipient-chat', message, null, { clientMessageId: 'send' })
  expect(plan?.text).toBe('')
  expect(plan?.developerContext).toContain('接口必须支持分页')
  await recipient.appendSubmission({
    clientMessageId: 'send',
    payloadFingerprint: 'send-fingerprint',
    body: { ...message, blocks: [{ type: 'text', text: '开始工作' }] },
    fence: 1
  })
  await recipient.resolveDispatch({
    clientMessageId: 'send',
    fence: 1,
    state: 'pending',
    turnScope: { kind: 'thread' }
  })
  plan?.given({ instructionsRecorded: false })
  expect((await service.snapshot(scope)).entries[0]?.receipts).toEqual([])
  const entry = (await service.snapshot(scope)).entries[0]!
  await store.review(scope, entry.id, entry.revision, 'exclude', 200)
  await recipient.resolveDispatch({
    clientMessageId: 'send',
    fence: 1,
    state: 'accepted',
    providerIdentity: null
  })
  const saved = (await service.snapshot(scope)).entries[0]!
  expect(saved.excluded).toBe(true)
  expect(saved.receipts).toHaveLength(1)
  expect(saved.receipts[0]).toMatchObject({ sessionId: 'recipient-chat', revision: 1 })
  expect(
    (await turn.plan('recipient-chat', message, null, { clientMessageId: 'next' }))
      ?.developerContext
  ).not.toContain('接口必须支持分页')
})

it.each(['unknown scope', 'cached scope', 'capture validation'] as const)(
  'isolates a failed journal queue with %s and retries its original records after recovery',
  async (failure) => {
    const root = await mkdtemp(join(tmpdir(), 'context-isolation-'))
    roots.push(root)
    const scopeA = {
      projectId: 'project-a',
      repoId: 'repo-a',
      name: 'Project A',
      hostId: 'local',
      wslDistro: null
    }
    const scopeB = { ...scopeA, projectId: 'project-b', repoId: 'repo-b', name: 'Project B' }
    const store = new ProjectContextStore(join(root, 'shared'))
    let unavailable = false
    const warnings: { message: string; error: unknown }[] = []
    const service = new ProjectContextService({
      store,
      resolveSession: async (sessionId) => {
        const broken = unavailable && sessionId === 'source-a'
        if (broken && failure !== 'capture validation') {
          throw new Error('source-a workspace unavailable')
        }
        return {
          scope: sessionId.endsWith('-a') ? scopeA : scopeB,
          origin: {
            sessionId,
            sessionName: sessionId,
            agent: 'codex',
            workspaceId: sessionId.endsWith('-a') ? 'workspace-a' : 'workspace-b',
            worktreePath: sessionId.endsWith('-a') ? '/project-a' : '/project-b',
            branch: broken ? 'x'.repeat(513) : 'main',
            head: 'abc'
          }
        }
      },
      warn: (message, error) => warnings.push({ message, error })
    })
    const sourceA = await observedJournal(root, 'source-a', service)
    const sourceB = await observedJournal(root, 'source-b', service)
    const turn = service.withTurnContext(undefined)
    const message: AgentJournalMessageItem = {
      kind: 'message',
      role: 'user',
      blocks: [{ type: 'text', text: '开始工作' }]
    }
    if (failure !== 'unknown scope') {
      await appendRequirement(sourceA, 'baseline', '接口必须支持分页')
      expect((await service.snapshot(scopeA)).entries).toHaveLength(1)
    }

    unavailable = true
    await appendRequirement(sourceA, 'audit', '接口必须保留审计记录')
    await appendRequirement(sourceA, 'validation', '接口必须校验分页参数')
    await appendRequirement(sourceB, 'tenant', '缓存必须按租户隔离')

    const healthy = await service.snapshot(scopeB)
    expect(healthy.entries.map((entry) => entry.summary)).toEqual(['缓存必须按租户隔离'])
    const healthyPlan = await turn.plan('recipient-b', message, null, {
      clientMessageId: 'healthy'
    })
    expect(healthyPlan?.developerContext).toContain('缓存必须按租户隔离')
    expect(healthyPlan?.developerContext).not.toContain('接口必须')
    const error = failure === 'capture validation' ? 'branch' : 'source-a workspace unavailable'
    await expect(service.flush()).rejects.toThrow(error)
    expect(warnings.some((warning) => warning.message.includes('source-a'))).toBe(true)
    const skipped = await turn.plan('source-a', message, null, {
      clientMessageId: 'skipped-source'
    })
    expect(skipped?.note?.kind).toBe('status')
    expect(skipped?.developerContext).not.toContain('接口必须')
    if (failure === 'unknown scope') {
      expect((await service.snapshot(scopeA)).entries).toEqual([])
    } else {
      expect((await store.snapshot(scopeA)).entries.map((entry) => entry.summary)).toEqual([
        '接口必须支持分页'
      ])
      await expect(service.snapshot(scopeA)).rejects.toThrow(error)
      const recipient = await turn.plan('recipient-a', message, null, {
        clientMessageId: 'skipped-recipient'
      })
      expect(recipient?.note?.kind).toBe('status')
      expect(recipient?.developerContext).not.toContain('接口必须')
    }

    const beforeDisable = await store.snapshot(scopeA)
    const disabled = await store.setEnabled(scopeA, beforeDisable.revision, false)
    expect((await service.snapshot(scopeA)).enabled).toBe(false)
    const disabledPlan = await turn.plan('recipient-a', message, null, {
      clientMessageId: 'disabled'
    })
    expect(disabledPlan?.developerContext).toContain('Sharing: disabled.')
    expect(disabledPlan?.developerContext).not.toContain('接口必须')
    await store.setEnabled(scopeA, disabled.revision, true)

    unavailable = false
    const recovered = await service.snapshot(scopeA)
    expect(recovered.entries.map((entry) => entry.summary)).toEqual([
      ...(failure === 'unknown scope' ? [] : ['接口必须支持分页']),
      '接口必须保留审计记录',
      '接口必须校验分页参数'
    ])
    expect(recovered.entries.every((entry) => entry.status === 'confirmed')).toBe(true)
    const retried = await turn.plan('recipient-a', message, null, {
      clientMessageId: 'recovered'
    })
    expect(retried?.developerContext).toContain('接口必须保留审计记录')
    expect(retried?.developerContext).toContain('接口必须校验分页参数')
    expect(retried?.developerContext).not.toContain('缓存必须按租户隔离')
    await service.flush()
  }
)

async function observedJournal(root: string, sessionId: string, service: ProjectContextService) {
  const journal = await journals.open({
    stateDirectory: root,
    identity: {
      sessionId,
      workspaceId: sessionId.endsWith('-a') ? 'workspace-a' : 'workspace-b',
      hostId: 'local',
      agent: 'codex',
      providerHandle: null
    }
  })
  journal.observeCommits((commit) => service.observe(sessionId, journal, commit))
  return journal
}

async function appendRequirement(
  journal: Awaited<ReturnType<typeof observedJournal>>,
  clientMessageId: string,
  text: string
) {
  await journal.appendSubmission({
    clientMessageId,
    payloadFingerprint: clientMessageId,
    body: { kind: 'message', role: 'user', blocks: [{ type: 'text', text }] },
    fence: 1,
    source: { kind: 'user' }
  })
}

it('preserves prompt-cache stability across consecutive turns: skips empty/self-echo/unchanged packets and deduplicates notices', async () => {
  const root = await mkdtemp(join(tmpdir(), 'context-cache-stability-'))
  roots.push(root)
  const scope = {
    projectId: 'project-cache',
    repoId: 'repo-cache',
    name: 'Project Cache',
    hostId: 'local',
    wslDistro: null
  }
  const store = new ProjectContextStore(join(root, 'shared'))
  let failResolve = false
  const service = new ProjectContextService({
    store,
    resolveSession: async (sessionId) => {
      if (failResolve) {
        throw new Error('temporary outage')
      }
      return {
        scope,
        origin: {
          sessionId,
          sessionName: sessionId,
          agent: sessionId === 'solo-antigravity' ? 'antigravity' : 'codex',
          workspaceId: 'workspace-cache',
          worktreePath: '/project-cache',
          branch: 'main',
          head: 'abc123'
        }
      }
    },
    warn: () => {}
  })

  const turn = service.withTurnContext(undefined)
  const soloJournal = await observedJournal(root, 'solo-antigravity', service)

  // 1. Brand-new solo session with 0 entries injects nothing (0 chars, 0 tokens).
  const turn1 = await turn.plan(
    'solo-antigravity',
    { kind: 'message', role: 'user', blocks: [{ type: 'text', text: '帮我重构登录流程' }] },
    null,
    { clientMessageId: 'solo-1' }
  )
  expect(turn1).toBeNull()

  // 2. Even after the solo session captures its own requirement, it must not echo it back to itself.
  await appendRequirement(soloJournal, 'solo-req-1', '登录流程必须支持单点登录')
  await service.flush(scope)
  expect((await service.snapshot(scope)).entries).toHaveLength(1)
  const turn2 = await turn.plan(
    'solo-antigravity',
    { kind: 'message', role: 'user', blocks: [{ type: 'text', text: '继续写测试' }] },
    null,
    { clientMessageId: 'solo-2' }
  )
  expect(turn2).toBeNull()

  // 3. A DIFFERENT session in the same project receives the compact packet ONCE on Turn 1.
  const otherTurn1 = await turn.plan(
    'codex-worker',
    { kind: 'message', role: 'user', blocks: [{ type: 'text', text: '排查登录问题' }] },
    null,
    { clientMessageId: 'other-1' }
  )
  expect(otherTurn1?.developerContext).toContain('登录流程必须支持单点登录')
  expect(otherTurn1?.developerContext?.length ?? 0).toBeLessThanOrEqual(4_000)
  // No volatile revision field inside the injected JSON.
  expect(otherTurn1?.developerContext).not.toContain('"revision":')
  otherTurn1?.given({ instructionsRecorded: false })

  // Recording receipt must NOT bump snapshot.revision or trigger re-injection on Turn 2/3.
  const revBeforeReceipt = (await service.snapshot(scope)).revision
  await store.received(scope, 'codex-worker', 'other-1', 500)
  expect((await service.snapshot(scope)).revision).toBe(revBeforeReceipt)

  // 4. Consecutive turns with completely different user queries return null (100% cache hit).
  const otherTurn2 = await turn.plan(
    'codex-worker',
    { kind: 'message', role: 'user', blocks: [{ type: 'text', text: '完全不同的第二个问题' }] },
    null,
    { clientMessageId: 'other-2' }
  )
  expect(otherTurn2).toBeNull()

  const otherTurn3 = await turn.plan(
    'codex-worker',
    { kind: 'message', role: 'user', blocks: [{ type: 'text', text: '运行单元测试' }] },
    null,
    { clientMessageId: 'other-3' }
  )
  expect(otherTurn3).toBeNull()

  // 5. Degraded project memory emits the unavailable notice once, not on every turn.
  failResolve = true
  const degraded1 = await turn.plan(
    'codex-worker',
    { kind: 'message', role: 'user', blocks: [{ type: 'text', text: '继续' }] },
    null,
    { clientMessageId: 'other-4' }
  )
  expect(degraded1?.developerContext).toContain('Project memory unavailable')
  degraded1?.given({ instructionsRecorded: false })

  const degraded2 = await turn.plan(
    'codex-worker',
    { kind: 'message', role: 'user', blocks: [{ type: 'text', text: '再继续' }] },
    null,
    { clientMessageId: 'other-5' }
  )
  expect(degraded2).toBeNull()
})

it('allows only transport-proven human reviewers to change shared project facts', () => {
  for (const caller of [
    undefined,
    { kind: 'local-cli' as const },
    { kind: 'paired-device' as const, deviceId: 'phone', agent: true as const }
  ]) {
    expect(() => assertProjectContextReviewer(caller)).toThrow('Agent callers cannot')
  }
  expect(() => assertProjectContextReviewer({ kind: 'desktop' })).not.toThrow()
  expect(() =>
    assertProjectContextReviewer({ kind: 'paired-device', deviceId: 'phone' })
  ).not.toThrow()
})

it('caps unavailableNoted sessions at 2,000 and evicts oldest entries', async () => {
  const root = await mkdtemp(join(tmpdir(), 'context-unavail-cap-'))
  roots.push(root)
  const store = new ProjectContextStore(join(root, 'shared'))
  const service = new ProjectContextService({
    store,
    resolveSession: async () => {
      throw new Error('storage down')
    },
    warn: () => {}
  })
  const turn = service.withTurnContext(undefined)
  const msg: AgentJournalMessageItem = {
    kind: 'message',
    role: 'user',
    blocks: [{ type: 'text', text: 'ping' }]
  }

  // Record 2,001 distinct degraded sessions: session-0 must be evicted.
  for (let i = 0; i <= 2_000; i += 1) {
    const plan = await turn.plan(`sess-${i}`, msg, null, { clientMessageId: `m-${i}` })
    expect(plan?.developerContext).toContain('Project memory unavailable')
    plan?.given({ instructionsRecorded: false })
  }

  // Recent session is still suppressed, while evicted oldest session-0 notifies again.
  expect(await turn.plan('sess-2000', msg, null, { clientMessageId: 'm-again-last' })).toBeNull()
  const renotified = await turn.plan('sess-0', msg, null, { clientMessageId: 'm-again-0' })
  expect(renotified?.developerContext).toContain('Project memory unavailable')
})
