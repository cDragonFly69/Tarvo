import { useState } from 'react'
import { setRendererUiLanguage } from '@/i18n/i18n'
import { defineFixture } from '../../../../component-fixtures/component-fixture'
import type {
  NativeChatBlock,
  NativeChatMessage
} from '../../../../../../shared/native-chat/native-chat-types'
import type { NativeChatTurnStatus } from '../../../../../../shared/native-chat/transcript/turns/native-chat-turn-status'
import { getDefaultSettings } from '../../../../../../shared/tavro-profiles/constants'
import { NativeChatAgentContext } from '../../native-chat-agent-context'
import { buildNativeChatTranscriptSlots } from '../../conversation/slots/native-chat-transcript-slots'
import { nativeChatSlotKey } from '../../conversation/slots/native-chat-transcript-slot-selection'
import { NativeChatTranscriptColumn } from '../../NativeChatTranscriptColumn'
import {
  NativeChatTranscriptRow,
  type NativeChatTranscriptRowContext
} from '../../messages/rows/NativeChatTranscriptRow'
import {
  NativeChatDisclosureContext,
  useNativeChatDisclosures
} from '../../messages/disclosure/native-chat-disclosure-store'

const STARTED_AT = Date.now() - 12_000
const TURN_KEY = 'request'

function workBlocks(live: boolean): NativeChatBlock[] {
  return [
    {
      type: 'tool-call',
      callId: 'status',
      name: 'bash',
      state: 'completed',
      input: { command: 'git status --short' },
      durationMs: 800
    },
    { type: 'tool-result', callId: 'status', output: 'M src/timeline/activity-summary.tsx' },
    {
      type: 'tool-call',
      callId: 'test',
      name: 'bash',
      state: 'completed',
      input: { command: 'pnpm test src/timeline' },
      durationMs: 4200
    },
    { type: 'tool-result', callId: 'test', output: 'PASS src/timeline' },
    {
      type: 'tool-call',
      callId: 'read',
      name: 'Read',
      state: live ? 'running' : 'completed',
      input: { file_path: 'src/timeline/activity-preview.tsx' },
      ...(live ? {} : { durationMs: 1200 })
    },
    ...(live
      ? []
      : [{ type: 'tool-result' as const, callId: 'read', output: 'export const preview = true' }])
  ]
}

function messages(live: boolean): NativeChatMessage[] {
  const base: NativeChatMessage[] = [
    {
      id: TURN_KEY,
      role: 'user',
      source: 'transcript',
      timestamp: STARTED_AT,
      blocks: [{ type: 'text', text: '检查活动流，并整理成单行摘要。' }]
    },
    {
      id: 'work',
      role: 'assistant',
      source: 'transcript',
      timestamp: STARTED_AT + 1000,
      blocks: workBlocks(live)
    }
  ]
  if (live) {
    return base
  }
  return [
    ...base,
    {
      id: 'answer',
      role: 'assistant',
      source: 'transcript',
      timestamp: STARTED_AT + 12_000,
      blocks: [
        {
          type: 'text',
          text: '已完成活动流摘要头合并：进行中只保留一行实时摘要和最新 2–3 行预览，完成后预览在 340ms 内丝滑收起，点击摘要行即可回看完整的限高滚动明细。'
        }
      ]
    }
  ]
}

function Rows({
  agent,
  live,
  expanded
}: {
  agent: 'codex' | 'antigravity'
  live: boolean
  expanded?: boolean
}): React.JSX.Element {
  const store = useNativeChatDisclosures()
  const show = live ? messages(true) : messages(false)
  const [activeStartedAt] = useState(() => Date.now() - 12_000)
  const active: NativeChatTurnStatus | null = live
    ? { startedAt: activeStartedAt, thinking: false, workedSeconds: null }
    : null
  const completed: Readonly<Record<string, NativeChatTurnStatus>> = live
    ? {}
    : {
        [TURN_KEY]: { startedAt: activeStartedAt, thinking: false, workedSeconds: 12 }
      }
  const slots = buildNativeChatTranscriptSlots({
    messages: show,
    turnKeys: show.map(() => TURN_KEY),
    liveTurnKey: live ? TURN_KEY : undefined,
    receipts: new Map(),
    turnStatuses: { active, completedByTurn: completed },
    turnDiffs: new Map(),
    expandedTurnKeys: new Set(),
    isWorking: live,
    lifecycleWorking: live,
    foldSettledTurns: agent === 'antigravity'
  })
  const context: NativeChatTranscriptRowContext = {
    expandSignal: expanded === true,
    revealedDiff: null,
    taskListPredecessors: new Map(),
    expandedTurnIds: new Set(),
    turnStatuses: { active, completedByTurn: completed },
    onToggleExpandedTurn: () => {},
    onScrollMessageToTop: () => {},
    readerAtEnd: () => true,
    onRevealDiff: () => {}
  }
  return (
    <div className="native-chat-appearance bg-chat-canvas p-6" data-native-chat-agent={agent}>
      <NativeChatAgentContext value={agent}>
        <NativeChatDisclosureContext.Provider value={store}>
          <NativeChatTranscriptColumn>
            {slots.map((slot) => (
              <NativeChatTranscriptRow
                key={nativeChatSlotKey(slot)}
                slot={slot}
                context={context}
              />
            ))}
          </NativeChatTranscriptColumn>
        </NativeChatDisclosureContext.Provider>
      </NativeChatAgentContext>
    </div>
  )
}

const store = {
  settings: { ...getDefaultSettings('/fixture'), uiLanguage: 'zh' as const }
}

export const livePreview = defineFixture({
  width: 760,
  store,
  interact: () => setRendererUiLanguage('zh'),
  render: () => <Rows agent="codex" live />
})

export const completedCollapsed = defineFixture({
  width: 760,
  store,
  interact: () => setRendererUiLanguage('zh'),
  render: () => <Rows agent="codex" live={false} />
})

export const expandedDetails = defineFixture({
  width: 760,
  store,
  interact: async (frame) => {
    await setRendererUiLanguage('zh')
    await new Promise((resolve) => requestAnimationFrame(resolve))
    frame.querySelector<HTMLButtonElement>('[data-native-chat-tool-run-header]')?.click()
  },
  render: () => <Rows agent="codex" live={false} />
})

export const antigravityClassic = defineFixture({
  width: 760,
  store,
  interact: () => setRendererUiLanguage('zh'),
  render: () => <Rows agent="antigravity" live />
})
