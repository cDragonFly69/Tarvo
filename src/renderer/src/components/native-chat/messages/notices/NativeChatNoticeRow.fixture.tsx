import { defineFixture } from '../../../../component-fixtures/component-fixture'
import { i18n } from '../../../../i18n/i18n'
import { agentSessionFailureFact } from '../../../../../../shared/agent-session/failures/agent-session-failure'
import { agentSessionFailureWords } from '../../../../../../shared/agent-session/failures/agent-session-failure-words'
import type {
  NativeChatMessage,
  NativeChatTextBlock
} from '../../../../../../shared/native-chat/native-chat-types'
import { nativeChatEventPlan } from '../../../../../../shared/native-chat/transcript/events/native-chat-event-plan'
import { NativeChatNoticeRow } from './NativeChatNoticeRow'
import { UsageLimitActionsContext } from '../../usage/NativeChatUsageLimitActions'
import {
  AGENT_SESSION_MODEL_SELECTION_PRESENTATION,
  agentSessionModelSelectionText,
  type AgentSessionModelSelection
} from '../../../../../../shared/agent-session/options/agent-session-model-selection'

const restrictionActions = {
  account: null,
  disabled: false,
  preparing: false,
  chooseProvider: () => {}
}
export const codexClientRestriction = defineFixture({
  width: 440,
  interact: async () => {
    await i18n.changeLanguage('zh')
  },
  render: () => (
    <UsageLimitActionsContext.Provider value={restrictionActions}>
      <NativeChatNoticeRow
        agentName="Codex"
        block={{
          type: 'text',
          tone: 'failure',
          ...agentSessionFailureWords(
            agentSessionFailureFact('providerResponseFailed', {
              detail: {
                audience: 'person',
                text: 'unexpected status 403 Forbidden: This account only allows Codex official clients, url: http://127.0.0.1/bridge/fixture'
              }
            }),
            { agentName: 'Codex', surface: 'row' }
          ),
          providerFrame: {
            provider: 'codex',
            kind: 'notification:error',
            payload: { head: '{}', byteLength: 2, digest: 'fixture', truncated: false }
          }
        }}
      />
    </UsageLimitActionsContext.Provider>
  )
})

export const codexFailures = defineFixture({
  width: 440,
  interact: async () => {
    await i18n.changeLanguage('fr')
  },
  render: () => (
    <div className="space-y-3 p-4">
      {(
        [
          'providerUnavailable',
          'providerSafetyStopped',
          'providerResponseFailed',
          'modelUnavailable'
        ] as const
      ).map((kind) => (
        <NativeChatNoticeRow
          key={kind}
          agentName="Codex"
          block={{
            type: 'text',
            tone: 'failure',
            ...agentSessionFailureWords(agentSessionFailureFact(kind), {
              agentName: 'Codex',
              surface: 'row'
            }),
            providerFrame: {
              provider: 'codex',
              kind: 'notification:error',
              payload: {
                head: '{"message":"Provider diagnostic"}',
                byteLength: 33,
                digest: 'fixture',
                truncated: false
              }
            }
          }}
        />
      ))}
    </div>
  )
})

function guardianReview(text: string): NativeChatTextBlock {
  const head = JSON.stringify({ message: text })
  return {
    type: 'text',
    text,
    tone: 'warning',
    providerFrame: {
      provider: 'codex',
      kind: 'notification:guardianWarning',
      payload: { head, byteLength: head.length, digest: 'synthetic', truncated: false }
    }
  }
}

const reviews = [
  guardianReview(
    'Automatic approval review approved (risk: medium, authorization: high): Read-only status query.'
  ),
  guardianReview(
    'Automatic approval review denied (risk: high, authorization: low): Writes outside the workspace.'
  )
]

function GuardianReviewNotices() {
  return (
    <div className="native-chat-appearance space-y-2 p-4">
      {reviews.map((block) => (
        <NativeChatNoticeRow key={block.text} block={block} />
      ))}
    </div>
  )
}

export const guardianReviewsCollapsed = defineFixture({
  width: 720,
  render: () => <GuardianReviewNotices />
})

export const guardianReviewsExpanded = defineFixture({
  width: 720,
  render: () => <GuardianReviewNotices />,
  interact: (frame) => {
    frame.querySelectorAll('summary').forEach((summary) => summary.click())
  }
})

function ContextNotes(): React.JSX.Element {
  const at = Date.parse('2026-11-14T17:55:00Z')
  const notes: NativeChatTextBlock[] = [
    { type: 'text', text: '', botContext: { botId: 'b1', changed: ['memory'] } },
    { type: 'text', text: '', botContext: { botId: 'b1', changed: ['soul'] } },
    { type: 'text', text: '', botContext: { botId: 'b1', changed: ['soul', 'memory'] } }
  ]
  return (
    <div className="flex flex-col gap-1 bg-chat-pane p-4">
      {notes.map((block, index) => (
        <NativeChatNoticeRow
          key={block.botContext?.changed.join()}
          block={block}
          timestamp={at + index * 60_000}
        />
      ))}
    </div>
  )
}

