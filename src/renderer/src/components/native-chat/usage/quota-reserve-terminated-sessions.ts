import { useLayoutEffect, useMemo, useRef, useSyncExternalStore } from 'react'
import { toast } from 'sonner'
import { useTranslate } from '@/i18n/use-translate'
import { useAppStore } from '@/store/index'
import { structuredChatTabById } from '@/lib/agent-session/tab-identity/structured-chat-tab-index'
import { launchAgentSessionContinuation } from '@/lib/agent-session/launch/continuation/launch-agent-session-continuation'
import { resolveNativeChatSessionContext } from '@/components/native-chat/pane/routing/native-chat-session-context'
import type { NativeChatStructuredComposerTransport } from '@/components/native-chat/composer/submit/native-chat-structured-composer-transport'
import type { NativeChatFileLinkContext } from '@/components/native-chat/links/actions/native-chat-file-link-context'
import type { NativeChatStructuredViewProps } from '@/components/native-chat/native-chat-view-types'
import { isTuiAgent } from '../../../../../shared/agent-launch/catalog/tui-agent-config'
import { buildAgentSessionContinuationPrompt } from '../../../../../shared/agent-session/conversation-context/agent-session-continuation'
import { buildAgentSessionHandoffContext } from '../../../../../shared/native-chat/transcript/agent-session-handoff-context'
import type { NativeChatMessage } from '../../../../../shared/native-chat/native-chat-types'

const STORAGE_KEY = 'tavro:quota-reserve-terminated-sessions:v1'
const MAX_STORED_ENTRIES = 200

const terminatedBySession = new Map<string, string>()
const listeners = new Set<() => void>()

let hydrated = false

function hydrateOnce(): void {
  if (hydrated) {
    return
  }
  hydrated = true
  try {
    const raw = globalThis.sessionStorage?.getItem(STORAGE_KEY)
    if (!raw) {
      return
    }
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) {
      return
    }
    for (const entry of parsed) {
      if (
        Array.isArray(entry) &&
        entry.length === 2 &&
        typeof entry[0] === 'string' &&
        typeof entry[1] === 'string'
      ) {
        terminatedBySession.set(entry[0], entry[1])
      }
    }
  } catch {
    // Ignore storage unavailability or corrupted state.
  }
}

function persist(): void {
  try {
    const entries = [...terminatedBySession.entries()].slice(-MAX_STORED_ENTRIES)
    globalThis.sessionStorage?.setItem(STORAGE_KEY, JSON.stringify(entries))
  } catch {
    // Ignore storage unavailability.
  }
}

