import { defineFixture } from '../../../../component-fixtures/component-fixture'
import { setRendererUiLanguage } from '@/i18n/i18n'
import { getDefaultSettings } from '../../../../../../shared/tavro-profiles/constants'
import type { NativeChatMessage } from '../../../../../../shared/native-chat/native-chat-types'
import { buildNativeChatTranscriptSlots } from '../../conversation/slots/native-chat-transcript-slots'
import { nativeChatSlotKey } from '../../conversation/slots/native-chat-transcript-slot-selection'
import { NativeChatTranscriptColumn } from '../../NativeChatTranscriptColumn'
import { NativeChatTurnActivityLine } from '../reasoning/NativeChatTurnActivityLine'
import { NativeChatAgentContext } from '../../native-chat-agent-context'
import { NativeChatToolRun } from '../../tools/runs/NativeChatToolRun'
import {
  NativeChatThinkingStyleContext,
  resolveNativeChatThinkingStyle
} from '../reasoning/native-chat-thinking-style'
import {
  NativeChatTranscriptRow,
  type NativeChatTranscriptRowContext
} from './NativeChatTranscriptRow'

const STARTED_AT = Date.parse('2026-12-02T11:25:00Z')

const providers = [
  { name: 'Claude', agent: 'claude', model: 'claude-sonnet' },
  { name: 'GPT / Codex', agent: 'codex', model: 'gpt-5' },
  { name: 'DeepSeek', agent: 'claude', model: 'deepseek-flash' },
  { name: 'Gemini / Antigravity', agent: 'antigravity', model: 'gemini-pro' },
  { name: 'Other', agent: 'custom', model: 'custom' }
]

export const providerTimelines = defineFixture({
  width: 760,
  render: () => (
    <div className="native-chat-appearance grid grid-cols-2 gap-x-6 gap-y-4 bg-chat-canvas p-6">
      {providers.map(({ name, agent, model }) => (
        <NativeChatAgentContext key={agent + model} value={agent}>
          <NativeChatThinkingStyleContext value={resolveNativeChatThinkingStyle({ agent, model })}>
            {[true, false].map((live) => (
              <div key={String(live)} className="min-w-0">
                <div className="mb-1 text-xs font-medium text-chat-foreground">{name}</div>
                <NativeChatToolRun
                  blocks={[
                    {
                      type: 'tool-call',
                      name: 'Read',
                      state: 'completed',
                      input: { file_path: 'src/index.ts' },
                      durationMs: 15
                    },
                    { type: 'tool-result', output: 'ok' },
                    {
                      type: 'tool-call',
                      name: 'bash',
                      state: live ? 'running' : 'completed',
                      input: { command: 'pnpm test' },
                      durationMs: 1200
                    }
                  ]}
                  followsProse={false}
                  activeTurnIsWorking={live}
                  trailing={live}
                  expandSignal={false}
                  disclosureId={model + String(live)}
                />
              </div>
            ))}
          </NativeChatThinkingStyleContext>
        </NativeChatAgentContext>
      ))}
    </div>
  )
})

const workingMessages: NativeChatMessage[] = [
  {
    id: 'u1',
    role: 'user',
    source: 'transcript',
    timestamp: STARTED_AT,
    blocks: [{ type: 'text', text: '你好' }]
  },
  {
    id: 'a1',
    role: 'assistant',
    source: 'transcript',
    timestamp: STARTED_AT + 26_000,
    blocks: [{ type: 'text', text: '你好！我在。' }]
  },
  {
    id: 'u2',
    role: 'user',
    source: 'transcript',
    timestamp: STARTED_AT + 40_000,
    blocks: [
      {
        type: 'text',
        text: 'codex://threads/01a235c3-6147-78e2-9b52-f2e5c5ee5e39 继续完成这个任务'
      }
    ]
  },
  {
    id: 'a2-step-1',
    role: 'assistant',
    source: 'transcript',
    timestamp: STARTED_AT + 55_000,
    blocks: [
      {
        type: 'text',
        text: '我先按 using-superpowers 的流程找到你链接的会话，核对原任务、已完成的步骤和当前工作区，再接着处理剩余部分。'
      },
      {
        type: 'tool-call',
        name: 'Read',
        state: 'completed',
        input: { file_path: '/Users/dragonfly/codeproject/Kernex/README.md' }
      },
      { type: 'tool-result', output: 'ok' },
      {
        type: 'tool-call',
        name: 'bash',
        state: 'completed',
        input: { command: 'git status --short' }
      },
      { type: 'tool-result', output: 'M src/pages/Suppliers.tsx' },
      {
        type: 'tool-call',
        name: 'bash',
        state: 'completed',
        input: { command: 'rg -n "website" src/' }
      },
      { type: 'tool-result', output: 'matched 4 lines' },
      {
        type: 'tool-call',
        name: 'bash',
        state: 'completed',
        input: { command: 'ls src/components/suppliers' }
      },
      { type: 'tool-result', output: 'SupplierCard.tsx SupplierTable.tsx' },
      {
        type: 'tool-call',
        name: 'List',
        state: 'completed',
        input: { path: '/Users/dragonfly/codeproject/Kernex/src' }
      },
      { type: 'tool-result', output: 'pages components i18n' }
    ]
  },
  {
    id: 'a2-step-2',
    role: 'assistant',
    source: 'transcript',
    timestamp: STARTED_AT + 95_000,
    blocks: [
      {
        type: 'text',
        text: '原会话最后在做供应商的「主站地址」链接，已加到卡片、表格和编辑页，停在浏览器验证。我会按项目的 shadcn-ui、React 和 i18n 约定核对实现，再用 Playwright 和 web-access 验证点击后打开的页面。'
      },
      {
        type: 'tool-call',
        name: 'bash',
        state: 'completed',
        input: { command: 'pnpm typecheck' }
      },
      { type: 'tool-result', output: 'ok' },
      {
        type: 'tool-call',
        name: 'Read',
        state: 'running',
        input: {
          file_path:
            '/Users/dragonfly/codeproject/Kernex/.agents/skills/vercel-react-best-practices/SKILL.md'
        }
      }
    ]
  }
]

