import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { defineFixture } from '../../component-fixtures/component-fixture'
import { getDefaultSettings } from '../../../../shared/tavro-profiles/constants'
import type {
  AgentJournalRenderItem,
  AgentJournalSubmission
} from '../../../../shared/agent-session/journal/agent-session-journal-types'
import { agentJournalSubmissionKey } from '../../../../shared/agent-session/journal/agent-session-journal-item-key'
import { structuredAgentSessionStopNoteIdentity } from '../../../../shared/agent-session/view/structured-agent-session-stop-note-identity'
import { agentJournalItemKey } from '../../../../shared/agent-session/journal/agent-session-journal-item-key'
import { noteStreamedTextRevision } from '../../../../shared/agent-session/view/structured-agent-session-streamed-text-rows'
import { noteRevisedInPlace } from '../../../../shared/agent-session/view/revised-in-place-lists'
import { NativeChatComposer } from './composer/NativeChatComposer'
import { NativeChatMessageList } from './NativeChatMessageList'
import { useNativeChatRevealLatest } from './messages/actions/use-native-chat-reveal-latest'
import { useStructuredAgentSessionMessages } from './conversation/projection/use-structured-agent-session-messages'
import { useNativeChatPausedContinuation } from './composer/submit/use-native-chat-paused-continuation'
import { useStructuredAgentSessionStopPress } from './session/structured/writes/use-structured-agent-session-stop-press'
import type { NativeChatStructuredComposerTransport } from './composer/submit/native-chat-structured-composer-transport'
import { takeStructuredAgentSessionSendSlot } from './session/structured/delivery/structured-agent-session-send-slot'
import {
  getStructuredAgentSessionPendingSends,
  publishStructuredAgentSessionSends,
  subscribeToStructuredAgentSessionPendingSends,
  updateStructuredAgentSessionPendingSend
} from './session/structured/delivery/structured-agent-session-pending-sends'
import { Button } from '../ui/button'

const ROW_COUNT = 8192
const HOST_DELAY_MS = 350
const SESSION = 'conversation-flow-fixture'
const EMPTY: never[] = []
const noOlderHistory = async () => 'exhausted' as const
const optionsSurface = {
  getSnapshot: () => EMPTY,
  setOption: async () => ({ snapshot: EMPTY }),
  invokeAction: async () => ({ snapshot: EMPTY }),
  subscribe: () => () => {}
}
const subscribe = (listener: () => void) =>
  subscribeToStructuredAgentSessionPendingSends(SESSION, listener)
const snapshot = () => getStructuredAgentSessionPendingSends(SESSION)

function history(): AgentJournalRenderItem[] {
  return Array.from({ length: ROW_COUNT }, (_, index) => ({
    itemId: `history-${index}`,
    revision: 1,
    sequence: index + 1,
    observedAt: index + 1,
    body: {
      kind: 'message',
      role: index % 2 ? 'assistant' : 'user',
      blocks: [{ type: 'text', text: `历史消息 ${index + 1}：保持输入和滚动可用。` }]
    }
  }))
}

