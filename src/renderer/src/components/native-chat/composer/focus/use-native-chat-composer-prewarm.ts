// Gently prewarm an idle structured chat's agent process when its composer becomes active.
// Strictly throttled per session so tab switching never spams IPC; older hosts ignore it safely.

import { useEffect } from 'react'
import type { RuntimeClientTarget } from '../../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import { callStructuredAgentSession } from '@/runtime/native-chat/requests/structured-agent-session-call'

const PREWARM_CLIENT_THROTTLE_MS = 15_000

const lastPrewarmRequestedAt = new Map<string, number>()

export function resetComposerPrewarmThrottleForTests(): void {
  lastPrewarmRequestedAt.clear()
}

export function useNativeChatComposerPrewarm(
  structuredTransport:
    | {
        sessionId?: string
        runtimeEnvironmentId?: string | null
        sessionPending?: boolean
      }
    | undefined,
  enabled = true
): void {
  const sessionId = structuredTransport?.sessionId
  const runtimeEnvironmentId = structuredTransport?.runtimeEnvironmentId ?? null
  const sessionPending = structuredTransport?.sessionPending === true

  useEffect(() => {
    if (!enabled || !sessionId || sessionPending) {
      return
    }
    const now = Date.now()
    const previous = lastPrewarmRequestedAt.get(sessionId)
    if (previous !== undefined && now - previous < PREWARM_CLIENT_THROTTLE_MS) {
      return
    }
    lastPrewarmRequestedAt.set(sessionId, now)
    const target: RuntimeClientTarget = runtimeEnvironmentId
      ? { kind: 'environment', environmentId: runtimeEnvironmentId }
      : { kind: 'local' }
    void callStructuredAgentSession(target, 'agentSession.prewarm', { sessionId }).catch(
      () => undefined
    )
  }, [enabled, runtimeEnvironmentId, sessionId, sessionPending])
}
