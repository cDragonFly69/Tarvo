import { afterEach, expect, test } from 'vitest'
import type { CcSwitchRouteBinding } from '../../shared/cc-switch/cc-switch-types'
import { AGENT_SESSION_MODEL_SELECTION_PRESENTATION } from '../../shared/agent-session/options/agent-session-model-selection'
import { structuredAgentSessionStatusBlock } from '../../shared/agent-session/view/structured-agent-session-status-block'
import { nativeChatNoticeLook } from '../../shared/native-chat/transcript/notices/native-chat-notice'
import {
  createQueuedMessageTestRig,
  QUEUED_RIG_CALLER,
  type QueuedMessageTestRig
} from '../native-chat/agent-session-wire/host/testing/structured-agent-session-queued-message-rig.test-fixture'
import {
  HOST_TEST_SESSION as SESSION,
  hostTestOperationId
} from '../native-chat/agent-session-wire/host/testing/structured-agent-session-host-test-data.test-fixture'
import { eventually } from '../native-chat/agent-session-wire/host/testing/structured-agent-session-queued-message-rig-provider.test-fixture'
import { commitStructuredAgentSessionModelSelection } from '../native-chat/agent-session-wire/options/structured-agent-session-model-selection'
import { changeCcSwitchSessionRoute } from './cc-switch-session-selection'

let rig: QueuedMessageTestRig | undefined
afterEach(async () => rig?.dispose())

async function chat() {
  const current = await createQueuedMessageTestRig({ restartable: true })
  rig = current
  await eventually(() =>
    expect(current.host.collaboratorsForTests().sessions.get(SESSION)?.child?.phase).toBe('ready')
  )
  return current
}

async function selections(current: QueuedMessageTestRig) {
  const result = await current.host.history({ sessionId: SESSION, direction: 'tail' })
  if (!result.ok) {
    throw new Error('History was refused')
  }
  return result.page.items.flatMap(({ body }) =>
    body.kind === 'status' && body.presentation === AGENT_SESSION_MODEL_SELECTION_PRESENTATION
      ? [nativeChatNoticeLook(structuredAgentSessionStatusBlock(body))]
      : []
  )
}

test('route history retains named model and effort changes through restart and skips repeated and rejected changes', async () => {
  const current = await chat()
  const binding: CcSwitchRouteBinding = {
    route: { app: 'codex', providerId: `ccs-${'a'.repeat(64)}`, model: 'DeepSeek-V4' },
    endpointIdentity: 'f'.repeat(64)
  }
  const choose = (next: CcSwitchRouteBinding) =>
    changeCcSwitchSessionRoute(current.host, SESSION, next, undefined, true, 'DeepSeek 官方 API')
  await choose(binding)
  await choose(binding)
  await choose({ ...binding, route: { ...binding.route, effort: 'high' } })
  await current.workingSend()
  await choose({ ...binding, route: { ...binding.route, model: 'next-turn-model' } })
  await expect(
    choose({ ...binding, route: { ...binding.route, providerId: `ccs-${'b'.repeat(64)}` } })
  ).rejects.toThrow('current work and queued messages')
  await current.crashRestartHostFromDisk()
  expect(current.store.getRecord(SESSION)?.options?.model).toBe('next-turn-model')
  expect(await selections(current)).toEqual([
    {
      kind: 'model-selection',
      selection: { model: 'DeepSeek-V4', source: 'api', sourceName: 'DeepSeek 官方 API' }
    },
    {
      kind: 'model-selection',
      selection: {
        model: 'DeepSeek-V4',
        source: 'api',
        sourceName: 'DeepSeek 官方 API',
        effort: 'high'
      }
    },
    {
      kind: 'model-selection',
      selection: { model: 'next-turn-model', source: 'api', sourceName: 'DeepSeek 官方 API' }
    }
  ])
})

test('a native model operation and its retry persist one history mark with the saved selection', async () => {
  const current = await chat()
  const fields = { key: 'model', value: 'gpt-6.2-astra' }
  const params = {
    ...fields,
    envelope: current.envelope(fields, 'agentSession.setOption', hostTestOperationId())
  }
  expect(await current.host.setOption(QUEUED_RIG_CALLER, params)).toMatchObject({ ok: true })
  expect(await current.host.setOption(QUEUED_RIG_CALLER, params)).toMatchObject({ ok: true })
  expect(
    await current.host.setOption(QUEUED_RIG_CALLER, {
      ...fields,
      envelope: current.envelope(fields, 'agentSession.setOption', hostTestOperationId())
    })
  ).toMatchObject({ ok: true })
  expect(
    await current.host.setOption(QUEUED_RIG_CALLER, {
      key: 'effort',
      value: 'high',
      envelope: current.envelope(
        { key: 'effort', value: 'high' },
        'agentSession.setOption',
        hostTestOperationId()
      )
    })
  ).toMatchObject({ ok: true })
  await current.crashRestartHostFromDisk()
  expect(current.store.getRecord(SESSION)?.options?.model).toBe('gpt-6.2-astra')
  expect(current.store.getRecord(SESSION)?.options?.effort).toBe('high')
  expect(await selections(current)).toEqual([
    { kind: 'model-selection', selection: { model: 'gpt-6.2-astra', source: 'client' } },
    {
      kind: 'model-selection',
      selection: { model: 'gpt-6.2-astra', source: 'client', effort: 'high' }
    }
  ])
})

test('a failed journal transaction rolls back the model selection and its history mark together', async () => {
  const current = await chat()
  const before = current.store.requireWritableRecord(SESSION)
  const { journal } = await current.host.conversation(SESSION)
  const command = {
    kind: 'pick-option' as const,
    args: {
      sessionId: SESSION,
      fence: before.lease.runtimeFence,
      key: 'model',
      value: 'gpt-6.2-astra',
      models: undefined,
      now: Date.now()
    }
  }
  const staleReceipt = current.store.conversationReceipts.modelSelection(SESSION, {
    ...command,
    args: { ...command.args, fence: command.args.fence + 1 }
  })
  await expect(
    commitStructuredAgentSessionModelSelection(
      current.store,
      {
        sessionId: SESSION,
        journal,
        operationReceipt: staleReceipt
      },
      command
    )
  ).rejects.toThrow()
  await current.crashRestartHostFromDisk()
  expect(current.store.getRecord(SESSION)?.options).toEqual(before.options)
  expect(await selections(current)).toEqual([])
})