/** Real composer/transcript/sending presentation; only the isolated host replies are synthetic. */
function ConversationFlow(): React.JSX.Element {
  const [items, setItems] = useState(history)
  const [submissions, setSubmissions] = useState<AgentJournalSubmission[]>([])
  const [working, setWorking] = useState(false)
  const [calls, setCalls] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const currentTurn = useRef<string | null>(null)
  const pending = useSyncExternalStore(subscribe, snapshot)
  const stopPress = useStructuredAgentSessionStopPress(SESSION)
  const reveal = useNativeChatRevealLatest()
  const timers = useRef<Set<ReturnType<typeof setTimeout>>>(new Set())
  const later = useCallback((run: () => void) => {
    const timer = setTimeout(() => {
      timers.current.delete(timer)
      run()
    }, HOST_DELAY_MS)
    timers.current.add(timer)
  }, [])
  useEffect(() => {
    const owned = timers.current
    return () => {
      for (const timer of owned) {
        clearTimeout(timer)
      }
      publishStructuredAgentSessionSends(SESSION, { entries: EMPTY, notice: null })
    }
  }, [])
  const send = useCallback<NativeChatStructuredComposerTransport['send']>(
    (text, attachments, request) => {
      const entry = takeStructuredAgentSessionSendSlot({
        sessionId: SESSION,
        text,
        attachments: attachments.map(({ path }) => ({ path, previewUri: '' })),
        callerKeepsText: request?.callerKeepsText
      })
      if (!entry) {
        return false
      }
      request?.onCreated?.(entry.clientMessageId)
      setCalls((value) => value + 1)
      later(() => {
        updateStructuredAgentSessionPendingSend(SESSION, entry.clientMessageId, {
          phase: 'recorded'
        })
        request?.onSettled?.('recorded')
        later(() => {
          const turnId = `turn-${entry.clientMessageId}`
          currentTurn.current = turnId
          setSubmissions((old) => [
            ...old,
            {
              clientMessageId: entry.clientMessageId,
              fence: 1,
              payloadFingerprint: entry.clientMessageId,
              dispatchState: 'accepted',
              providerItemId: null,
              reason: null,
              submittedAt: entry.queuedAt,
              resolvedAt: Date.now(),
              acceptedSequence: ROW_COUNT + 1
            }
          ])
          setItems((old) => [
            ...old,
            {
              itemId: agentJournalSubmissionKey(entry.clientMessageId),
              revision: 1,
              sequence: old.length + 1,
              observedAt: Date.now(),
              body: entry.body
            },
            {
              itemId: turnId,
              revision: 1,
              sequence: old.length + 2,
              observedAt: Date.now(),
              body: { kind: 'turn', turnId, state: 'running' }
            },
            {
              itemId: `reply-${turnId}`,
              revision: 1,
              sequence: old.length + 3,
              observedAt: Date.now(),
              turnScope: { kind: 'turn', turnItemId: turnId },
              body: {
                kind: 'message',
                role: 'assistant',
                blocks: [{ type: 'text', text: '正在处理。可以继续输入，也可以暂停后继续。' }]
              }
            }
          ])
          publishStructuredAgentSessionSends(SESSION, { entries: EMPTY })
          setWorking(true)
        })
      })
      return true
    },
    [later]
  )
  const transport: NativeChatStructuredComposerTransport = {
    sessionId: SESSION,
    runtime: 'remote',
    runtimeEnvironmentId: null,
    capturePresentation: () => () => true,
    captureAdmittedReveal: reveal.captureRevealLatest,
    onSubmitted: reveal.revealLatest,
    send,
    sendOut: pending.some((entry) => entry.phase === 'sending'),
    dispatchCommand: async () => ({ handled: false, accepted: false, error: null }),
    optionsSurface,
    optionSnapshot: EMPTY,
    onError: setError
  }
  const resume = useNativeChatPausedContinuation({
    journalItems: items,
    submissions,
    isWorking: working || stopPress.pressed,
    transport
  })
  const stop = () => {
    void stopPress.track(
      () =>
        new Promise<void>((resolve) => {
          later(() => {
            const turnId = currentTurn.current
            setWorking(false)
            setItems((old) => [
              ...old.map((item): AgentJournalRenderItem =>
                item.itemId === turnId
                  ? {
                      ...item,
                      revision: item.revision + 1,
                      body: {
                        kind: 'turn',
                        turnId: turnId!,
                        state: 'completed',
                        outcome: 'cancellation'
                      }
                    }
                  : item
              ),
              {
                itemId: agentJournalItemKey(structuredAgentSessionStopNoteIdentity(turnId!)),
                revision: 1,
                sequence: old.length + 1,
                observedAt: Date.now(),
                turnScope: { kind: 'turn', turnItemId: turnId! },
                body: { kind: 'status', text: 'Cancellation requested.' }
              }
            ])
            later(resolve)
          })
        })
    )
  }
  const stream = () => {
    setItems((old) => {
      const at = old.findLastIndex((item) => item.itemId === `reply-${currentTurn.current}`)
      if (at === -1) {
        return old
      }
      const item = old[at]!
      const next = old.slice()
      next[at] = {
        ...item,
        revision: item.revision + 1,
        body: {
          kind: 'message',
          role: 'assistant',
          blocks: [{ type: 'text', text: '流式回复持续更新。'.repeat(item.revision * 12) }]
        }
      }
      noteStreamedTextRevision(next, old)
      noteRevisedInPlace(next, old, [at])
      return next
    })
  }
  const messages = useStructuredAgentSessionMessages(items, pending, submissions)
  return (
    <div
      className="native-chat-appearance flex h-[760px] flex-col bg-chat-pane"
      data-flow-calls={calls}
      data-flow-working={working}
    >
      <div className="flex items-center justify-between border-b border-border p-3 text-xs text-chat-foreground-faint">
        <span>8,192 条合成历史 · 每阶段 350ms 延迟 · 真实聊天组件</span>
        <Button variant="outline" size="sm" onClick={stream} disabled={!working}>
          更新流式回复
        </Button>
      </div>
      <NativeChatMessageList
        ref={reveal.messageListRef}
        session={{
          messages,
          agent: 'codex',
          sessionId: SESSION,
          status: 'ready',
          readPhase: 'ready',
          hasMore: false,
          loadingEarlier: false,
          olderHistoryGeneration: 0,
          loadEarlier: noOlderHistory
        }}
        journalItems={items}
        journalSubmissions={submissions}
        isWorking={working}
        expandSignal={false}
      />
      {error && <p role="alert">{error}</p>}
      <NativeChatComposer
        terminalTabId="conversation-flow-fixture"
        paneKey={SESSION}
        draftScopeKey={`performance-fixture:${SESSION}`}
        targetPtyId={null}
        agent="codex"
        isWorking={working || pending.length > 0 || stopPress.pressed}
        isStopping={stopPress.pressed}
        onStop={stop}
        resume={resume}
        structuredTransport={transport}
      />
    </div>
  )
}

export const delayed = defineFixture({
  width: 960,
  store: {
    workspaceSessionReady: true,
    settings: { ...getDefaultSettings('/fixture'), uiLanguage: 'zh' }
  },
  render: () => <ConversationFlow />
})
