import { defineFixture } from '../../../../component-fixtures/component-fixture'
import { NativeChatMessageList } from '../../NativeChatMessageList'
import { useNativeChatAppearanceStyle } from '../../appearance/native-chat-appearance-style'
import { NativeChatVisualOwnerContext } from '../../media/visuals/native-chat-visual-owner'
import { useAppStore } from '@/store'
import type { NativeChatLiveSession } from '../../session/terminal/read/native-chat-live-session-contract'
import type { NativeChatMessage } from '../../../../../../shared/native-chat/native-chat-types'
import { orchestrationMailFixture } from '../../../../../../shared/agent-session/orchestration-mail.test-fixture'

const STARTED_AT = 1_800_000_000_000
let sent = 0
function at(): number {
  sent += 1
  return STARTED_AT + sent * 60_000
}
function text(id: string, role: NativeChatMessage['role'], body: string): NativeChatMessage {
  return { id, role, source: 'transcript', timestamp: at(), blocks: [{ type: 'text', text: body }] }
}

// What follows a response's copy / fork / scroll-up row: a worker's card, the person's own bubble,
// and the turn's changed-files rollup.
const messages: NativeChatMessage[] = [
  text('ask', 'user', 'Have a worker review the parser.'),
  text('dispatched', 'assistant', 'A review worker is on it. I will report when it answers.'),
  {
    ...orchestrationMailFixture({ body: 'The parser review found nothing blocking.' }),
    timestamp: at()
  },
  text('reported', 'assistant', 'The worker found nothing blocking.'),
  text('follow-up', 'user', 'Good. Update the greeting too.'),
  {
    id: 'edit',
    role: 'assistant',
    source: 'transcript',
    timestamp: at(),
    blocks: [
      {
        type: 'tool-call',
        name: 'Edit',
        state: 'completed',
        input: {
          file_path: '/Users/alice/tavro/workspaces/tavro/feature-x/src/components/greeting.ts',
          old_string: 'return "Hello"',
          new_string: 'return `Hello, ${name}`'
        }
      },
      { type: 'tool-result', output: 'The file was updated successfully.' }
    ]
  },
  text('answer', 'assistant', 'The greeting now includes the name.')
]

function sessionOf(rows: NativeChatMessage[]): NativeChatLiveSession {
  return {
    messages: rows,
    agent: 'claude',
    sessionId: 'fixture',
    status: 'ready',
    readPhase: 'ready',
    hasMore: false,
    loadingEarlier: false,
    olderHistoryGeneration: 0,
    loadEarlier: async () => 'applied'
  }
}

export const responseActionsGap = defineFixture({
  width: 560,
  render: () => (
    <div className="flex h-[520px] flex-col">
      <NativeChatMessageList session={sessionOf(messages)} isWorking={false} expandSignal={false} />
    </div>
  )
})

// The latest response keeps its controls shown, so they sit above a worker's card that just arrived.
export const latestResponseActionsAboveUpdate = defineFixture({
  width: 560,
  render: () => (
    <div className="flex h-[280px] flex-col">
      <NativeChatMessageList
        session={sessionOf(messages.slice(0, 3))}
        isWorking={false}
        expandSignal={false}
      />
    </div>
  )
})

const exampleCode = '```ts\nconst visible = entries.filter((entry) => entry.active)\n```'
const exampleReply = [
  '## Filter active entries',
  'Use **filter** to create a new array without changing the original data. It keeps only entries marked as active.',
  exampleCode,
  '- Inactive entries are excluded.\n- The original order is preserved.'
].join('\n\n')

function TranslationExample() {
  const appearance = useNativeChatAppearanceStyle(useAppStore((state) => state.settings))
  return (
    <NativeChatVisualOwnerContext
      value={{ target: { kind: 'local' }, sessionId: 'fixture', worktreeId: 'example' }}
    >
      <div
        className="native-chat-appearance flex h-[420px] flex-col bg-chat-canvas"
        style={appearance}
      >
        <NativeChatMessageList
          session={sessionOf([
            {
              ...text('question', 'user', '怎样筛选出所有活跃条目？'),
              timestamp: Date.UTC(2026, 11, 15, 2, 15)
            },
            {
              ...text('answer', 'assistant', exampleReply),
              journalRevision: 1,
              timestamp: Date.UTC(2026, 11, 15, 2, 16)
            }
          ])}
          isWorking={false}
          expandSignal={false}
        />
      </div>
    </NativeChatVisualOwnerContext>
  )
}

export const replyTranslation = defineFixture({
  width: 680,
  setup() {
    Reflect.set(window.api, 'nativeChatTranslation', {
      state: async () => ({
        incoming: false,
        outgoing: false,
        profiles: [],
        source: null,
        revision: 1
      }),
      onChanged: () => () => {},
      incoming: async () => ({
        state: 'translated',
        text: [
          '## 筛选活跃条目',
          '用 **filter** 创建新数组，只保留活跃条目，原始数据保持不变。',
          exampleCode,
          '- 排除非活跃条目。\n- 保留原有顺序。'
        ].join('\n\n')
      })
    })
  },
  render: () => <TranslationExample />
})
