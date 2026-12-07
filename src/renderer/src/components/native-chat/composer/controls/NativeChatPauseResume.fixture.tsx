import { useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { defineFixture } from '../../../../component-fixtures/component-fixture'
import { getDefaultSettings } from '../../../../../../shared/tavro-profiles/constants'
import type {
  AgentJournalRenderItem,
  AgentJournalSubmission
} from '../../../../../../shared/agent-session/journal/agent-session-journal-types'
import {
  agentJournalItemKey,
  agentJournalSubmissionKey
} from '../../../../../../shared/agent-session/journal/agent-session-journal-item-key'
import { structuredAgentSessionStopNoteIdentity } from '../../../../../../shared/agent-session/view/structured-agent-session-stop-note-identity'
import { NATIVE_CHAT_PAUSED_CONTINUE_MESSAGE } from '../../../../../../shared/native-chat/transcript/continuation/native-chat-paused-turn'
import { Button } from '@/components/ui/button'
import { useNativeChatPausedContinuation } from '../submit/use-native-chat-paused-continuation'
import type { StructuredAgentSessionSendRequest } from '../../session/structured/delivery/structured-agent-session-send-slot'
import { NativeChatComposerActions } from './NativeChatComposerActions'

const turnId = 'fixture-paused-turn'
const pausedRows: AgentJournalRenderItem[] = [
  {
    itemId: turnId,
    revision: 1,
    sequence: 1,
    observedAt: 1,
    body: { kind: 'turn', turnId, state: 'completed', outcome: 'cancellation' }
  },
  {
    itemId: agentJournalItemKey(structuredAgentSessionStopNoteIdentity(turnId)),
    revision: 1,
    sequence: 2,
    observedAt: 2,
    turnScope: { kind: 'turn', turnItemId: turnId },
    body: { kind: 'status', text: 'Cancellation requested.' }
  }
]
const draft = '这段草稿先保留，继续刚才没有完成的任务。'
const noop = (): void => {}

function PauseResumeFixture(): React.JSX.Element {
  const [submissions, setSubmissions] = useState<AgentJournalSubmission[]>([])
  const [journalItems, setJournalItems] = useState(pausedRows)
  const [calls, setCalls] = useState(0)
  const [message, setMessage] = useState('已暂停，草稿保留。')
  const [error, setError] = useState<string | null>(null)
  const [isWorking, setWorking] = useState(false)
  const pending = useRef<StructuredAgentSessionSendRequest | undefined>(undefined)
  const [draftText, setDraftText] = useState(draft)
  const resume = useNativeChatPausedContinuation({
    journalItems,
    submissions,
    isWorking,
    transport: {
      sessionId: 'fixture-pause-resume',
      onError: setError,
      send: (text, attachments, request) => {
        if (
          text !== NATIVE_CHAT_PAUSED_CONTINUE_MESSAGE ||
          attachments.length !== 0 ||
          !request?.callerKeepsText
        ) {
          throw new Error('Continue must preserve the draft and use the existing send slot')
        }
        const clientMessageId = `continue-${calls + 1}`
        pending.current = request
        request.onCreated?.(clientMessageId)
        setCalls((value) => value + 1)
        setMessage('等待原会话确认继续。')
        setSubmissions([
          {
            clientMessageId,
            fence: 1,
            payloadFingerprint: 'fixture',
            dispatchState: 'pending',
            providerItemId: null,
            reason: null,
            submittedAt: 3,
            resolvedAt: null
          }
        ])
        setJournalItems([
          ...pausedRows,
          {
            itemId: agentJournalSubmissionKey(clientMessageId),
            revision: 1,
            sequence: 3,
            observedAt: 3,
            body: { kind: 'message', role: 'user', blocks: [{ type: 'text', text }] }
          }
        ])
        return true
      }
    }
  })
  const refuse = (): void => {
    setSubmissions((current) =>
      current.map((send) => ({
        ...send,
        dispatchState: 'rejected',
        rejection: { kind: 'usageReserveReached', neverReachedAgent: true },
        reason: 'Quota reserve reached.',
        resolvedAt: 4
      }))
    )
    pending.current?.onSettled?.('recorded')
    setMessage('额度保护拒绝继续；任务仍暂停，草稿保持。')
  }
  return (
    <div className="space-y-4 bg-background p-6 text-foreground" data-fixture-calls={calls}>
      <div>
        <h2 className="text-base font-medium">继续原任务，保留草稿</h2>
        <p className="mt-1 text-sm text-muted-foreground">{message}</p>
      </div>
      <div className="rounded-xl border border-border bg-card p-3">
        <textarea
          aria-label="未发送草稿"
          className="min-h-20 w-full resize-none bg-transparent text-sm outline-none"
          value={draftText}
          onChange={(event) => setDraftText(event.target.value)}
        />
        <NativeChatComposerActions
          attachDisabled
          dictationDisabled
          sendDisabled={isWorking || resume?.pending === true}
          isWorking={isWorking}
          hasDraft
          isDictating={false}
          isDictationHoldMode={false}
          onAttach={noop}
          onDictationToggle={noop}
          onDictationHoldStart={noop}
          onDictationHoldEnd={noop}
          onSend={() => setDraftText('')}
          onStop={noop}
          resume={resume}
          sessionOptionsSurface={null}
          sessionOptionsSnapshot={[]}
        />
      </div>
      {error && (
        <p role="alert" className="text-sm text-muted-foreground">
          {error}
        </p>
      )}
      <div className="flex gap-2">
        <Button variant="outline" size="sm" data-fixture-refuse onClick={refuse}>
          模拟额度拒绝
        </Button>
        <Button
          variant="outline"
          size="sm"
          data-fixture-record
          onClick={() => pending.current?.onSettled?.('recorded')}
        >
          模拟已记录、等待回合
        </Button>
        <Button
          variant="outline"
          size="sm"
          data-fixture-unconfirmed
          onClick={() => pending.current?.onSettled?.('unconfirmed')}
        >
          模拟未确认
        </Button>
        <Button
          variant="outline"
          size="sm"
          data-fixture-accept
          onClick={() => {
            setSubmissions((current) =>
              current.map((send) => ({
                ...send,
                dispatchState: 'accepted',
                providerItemId: 'echo',
                resolvedAt: 4
              }))
            )
            pending.current?.onSettled?.('recorded')
            setWorking(true)
            setMessage('原会话继续执行，草稿保持。')
          }}
        >
          模拟已接受
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">
        界面交互演示，传输结果由 fixture 驱动；已请求继续 {calls} 次。
      </p>
    </div>
  )
}

function button(frame: HTMLElement, selector: string): HTMLButtonElement {
  const result = frame.querySelector<HTMLButtonElement>(selector)
  if (!result) {
    throw new Error(`Missing fixture control: ${selector}`)
  }
  return result
}

function checkDraft(frame: HTMLElement, calls: number): void {
  if (frame.querySelector<HTMLTextAreaElement>('textarea')?.value !== draft) {
    throw new Error('Continue changed the draft')
  }
  if (
    frame.querySelector('[data-fixture-calls]')?.getAttribute('data-fixture-calls') !==
    String(calls)
  ) {
    throw new Error('Continue was duplicated')
  }
}

function start(frame: HTMLElement): void {
  const resume = button(frame, '[data-composer-action-state="resume"]')
  flushSync(() => {
    resume.click()
    resume.click()
  })
  if (!button(frame, '[data-composer-action-state="resuming"]').disabled) {
    throw new Error('Pending continue must be disabled')
  }
  checkDraft(frame, 1)
}

const base = {
  width: 600,
  store: { settings: { ...getDefaultSettings('/fixture'), uiLanguage: 'zh' as const } },
  render: () => <PauseResumeFixture />
}

export const pausedWithDraft = defineFixture(base)
export const pending = defineFixture({ ...base, interact: start })
export const recordedBeforeTurn = defineFixture({
  ...base,
  interact: (frame) => {
    start(frame)
    flushSync(() => button(frame, '[data-fixture-record]').click())
    if (!button(frame, '[data-composer-action-state="resuming"]').disabled) {
      throw new Error('Recorded continuation must stay pending until the turn starts')
    }
    checkDraft(frame, 1)
  }
})
export const refused = defineFixture({
  ...base,
  interact: (frame) => {
    start(frame)
    flushSync(() => button(frame, '[data-fixture-refuse]').click())
    if (button(frame, '[data-composer-action-state="resume"]').disabled) {
      throw new Error('Proven unwritten refusal must allow retry')
    }
    checkDraft(frame, 1)
  }
})
export const unconfirmedThenRefused = defineFixture({
  ...base,
  interact: (frame) => {
    start(frame)
    flushSync(() => button(frame, '[data-fixture-unconfirmed]').click())
    flushSync(() => button(frame, '[data-fixture-refuse]').click())
    if (button(frame, '[data-composer-action-state="resume"]').disabled) {
      throw new Error('Journal reconciliation must release the unconfirmed attempt')
    }
    checkDraft(frame, 1)
  }
})
export const accepted = defineFixture({
  ...base,
  interact: (frame) => {
    start(frame)
    flushSync(() => button(frame, '[data-fixture-accept]').click())
    if (frame.querySelector('[data-composer-action-state="resume"]')) {
      throw new Error('Working chat must not offer another continue')
    }
    checkDraft(frame, 1)
  }
})
