import { expect, test, vi } from 'vitest'
import { hostTestAttachParams } from '../native-chat/agent-session-wire/host/testing/structured-agent-session-host-test-data.test-fixture'
import {
  createRestTestRig,
  foundRestTestChat,
  REST_TEST_CALLER
} from '../native-chat/agent-session-wire/host/testing/structured-agent-session-rest-test-rig.test-fixture'
import { TavroRuntimeService } from '../runtime/tavro-runtime'
import { switchDraftChat } from './switch-draft-chat'

test('a warm draft releases its lease and starts the next agent with its own identity', async () => {
  const rig = await createRestTestRig()
  try {
    const draft = hostTestAttachParams(null, { providerHandle: undefined })
    const { sessionId } = draft.envelope
    const { workspaceId } = draft.location
    const { host, store } = rig
    expect((await host.create(REST_TEST_CALLER, draft)).ok).toBe(true)
    await store.setSessionTabVisibility(sessionId, true)
    const runtime = new TavroRuntimeService()
    runtime.projectStructuredAgentSessionTab({
      workspaceId,
      sessionId,
      agent: 'codex',
      activate: true
    })
    const accountHome = { variable: 'CLAUDE_CONFIG_DIR', path: '/home/dev/.claude' } as const
    vi.spyOn(runtime, 'resolveStructuredAgentSessionCreateIntent').mockResolvedValue({
      ...draft,
      agent: 'claude',
      provider: 'claude',
      accountHome
    })
    expect(await host.prewarm(sessionId)).toEqual({ status: 'started' })
    await host.reads.startAttemptsEnded(sessionId)
    const record = () => store.requireWritableRecord(sessionId)
    expect(record().lease.ownerProcess).toBeTruthy()
    const model = 'claude-sonnet-4-6'
    expect(
      await switchDraftChat(host, runtime, { sessionId, agent: 'claude', model, route: null })
    ).toBe(true)
    expect(record()).toMatchObject({
      provider: 'claude',
      accountHome,
      options: { model },
      providerHandleChain: [],
      lease: { ownerProcess: null, claimStatus: 'released' }
    })
    expect(runtime.mobileSessionTabsByWorktree.get(workspaceId)?.tabs).toMatchObject([
      { sessionId, agent: 'claude', title: expect.stringMatching(/Claude/) }
    ])
    expect((await host.conversation(sessionId)).params).toMatchObject({
      provider: 'claude',
      accountHome,
      options: { model }
    })
  } finally {
    await rig.dispose()
  }
})

test('a real send protects the conversation from an in-place CLI switch', async () => {
  const rig = await createRestTestRig()
  try {
    await foundRestTestChat(rig)
    const { sessionId } = hostTestAttachParams(null).envelope
    expect(
      await switchDraftChat(rig.host, new TavroRuntimeService(), {
        sessionId,
        agent: 'claude',
        route: null
      })
    ).toBe(false)
    expect(rig.store.requireWritableRecord(sessionId).provider).toBe('codex')
  } finally {
    await rig.dispose()
  }
})

test.each([
  ['home-chat', 'bot-home'],
  ['bot-group-member-alice', 'group']
])('leaves the provider of Bot-owned draft %s unchanged', async (sessionId, workspaceId) => {
  const rig = await createRestTestRig({ isBotHome: (id) => id === 'bot-home' })
  try {
    const { envelope, location } = hostTestAttachParams(null)
    const draft = hostTestAttachParams(null, {
      envelope: { ...envelope, sessionId },
      location: { ...location, workspaceId },
      providerHandle: undefined
    })
    expect((await rig.host.attach(REST_TEST_CALLER, draft)).ok).toBe(true)
    const changed = await switchDraftChat(rig.host, new TavroRuntimeService(), {
      sessionId,
      agent: 'claude',
      route: null
    })
    expect(changed).toBe(false)
    expect(rig.store.requireWritableRecord(sessionId).provider).toBe('codex')
  } finally {
    await rig.dispose()
  }
})
