import { AGENT_SESSION_FOUNDING_FENCE } from '../../../../shared/agent-session/lifecycle/leases/agent-session-conversation-view'
import { AGENT_CHAT_PERMISSION_MODE_OPTION_ID } from '../../../../shared/agent-launch/permissions/agent-chat-permission-mode'
import {
  AGENT_SESSION_RECORD_SCHEMA_VERSION,
  type AgentSessionRecord
} from '../../../../shared/agent-session/lifecycle/agent-session-record'
import { normalizeAgentSessionConversationName } from '../../../../shared/agent-session/conversation-naming/agent-session-conversation-name'

export function hasDraftIdentity(record: AgentSessionRecord, prewarmedDraft: boolean): boolean {
  return (
    !record.lastTurn &&
    !record.forkedFrom &&
    !record.providerContextBoundary &&
    !record.rewind &&
    !record.conversationCommand &&
    (record.providerHandleChain.length === 0 || prewarmedDraft)
  )
}

export type DraftLaunchChange = {
  kind: 'switch-draft'
  launch: Pick<
    AgentSessionRecordIdentity,
    'provider' | 'accountHome' | 'options' | 'modelPicked' | 'ccSwitch' | 'launchArgs'
  >
  prewarmedDraft: boolean
  now: number
}

export function replaceDraftLaunch(
  record: AgentSessionRecord,
  command: DraftLaunchChange
): AgentSessionRecord {
  if (!hasDraftIdentity(record, command.prewarmedDraft)) {
    throw new Error('This chat already has history.')
  }
  if (
    record.lease.claimStatus !== 'released' ||
    record.lease.ownerProcess ||
    record.lease.unreconciled
  ) {
    throw new Error('The previous chat tool is still running.')
  }
  return {
    ...agentSessionRecordIdentityFields(
      {
        ...command.launch,
        sessionId: record.sessionId,
        location: record.location,
        conversationName: record.conversationName,
        launchDirectory: record.launchDirectory
      },
      command.now
    ),
    createdAt: record.createdAt,
    conversationNameSource: record.conversationNameSource,
    providerHandleChain: [],
    lease: { ...record.lease, provenHandleLinkId: null }
  }
}

export type AgentSessionRecordIdentity = Pick<
  AgentSessionRecord,
  | 'sessionId'
  | 'location'
  | 'provider'
  | 'accountHome'
  | 'options'
  | 'modelPicked'
  | 'ccSwitch'
  | 'launchArgs'
  | 'launchDirectory'
  | 'forkedFrom'
  | 'conversationName'
>

export function agentSessionRecordIdentityFields(
  identity: AgentSessionRecordIdentity,
  now: number
) {
  // Wire options carry permission mode; records store it separately.
  const { [AGENT_CHAT_PERMISSION_MODE_OPTION_ID]: permissionMode, ...options } =
    identity.options ?? {}
  const conversationName = normalizeAgentSessionConversationName(identity.conversationName)
  return {
    schemaVersion: AGENT_SESSION_RECORD_SCHEMA_VERSION,
    sessionId: identity.sessionId,
    location: identity.location,
    provider: identity.provider,
    accountHome: identity.accountHome,
    ...(identity.forkedFrom ? { forkedFrom: identity.forkedFrom } : {}),
    ...(Object.keys(options).length > 0 ? { options } : {}),
    ...(identity.modelPicked ? { modelPicked: true as const } : {}),
    ...(identity.ccSwitch ? { ccSwitch: identity.ccSwitch } : {}),
    ...(permissionMode ? { permissionMode } : {}),
    ...(identity.launchArgs ? { launchArgs: [...identity.launchArgs] } : {}),
    // /clear retains its tab and launch directory.
    ...(identity.launchDirectory ? { launchDirectory: identity.launchDirectory } : {}),
    ...(conversationName ? { conversationName } : {}),
    createdAt: now,
    updatedAt: now
  }
}

/** An empty handle chain starts a fresh conversation on first send rather than resuming one. */
export function foundAgentSessionRecord(
  identity: AgentSessionRecordIdentity,
  lease: { claimKeyId: string; now: number }
): AgentSessionRecord {
  return {
    ...agentSessionRecordIdentityFields(identity, lease.now),
    providerHandleChain: [],
    lease: {
      sessionId: identity.sessionId,
      runtimeKind: 'native',
      // Wire expected fences must be positive; zero cannot represent a founded record.
      runtimeFence: AGENT_SESSION_FOUNDING_FENCE,
      handoffStage: null,
      provenHandleLinkId: null,
      ownerProcess: null,
      reservedSpawnToken: null,
      leaseDeadlineAt: lease.now,
      lastRenewedAt: lease.now,
      handoffOperationId: null,
      claimKeyId: lease.claimKeyId,
      claimStatus: 'released',
      unreconciled: false,
      deathEvidence: null
    }
  }
}