export const contextNotes = defineFixture({ width: 600, render: () => <ContextNotes /> })

export const contextNotesNarrow = defineFixture({ width: 340, render: () => <ContextNotes /> })

function ModelSelections(): React.JSX.Element {
  const selections: AgentSessionModelSelection[] = [
    { model: 'DeepSeek-V4', source: 'api', sourceName: 'DeepSeek 官方 API' },
    { model: 'gpt-6.2-astra', source: 'subscription', sourceName: 'OpenAI 团队订阅' },
    { model: null, source: 'client' }
  ]
  return (
    <div className="native-chat-appearance space-y-3 bg-chat-pane p-4">
      <p className="text-sm text-chat-foreground">请继续检查构建结果。</p>
      {selections.map((modelSelection) => (
        <NativeChatNoticeRow
          key={modelSelection.source}
          block={{
            type: 'text',
            presentation: AGENT_SESSION_MODEL_SELECTION_PRESENTATION,
            modelSelection,
            text: agentSessionModelSelectionText(modelSelection)
          }}
        />
      ))}
      <p className="text-sm text-chat-foreground">继续检查剩余的类型错误。</p>
    </div>
  )
}

export const modelSelections = defineFixture({
  width: 720,
  interact: () => i18n.changeLanguage('zh').then(() => {}),
  render: () => <ModelSelections />
})
export const modelSelectionsNarrow = defineFixture({
  width: 340,
  interact: () => i18n.changeLanguage('zh').then(() => {}),
  render: () => <ModelSelections />
})

function DeferredModelSelectionDemo(): React.JSX.Element {
  const medium: AgentSessionModelSelection = {
    model: 'gemini-4-carbon',
    effort: 'medium',
    source: 'client'
  }
  const high: AgentSessionModelSelection = {
    model: 'gemini-4-carbon',
    effort: 'high',
    source: 'client'
  }
  const makeNotice = (id: string, selection: AgentSessionModelSelection): NativeChatMessage => ({
    id,
    role: 'system',
    source: 'transcript',
    timestamp: 1000,
    blocks: [
      {
        type: 'text',
        presentation: AGENT_SESSION_MODEL_SELECTION_PRESENTATION,
        modelSelection: selection,
        text: agentSessionModelSelectionText(selection)
      }
    ]
  })
  const baseRows: NativeChatMessage[] = [
    {
      id: 'u1',
      role: 'user',
      source: 'transcript',
      timestamp: 1000,
      blocks: [{ type: 'text', text: '先检查当前会话的状态。' }]
    },
    {
      id: 'a1',
      role: 'assistant',
      source: 'transcript',
      timestamp: 1001,
      blocks: [{ type: 'text', text: '状态正常，可以继续下一步操作。' }]
    },
    makeNotice('m-med', medium),
    makeNotice('m-high', high)
  ]
  const unsentPlan = nativeChatEventPlan(baseRows, {
    turnKeys: ['u1', 'u1', undefined, undefined],
    workers: []
  }).filter((row) => row.mergedInto === undefined)

  const sentPlan = nativeChatEventPlan(
    [
      ...baseRows,
      {
        id: 'u2',
        role: 'user',
        source: 'transcript',
        timestamp: 1002,
        blocks: [{ type: 'text', text: '现在按高思考等级执行重构方案。' }]
      }
    ],
    {
      turnKeys: ['u1', 'u1', undefined, undefined, 'u2'],
      workers: []
    }
  ).filter((row) => row.mergedInto === undefined)

  const renderRows = (rows: readonly NativeChatMessage[]) =>
    rows.map((row) => {
      const block = row.blocks[0]
      if (!block || block.type !== 'text') {
        return null
      }
      if (row.role === 'system') {
        return <NativeChatNoticeRow key={row.id} block={block} />
      }
      return (
        <div
          key={row.id}
          className={
            row.role === 'user'
              ? 'ml-auto max-w-[82%] rounded-2xl bg-secondary px-3.5 py-2 text-sm text-foreground'
              : 'text-sm text-chat-foreground'
          }
        >
          {block.text}
        </div>
      )
    })

  return (
    <div className="native-chat-appearance grid gap-4 bg-chat-pane p-4">
      <div className="space-y-2.5 rounded-xl border border-border/70 bg-background/60 p-3.5">
        <div className="text-xs font-medium text-muted-foreground">
          仅切换模型与等级、尚未发送消息（时间线不出现模型提示条）
        </div>
        {renderRows(unsentPlan)}
      </div>
      <div className="space-y-2.5 rounded-xl border border-border/70 bg-background/60 p-3.5">
        <div className="text-xs font-medium text-muted-foreground">
          连续切换 Medium → High 后实际发出消息（仅显示最终生效的一条）
        </div>
        {renderRows(sentPlan)}
      </div>
    </div>
  )
}

export const deferredModelSelectionTranscript = defineFixture({
  width: 680,
  interact: () => i18n.changeLanguage('zh').then(() => {}),
  render: () => <DeferredModelSelectionDemo />
})
