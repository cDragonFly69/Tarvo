import { defineFixture } from '../../../../component-fixtures/component-fixture'
import { i18n } from '../../../../i18n/i18n'
import { agentSessionFailureFact } from '../../../../../../shared/agent-session/failures/agent-session-failure'
import { agentSessionFailureWords } from '../../../../../../shared/agent-session/failures/agent-session-failure-words'
import type { NativeChatTextBlock } from '../../../../../../shared/native-chat/native-chat-types'
import { NativeChatNoticeRow } from './NativeChatNoticeRow'
import {
  AGENT_SESSION_MODEL_SELECTION_PRESENTATION,
  agentSessionModelSelectionText,
  type AgentSessionModelSelection
} from '../../../../../../shared/agent-session/options/agent-session-model-selection'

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
