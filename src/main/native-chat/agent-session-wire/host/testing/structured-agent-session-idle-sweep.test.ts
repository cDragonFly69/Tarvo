import { assert, expect, it, vi } from 'vitest'
import { codexProviderHandle } from '../../../../../shared/agent-session/lifecycle/provider-handles/agent-session-provider-handle-encoding'
import {
  HOST_TEST_SESSION,
  hostTestAttachParams
} from './structured-agent-session-host-test-data.test-fixture'
import {
  REST_TEST_CALLER,
  createRestTestRig,
  sweepOnce
} from './structured-agent-session-rest-test-rig.test-fixture'

it('retires other idle conversations while one session lane is blocked across sweeps', async () => {
  const rig = await createRestTestRig({ idleSweep: { intervalMs: 3_600_000 } })
  const { host, clock } = rig
  const blocked = Promise.withResolvers<void>()
  let sweep: Promise<void> | undefined
  try {
    const first = hostTestAttachParams(null)
    expect((await host.attach(REST_TEST_CALLER, first)).ok).toBe(true)
    expect(host.hasSession(HOST_TEST_SESSION)).toBe(true)
    const sibling = 'session-beta'
    const threadId = '019fd532-7c11-7a90-b6de-4e1a2c3d5f61'
    const acquire = rig.adapter.acquire.getMockImplementation()
    assert.isDefined(acquire)
    rig.adapter.acquire.mockImplementationOnce(async (params) => {
      const result = await acquire(params)
      assert.isDefined(result.link)
      return {
        ...result,
        link: { ...result.link, origin: 'created', handle: codexProviderHandle(threadId) }
      }
    })
    const second = hostTestAttachParams(null, {
      envelope: { ...hostTestAttachParams(null).envelope, sessionId: sibling },
      providerHandle: { kind: 'codex', threadId }
    })
    expect((await host.attach(REST_TEST_CALLER, second)).ok).toBe(true)
    expect(host.hasSession(sibling)).toBe(true)
    const { runtimeState } = host.collaboratorsForTests()
    await vi.waitFor(() => {
      expect(runtimeState.hasDeliveryWork(HOST_TEST_SESSION)).toBe(false)
      expect(runtimeState.hasDeliveryWork(sibling)).toBe(false)
    })
    void host.serialize(HOST_TEST_SESSION, () => blocked.promise)
    sweep = sweepOnce(host)
    // Let the sibling complete its first, not-yet-due check before advancing time.
    await host.serialize(sibling, () => Promise.resolve())
    clock.now += 31 * 60_000
    await sweepOnce(host)
    expect(host.hasSession(sibling)).toBe(false)
    expect(host.hasSession(HOST_TEST_SESSION)).toBe(true)
    expect((await host.conversation(sibling)).child).toBeNull()
    expect(rig.store.getRecord(sibling)?.providerHandleChain.at(-1)?.handle).toEqual(
      codexProviderHandle(threadId)
    )
  } finally {
    blocked.resolve()
    await sweep
    await rig.dispose()
  }
})
