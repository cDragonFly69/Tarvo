import { randomUUID } from 'node:crypto'
import { isTuiAgent } from '../../shared/agent-launch/catalog/tui-agent-config'
import {
  agentSessionExecutionLocationsEqual,
  isAgentSessionId,
  type AgentSessionRecord
} from '../../shared/agent-session/lifecycle/agent-session-record'
import { structuredAgentSessionCreateParams } from '../../shared/agent-session/lifecycle/operations/structured-agent-session-create'
import { isBotGroupMemberSession } from '../../shared/bots/bot-group'
import {
  type DraftChatChoice,
  isCcSwitchEffort,
  isCcSwitchModelId,
  isCcSwitchRoute
} from '../../shared/cc-switch/cc-switch-types'
import { isNativeLocalLocation } from '../../shared/execution-host/execution-host'
import type { StructuredAgentSessionHost } from '../native-chat/agent-session-wire/host/structured-agent-session-host'
import { prepareStructuredAgentSessionCreateForWorktree } from '../runtime/rpc/methods/structured-sessions/creation/structured-agent-session-create'
import { hasDraftIdentity } from '../runtime/agent-session/records/agent-session-record-founding'
import type { TavroRuntimeService } from '../runtime/tavro-runtime'

export function isDraftChatChoice(value: unknown): value is DraftChatChoice {
  if (
    !value ||
    typeof value !== 'object' ||
    !('sessionId' in value) ||
    !isAgentSessionId(value.sessionId) ||
    !('agent' in value) ||
    typeof value.agent !== 'string' ||
    !isTuiAgent(value.agent) ||
    !('route' in value)
  ) {
    return false
  }
  const model = 'model' in value ? value.model : undefined
  const effort = 'effort' in value ? value.effort : undefined
  return (
    (model === undefined || isCcSwitchModelId(model)) &&
    (effort === undefined || (model !== undefined && isCcSwitchEffort(effort))) &&
    (value.route === null ||
      (isCcSwitchRoute(value.route) &&
        value.route.app === value.agent &&
        value.route.model === model &&
        value.route.effort === effort))
  )
}

export function canSwitchDraftRecord(
  host: StructuredAgentSessionHost,
  record: AgentSessionRecord,
  session: {
    params: { provider: string; adopt?: unknown; fork?: unknown }
    prewarmedDraft?: boolean
  }
): boolean {
  const { store } = host.deps
  if (
    host.deps.isBotHome?.(record.location.workspaceId) ||
    isBotGroupMemberSession(record.sessionId)
  ) {
    return false
  }
  if (!isNativeLocalLocation(record.location)) {
    return false
  }
  return (
    session.params.provider === record.provider &&
    hasDraftIdentity(record, session.prewarmedDraft === true) &&
    !session.params.adopt &&
    !session.params.fork &&
    store.admittedSendCount(record.sessionId) === 0
  )
}

/** Bot-owned chats and confirmed history take the new-tab path. */
export async function switchDraftChat(
  host: StructuredAgentSessionHost,
  runtime: TavroRuntimeService,
  choice: DraftChatChoice
): Promise<boolean> {
  const { sessionId, agent, model, effort, route } = choice
  const { store } = host.deps
  const before = store.requireWritableRecord(sessionId)
  if (host.deps.isBotHome?.(before.location.workspaceId) || isBotGroupMemberSession(sessionId)) {
    return false
  }
  if (!isNativeLocalLocation(before.location)) {
    throw new Error('This chat belongs to another host.')
  }
  const session = await host.conversation(sessionId)
  const isDraft = () => {
    const record = store.requireWritableRecord(sessionId)
    if (record.provider !== before.provider || session.params.provider !== record.provider) {
      throw new Error('The chat tool changed during the switch.')
    }
    return canSwitchDraftRecord(host, record, session)
  }
  if (!isDraft()) {
    return false
  }
  const content = await session.journal.reads.savedContent()
  if (content === 'uncertain') {
    throw new Error('Could not verify chat history.')
  }
  if (content === 'content' || (await session.journal.reads.sendFingerprints()).length > 0) {
    return false
  }
  const params = structuredAgentSessionCreateParams({
    sessionId,
    agent,
    worktree: `id:${before.location.workspaceId}`,
    randomUuid: randomUUID,
    ...(model
      ? {
          optionsMode: 'replace-model-selection',
          options: { model, ...(effort ? { effort } : {}) }
        }
      : {}),
    ...(route ? { ccSwitchRoute: route } : {})
  })
  const { attachParams } = await prepareStructuredAgentSessionCreateForWorktree({
    ...params,
    runtime,
    atRest: true,
    ensureHost: async () => host,
    caller: { callerKey: 'trusted-local:switch-draft', userClient: 'desktop' }
  })
  if (!agentSessionExecutionLocationsEqual(attachParams.location, before.location)) {
    throw new Error('The workspace changed during the switch.')
  }
  const assertDraft = () => {
    if (!isDraft() || !host.isSessionTabVisible(sessionId)) {
      throw new Error('The chat changed during the switch.')
    }
  }
  await host.serialize(sessionId, async () => {
    assertDraft()
    await host.cancelDraftPrewarm(sessionId)
  })
  await host.reads.startAttemptsEnded(sessionId)
  return host.launchChanges().change(sessionId, async (assertCurrent) => {
    const check = () => {
      assertCurrent()
      assertDraft()
    }
    check()
    const current = store.requireWritableRecord(sessionId)
    const next = await store.updateRecord(
      sessionId,
      {
        kind: 'switch-draft',
        now: Date.now(),
        prewarmedDraft: session.prewarmedDraft === true,
        launch: {
          provider: agent,
          accountHome: attachParams.accountHome,
          options: attachParams.options,
          modelPicked: attachParams.modelPicked,
          ccSwitch: attachParams.ccSwitch,
          launchArgs: attachParams.launchArgs
        }
      },
      check
    )
    session.params = attachParams
    session.prewarmedDraft = false
    session.journal.identity.agent = next.provider
    session.journal.identity.providerHandle = null
    delete session.lastEndedChild
    runtime.refreshDraftChatTab(current.location.workspaceId, sessionId, agent)
    return true
  })
}
