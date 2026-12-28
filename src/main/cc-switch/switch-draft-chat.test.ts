import { expect, test } from 'vitest'
import { hostTestAttachParams } from '../native-chat/agent-session-wire/host/testing/structured-agent-session-host-test-data.test-fixture'
import {
  createRestTestRig,
  REST_TEST_CALLER
} from '../native-chat/agent-session-wire/host/testing/structured-agent-session-rest-test-rig.test-fixture'
import { TavroRuntimeService } from '../runtime/tavro-runtime'
import { switchDraftChat } from './switch-draft-chat'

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
