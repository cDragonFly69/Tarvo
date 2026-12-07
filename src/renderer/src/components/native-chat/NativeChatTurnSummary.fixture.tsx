import { useState } from 'react'
import { defineFixture } from '@/component-fixtures/component-fixture'
import { setRendererUiLanguage } from '@/i18n/i18n'
import { Button } from '../ui/button'
import { NativeChatMessageList } from './NativeChatMessageList'
import { NativeChatAgentContext } from './native-chat-agent-context'
import './antigravity/antigravity-chat-tokens.css'
import type { NativeChatMessage } from '../../../../shared/native-chat/native-chat-types'

const START = 1796600000000
const tasks = ['检查现有更新流程', '调整下载和自动重启', '收纳步骤与文件变更', '验证界面与状态转换']
function messages(settled: boolean, promptless: boolean): NativeChatMessage[] {
  return [
    promptless
      ? {
          id: 'request',
          role: 'system',
          source: 'transcript',
          timestamp: START,
          blocks: [{ type: 'text', text: '', presentation: 'provider-turn-start' }]
        }
      : {
          id: 'request',
          role: 'user',
          source: 'transcript',
          timestamp: START,
          blocks: [{ type: 'text', text: '调整更新入口，并让聊天过程默认收纳。' }]
        },
    {
      id: 'thought',
      role: 'reasoning',
      source: 'transcript',
      timestamp: START + 1,
      completedAt: START + 5,
      state: 'completed',
      blocks: [{ type: 'text', text: '先复用已有状态，再把过程摘要放在回复前。' }]
    },
    {
      id: 'work',
      role: 'assistant',
      source: 'transcript',
      timestamp: START + 10,
      blocks: [
        {
          type: 'tool-call',
          callId: 'plan',
          name: 'update_plan',
          state: 'completed',
          input: {
            plan: tasks.map((step, index) => ({
              step,
              status: settled || index < 3 ? 'completed' : 'in_progress'
            }))
          }
        },
        { type: 'tool-result', callId: 'plan', output: 'Plan updated' },
        {
          type: 'tool-call',
          callId: 'edit',
          name: 'Edit',
          state: 'completed',
          input: {
            file_path: 'src/update-menu.tsx',
            old_string: 'Version',
            new_string: 'Check for updates'
          }
        },
        { type: 'tool-result', callId: 'edit', output: 'File updated successfully.' }
      ]
    },
    ...(settled
      ? [
          {
            id: 'answer',
            role: 'assistant' as const,
            source: 'transcript' as const,
            timestamp: START + 240000,
            blocks: [
              {
                type: 'text' as const,
                text: '已完成更新入口和聊天展示调整。\n\n菜单只显示“检查更新”，发现新版后可在额度上方下载。步骤和文件变更收在本条回复前，点击摘要即可查看详情。'
              }
            ]
          }
        ]
      : [])
  ]
}
function TurnSummary({
  initiallySettled = false,
  agent = 'antigravity',
  promptless = false
}: {
  initiallySettled?: boolean
  agent?: 'antigravity' | 'claude'
  promptless?: boolean
}): React.JSX.Element {
  const [settled, setSettled] = useState(initiallySettled)
  const [workingStartedAt] = useState(() => Date.now() - 40000)
  return (
    <div
      className="native-chat-appearance flex h-[640px] flex-col bg-background"
      data-native-chat-agent={agent}
    >
      <div className="border-b border-border p-2">
        <Button size="sm" variant="outline" onClick={() => setSettled(!settled)}>
          {settled ? '重新执行' : '完成执行'}
        </Button>
      </div>
      <NativeChatAgentContext.Provider value={agent}>
        <NativeChatMessageList
          session={{
            messages: messages(settled, promptless),
            agent,
            sessionId: 'turn-summary-fixture',
            status: 'ready',
            readPhase: 'ready',
            hasMore: false,
            loadingEarlier: false,
            olderHistoryGeneration: 0,
            loadEarlier: async () => 'exhausted'
          }}
          isWorking={!settled}
          expandSignal={false}
          workingStartedAt={workingStartedAt}
          settledTurns={
            settled ? new Map([['request', { startedAt: START, workedSeconds: 240 }]]) : undefined
          }
        />
      </NativeChatAgentContext.Provider>
    </div>
  )
}
export const running = defineFixture({
  width: 800,
  setup: () => setRendererUiLanguage('zh'),
  render: () => <TurnSummary />
})
export const completed = defineFixture({
  width: 800,
  setup: () => setRendererUiLanguage('zh'),
  render: () => <TurnSummary initiallySettled />
})
export const claudeCompleted = defineFixture({
  width: 560,
  setup: () => setRendererUiLanguage('zh'),
  render: () => <TurnSummary initiallySettled agent="claude" />
})
export const providerOpened = defineFixture({
  width: 800,
  setup: () => setRendererUiLanguage('zh'),
  render: () => <TurnSummary initiallySettled promptless />
})