const settledMessages: NativeChatMessage[] = [
  ...workingMessages.slice(0, 4),
  {
    ...workingMessages[4]!,
    blocks: workingMessages[4]!.blocks.map((block) =>
      block.type === 'tool-call' ? { ...block, state: 'completed' as const } : block
    )
  },
  {
    id: 'a2-final',
    role: 'assistant',
    source: 'transcript',
    timestamp: STARTED_AT + 142_000,
    blocks: [
      {
        type: 'text',
        text: '已完成供应商「主站地址」链接的核对与浏览器验证：\n\n- 卡片、表格和编辑页均复用统一外链组件，缺省协议会自动补全 `https://`。\n- 使用 Playwright 验证点击后能在新标签页正常打开目标站点，且 `rel="noopener noreferrer"` 生效。'
      }
    ]
  }
]

const baseContext: NativeChatTranscriptRowContext = {
  expandSignal: false,
  revealedDiff: null,
  taskListPredecessors: new Map(),
  expandedTurnIds: new Set(['u2']),
  onToggleExpandedTurn: () => {},
  onScrollMessageToTop: () => {},
  readerAtEnd: () => true,
  onRevealDiff: () => {}
}

export const workingTurnZh = defineFixture({
  width: 960,
  store: {
    settings: { ...getDefaultSettings('/fixture'), uiLanguage: 'zh' }
  },
  interact: () => setRendererUiLanguage('zh'),
  render: () => {
    const slots = buildNativeChatTranscriptSlots({
      messages: workingMessages,
      turnKeys: ['u1', 'u1', 'u2', 'u2', 'u2'],
      liveTurnKey: 'u2',
      receipts: new Map(),
      turnStatuses: {
        active: { startedAt: Date.now() - 83_000, thinking: true, workedSeconds: null },
        completedByTurn: { u1: { startedAt: STARTED_AT, thinking: false, workedSeconds: 26 } }
      },
      turnDiffs: new Map(),
      expandedTurnKeys: new Set(),
      isWorking: true,
      lifecycleWorking: true
    })
    const marker = {
      key: 'a2-step-2',
      place: 'above-row' as const,
      arriving: false,
      onArrived: () => {},
      onDismiss: () => {}
    }
    return (
      <div className="native-chat-appearance bg-chat-canvas p-6">
        <NativeChatTranscriptColumn>
          {slots.map((slot, index) => {
            const key = nativeChatSlotKey(slot)
            const nextKey = slots[index + 1] ? nativeChatSlotKey(slots[index + 1]!) : undefined
            return (
              <NativeChatTranscriptRow
                key={key}
                slot={slot}
                context={baseContext}
                newRowsMarker={key === marker.key ? marker : undefined}
                newRowsMarkerBelow={nextKey === marker.key}
              />
            )
          })}
          <NativeChatTurnActivityLine
            line={{
              thinking: true,
              stopping: false,
              activityText: 'Thinking through the request',
              reasoning: null
            }}
          />
        </NativeChatTranscriptColumn>
      </div>
    )
  }
})

export const settledExpandedTurnZh = defineFixture({
  width: 960,
  store: {
    settings: { ...getDefaultSettings('/fixture'), uiLanguage: 'zh' }
  },
  interact: () => setRendererUiLanguage('zh'),
  render: () => {
    const slots = buildNativeChatTranscriptSlots({
      messages: settledMessages,
      turnKeys: ['u1', 'u1', 'u2', 'u2', 'u2', 'u2'],
      liveTurnKey: undefined,
      receipts: new Map(),
      turnStatuses: {
        active: null,
        completedByTurn: {
          u1: { startedAt: STARTED_AT, thinking: false, workedSeconds: 26 },
          u2: { startedAt: STARTED_AT + 40_000, thinking: false, workedSeconds: 102 }
        }
      },
      turnDiffs: new Map(),
      expandedTurnKeys: new Set(['u2']),
      isWorking: false,
      lifecycleWorking: false
    })
    return (
      <div className="native-chat-appearance bg-chat-canvas p-6">
        <NativeChatTranscriptColumn>
          {slots.map((slot) => (
            <NativeChatTranscriptRow
              key={nativeChatSlotKey(slot)}
              slot={slot}
              context={baseContext}
            />
          ))}
        </NativeChatTranscriptColumn>
      </div>
    )
  }
})
