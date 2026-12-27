import { useAppStore } from '@/store'
import type { RuntimeClientTarget } from '../../../../../shared/remote-runtime/host-catalog/runtime-client-target'

export type NativeChatAccountUsageModalRequest = {
  /** The chat `/usage` was typed in; the modal reads the account that chat runs on. */
  sessionId: string
  target: RuntimeClientTarget
  agent?: string
}

export function openNativeChatAccountUsageModal(request: NativeChatAccountUsageModalRequest): void {
  useAppStore.getState().openModal('chat-account-usage', {
    sessionId: request.sessionId,
    target: request.target,
    ...(request.agent ? { agent: request.agent } : {})
  })
}

export function readNativeChatAccountUsageModalRequest(
  data: Record<string, unknown>
): NativeChatAccountUsageModalRequest | null {
  const { sessionId, target, agent } = data
  if (typeof sessionId !== 'string' || typeof target !== 'object' || target === null) {
    return null
  }
  const normalizedAgent = typeof agent === 'string' && agent.trim() ? agent.trim() : undefined
  if ('kind' in target && target.kind === 'local') {
    return {
      sessionId,
      target: { kind: 'local' },
      ...(normalizedAgent ? { agent: normalizedAgent } : {})
    }
  }
  if (
    'kind' in target &&
    target.kind === 'environment' &&
    'environmentId' in target &&
    typeof target.environmentId === 'string'
  ) {
    return {
      sessionId,
      target: { kind: 'environment', environmentId: target.environmentId },
      ...(normalizedAgent ? { agent: normalizedAgent } : {})
    }
  }
  return null
}
