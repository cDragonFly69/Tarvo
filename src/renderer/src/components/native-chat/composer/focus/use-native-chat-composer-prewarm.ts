// Gently prewarm an idle structured chat's agent process when its composer becomes active,
// focused, or typed into. Strictly throttled per session so tab switching never spams IPC;
// forwards current send options so the prewarmed child matches the next send's launch signature.

import { useCallback, useEffect, useLayoutEffect, useRef, type RefObject } from 'react'
import type { RuntimeClientTarget } from '../../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import { callStructuredAgentSession } from '@/runtime/native-chat/requests/structured-agent-session-call'

const PREWARM_CLIENT_THROTTLE_MS = 15_000

const lastPrewarmRequestedAt = new Map<string, { agent?: string; at: number }>()

export function resetComposerPrewarmThrottleForTests(): void {
  lastPrewarmRequestedAt.clear()
}

type PrewarmOutcome = {
  status?: string
  reason?: string
}

function isStrictOptionsRejection(error: unknown): boolean {
  if (typeof error === 'object' && error !== null && 'code' in error && error.code === -32602) {
    return true
  }
  const message = error instanceof Error ? error.message : String(error)
  return /unrecognized|invalid params|unknown key|options|strict|-32602/i.test(message)
}

function readCleanOptions(
  readPrewarmOptions?: () => Readonly<Record<string, string>> | undefined
): Record<string, string> | undefined {
  const raw = readPrewarmOptions?.()
  if (!raw) {
    return undefined
  }
  const clean: Record<string, string> = {}
  let count = 0
  for (const [key, value] of Object.entries(raw)) {
    if (typeof value === 'string' && value.length > 0) {
      clean[key] = value
      count += 1
    }
  }
  return count > 0 ? clean : undefined
}

export function useNativeChatComposerPrewarm(
  structuredTransport:
    | {
        sessionId?: string
        agent?: string
        runtimeEnvironmentId?: string | null
        sessionPending?: boolean
        isVisible?: boolean
        readPrewarmOptions?: () => Readonly<Record<string, string>> | undefined
      }
    | undefined,
  enabled = true,
  composerRootRef?: RefObject<HTMLElement | null>
): void {
  const sessionId = structuredTransport?.sessionId
  const runtimeEnvironmentId = structuredTransport?.runtimeEnvironmentId ?? null
  const sessionPending = structuredTransport?.sessionPending === true
  const isVisible = structuredTransport?.isVisible !== false
  const readOptionsRef = useRef(structuredTransport?.readPrewarmOptions)
  const agent = structuredTransport?.agent
  useLayoutEffect(() => {
    readOptionsRef.current = structuredTransport?.readPrewarmOptions
  }, [structuredTransport?.readPrewarmOptions])

  const triggerPrewarm = useCallback(() => {
    if (
      !enabled ||
      !isVisible ||
      !sessionId ||
      sessionPending ||
      sessionId.startsWith('bot-group:')
    ) {
      return
    }
    const now = Date.now()
    const previous = lastPrewarmRequestedAt.get(sessionId)
    if (previous && previous.agent === agent && now - previous.at < PREWARM_CLIENT_THROTTLE_MS) {
      return
    }
    const request = { agent, at: now }
    lastPrewarmRequestedAt.set(sessionId, request)
    const target: RuntimeClientTarget = runtimeEnvironmentId
      ? { kind: 'environment', environmentId: runtimeEnvironmentId }
      : { kind: 'local' }
    const options = readCleanOptions(readOptionsRef.current)
    const requestPrewarm = async (): Promise<PrewarmOutcome | undefined> => {
      try {
        return await callStructuredAgentSession<PrewarmOutcome>(target, 'agentSession.prewarm', {
          sessionId,
          ...(options ? { options } : {})
        })
      } catch (error) {
        if (!options || !isStrictOptionsRejection(error)) {
          return undefined
        }
        return await callStructuredAgentSession<PrewarmOutcome>(target, 'agentSession.prewarm', {
          sessionId
        }).catch(() => undefined)
      }
    }
    void requestPrewarm()
      .then((outcome) => {
        if (
          outcome?.status === 'skipped' &&
          outcome.reason === 'busy' &&
          lastPrewarmRequestedAt.get(sessionId) === request
        ) {
          lastPrewarmRequestedAt.delete(sessionId)
        }
      })
      .catch(() => undefined)
  }, [agent, enabled, isVisible, runtimeEnvironmentId, sessionId, sessionPending])

  useEffect(() => {
    triggerPrewarm()
  }, [triggerPrewarm])

  useEffect(() => {
    if (!enabled || !isVisible || !sessionId || sessionPending) {
      return
    }
    const targetNode: EventTarget = composerRootRef?.current ?? document
    const onFocusIn = (event: Event) => {
      if (
        !composerRootRef?.current &&
        event.target instanceof Element &&
        !event.target.closest('[data-native-chat-composer-scope]')
      ) {
        return
      }
      triggerPrewarm()
    }
    const onKeyDown = (event: Event) => {
      const keyboard = event as KeyboardEvent
      if (keyboard.metaKey || keyboard.ctrlKey || keyboard.altKey) {
        return
      }
      if (
        !composerRootRef?.current &&
        event.target instanceof Element &&
        !event.target.closest('[data-native-chat-composer-scope]')
      ) {
        return
      }
      triggerPrewarm()
    }
    targetNode.addEventListener('focusin', onFocusIn)
    targetNode.addEventListener('keydown', onKeyDown)
    return () => {
      targetNode.removeEventListener('focusin', onFocusIn)
      targetNode.removeEventListener('keydown', onKeyDown)
    }
  }, [composerRootRef, enabled, isVisible, sessionId, sessionPending, triggerPrewarm])
}