function notify(): void {
  for (const listener of listeners) {
    listener()
  }
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function markQuotaReserveSessionTerminated(sessionId: string, turnKey: string): void {
  hydrateOnce()
  if (terminatedBySession.get(sessionId) === turnKey) {
    return
  }
  terminatedBySession.set(sessionId, turnKey)
  if (terminatedBySession.size > MAX_STORED_ENTRIES) {
    const oldest = terminatedBySession.keys().next().value
    if (oldest !== undefined) {
      terminatedBySession.delete(oldest)
    }
  }
  persist()
  notify()
}

export function clearQuotaReserveSessionTerminated(sessionId: string): void {
  hydrateOnce()
  if (!terminatedBySession.delete(sessionId)) {
    return
  }
  persist()
  notify()
}

export function isQuotaReserveSessionTerminated(
  sessionId: string,
  currentTurnKey: string | null
): boolean {
  hydrateOnce()
  if (!currentTurnKey) {
    return false
  }
  return terminatedBySession.get(sessionId) === currentTurnKey
}

export function useQuotaReserveSessionTerminated(
  sessionId: string,
  currentTurnKey: string | null
): boolean {
  const snapshot = () => isQuotaReserveSessionTerminated(sessionId, currentTurnKey)
  return useSyncExternalStore(subscribe, snapshot, snapshot)
}

export function buildTerminatedSessionFollowUpPrompt(
  handoffPrompt: string | null,
  userPrompt: string
): string {
  const trimmedUser = userPrompt.trim()
  if (!handoffPrompt) {
    return trimmedUser || userPrompt
  }
  if (!trimmedUser) {
    return handoffPrompt
  }
  return [
    handoffPrompt,
    '---',
    'The prior paused task was terminated by the user. Retain the prior session memory above as context, do not resume the old paused task unless requested, and respond to this new user message:',
    trimmedUser
  ].join('\n\n')
}

export function useQuotaReserveTerminatedSendTransport(
  terminated: boolean,
  transport: NativeChatStructuredComposerTransport,
  pane: Pick<NativeChatStructuredViewProps, 'tabId' | 'groupId' | 'sessionId' | 'target' | 'agent'>,
  directory: NativeChatFileLinkContext | null,
  session: { epoch: string | null; messages: readonly NativeChatMessage[] }
): NativeChatStructuredComposerTransport {
  const { epoch, messages } = session
  const launchingRef = useRef(false)
  const latestRef = useRef({ pane, directory, epoch, messages })
  const t = useTranslate()
  useLayoutEffect(() => {
    latestRef.current = { pane, directory, epoch, messages }
  }, [pane, directory, epoch, messages])

  return useMemo((): NativeChatStructuredComposerTransport => {
    if (!terminated || !directory || !isTuiAgent(pane.agent)) {
      return transport
    }
    return {
      ...transport,
      send: (text, _attachments, request) => {
        if (launchingRef.current) {
          return false
        }
        const trimmed = text.trim()
        if (!trimmed) {
          return false
        }
        const snapshot = latestRef.current
        if (!snapshot.directory || !isTuiAgent(snapshot.pane.agent)) {
          return false
        }
        const agent = snapshot.pane.agent
        const worktreeId = snapshot.directory.worktreeId
        const worktreePath = snapshot.directory.worktreePath
        const pathBase = snapshot.directory.pathBase ?? worktreePath
        const groupId = snapshot.pane.groupId
        const chatTab = structuredChatTabById(
          useAppStore.getState().unifiedTabsByWorktree,
          worktreeId,
          snapshot.pane.tabId
        )

        launchingRef.current = true
        void (async () => {
          try {
            const context = snapshot.epoch
              ? await resolveNativeChatSessionContext({
                  target: snapshot.pane.target,
                  sessionId: snapshot.pane.sessionId,
                  worktreeId,
                  epoch: snapshot.epoch,
                  messages: snapshot.messages
                })
              : null
            const capturedText =
              context?.capturedText ?? buildAgentSessionHandoffContext(snapshot.messages)
            const source = {
              sourceKind: 'chat' as const,
              sourceAgent: agent,
              sourceTitle: chatTab?.customLabel?.trim() || chatTab?.label,
              sourceWorkingDirectory: pathBase,
              ...(context?.transcriptPath ? { transcriptPath: context.transcriptPath } : {}),
              capturedText
            }
            const handoffPrompt = buildAgentSessionContinuationPrompt(source, 'focused')
            const prompt = buildTerminatedSessionFollowUpPrompt(handoffPrompt, trimmed)
            const launched = await launchAgentSessionContinuation({
              agent,
              prompt,
              worktreeId,
              groupId,
              initialCwd: worktreePath,
              launchSource: 'native_chat',
              promptDelivery: 'submit-after-ready'
            })
            request?.onSettled?.(launched ? 'recorded' : 'returned')
            if (!launched) {
              toast.error(
                t(
                  'components.native-chat.usageLimitActions.nextSessionLaunchFailed',
                  'Could not start a new session with prior memory. Try again.'
                )
              )
            }
          } catch {
            request?.onSettled?.('returned')
            toast.error(
              t(
                'components.native-chat.usageLimitActions.nextSessionLaunchFailed',
                'Could not start a new session with prior memory. Try again.'
              )
            )
          }
        })().finally(() => {
          launchingRef.current = false
        })
        return true
      }
    }
  }, [terminated, transport, directory, pane.agent, t])
}
