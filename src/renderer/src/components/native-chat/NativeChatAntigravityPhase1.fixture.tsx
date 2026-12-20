import { defineFixture } from '@/component-fixtures/component-fixture'
import { NativeChatAgentContext } from './native-chat-agent-context'
import './antigravity/antigravity-chat-tokens.css'
import { NativeChatUserBubble } from './messages/rows/NativeChatUserBubble'
import { NativeChatReasoningRow } from './messages/reasoning/NativeChatReasoningRow'
import { NativeChatTurnActivityLine } from './messages/reasoning/NativeChatTurnActivityLine'
import { NativeChatTaskList } from './tools/tasks/NativeChatTaskList'
import { NativeChatToolLine } from './tools/lines/NativeChatToolLine'
import { NativeChatDiffCard } from './tools/diffs/NativeChatDiffCard'
import { NativeChatMarkdown } from './markdown/NativeChatMarkdown'
import { NativeChatCodeBlock } from './markdown/code/NativeChatCodeBlock'
import type { NativeChatTaskList as TaskList } from '../../../../shared/native-chat/input/task-lists/native-chat-task-list'
import type { NativeChatEditFile } from '../../../../shared/native-chat/tools/native-chat-edit-model'
import type {
  NativeChatToolCallBlock,
  NativeChatToolResultBlock
} from '../../../../shared/native-chat/native-chat-types'

const taskList: TaskList = {
  tasks: [
    { content: 'Scope Antigravity surface and agent context', status: 'completed' },
    { content: 'Implement Phase 1 Antigravity UI components', status: 'completed' },
    {
      content: 'Verify light and dark visual fixtures',
      activeForm: 'Verifying light and dark visual fixtures',
      status: 'in_progress'
    },
    { content: 'Rebuild, sign, and launch Tavro', status: 'pending' }
  ]
}

const readCall: NativeChatToolCallBlock = {
  type: 'tool-call',
  callId: 'read-1',
  name: 'read_file',
  input: {
    Path: 'src/renderer/src/components/native-chat/NativeChatSurface.tsx',
    StartLine: 1,
    EndLine: 67
  },
  state: 'completed'
}

const searchCall: NativeChatToolCallBlock = {
  type: 'tool-call',
  callId: 'search-1',
  name: 'grep_search',
  input: { query: 'NativeChatSurface', directory: 'src/renderer/src/components/native-chat' },
  state: 'completed'
}

const readDocCall: NativeChatToolCallBlock = {
  type: 'tool-call',
  callId: 'read-2',
  name: 'read_file',
  input: { Path: 'docs/styleguide/native-chat.md', StartLine: 1, EndLine: 30 },
  state: 'completed'
}

const commandCall: NativeChatToolCallBlock = {
  type: 'tool-call',
  callId: 'cmd-1',
  name: 'run_command',
  input: { CommandLine: 'pnpm exec oxlint src/renderer/src/components/native-chat/' },
  state: 'completed',
  exitCode: 0,
  durationMs: 1240
}

const commandResult: NativeChatToolResultBlock = {
  type: 'tool-result',
  callId: 'cmd-1',
  output: 'Found 0 warnings and 0 errors.\nFinished in 1.24s on 8 files.'
}

const diffFile: NativeChatEditFile = {
  path: 'src/renderer/src/components/native-chat/NativeChatSurface.tsx',
  oldPath: null,
  changeKind: 'edited',
  added: 4,
  removed: 1,
  lineNumbersKnown: true,
  truncated: false,
  lines: [
    {
      kind: 'context',
      oldLineNumber: 28,
      newLineNumber: 29,
      text: '      data-native-chat-root="true"'
    },
    {
      kind: 'add',
      oldLineNumber: null,
      newLineNumber: 31,
      text: '      data-native-chat-agent={agent}'
    },
    {
      kind: 'del',
      oldLineNumber: 40,
      newLineNumber: null,
      text: '      <NativeChatLinkClickContext value={surface.onLinkClick}>'
    },
    {
      kind: 'add',
      oldLineNumber: null,
      newLineNumber: 42,
      text: '      <NativeChatAgentContext.Provider value={agent}>'
    }
  ]
}

function AntigravityPhase1Showcase(): React.JSX.Element {
  return (
    <div
      className="native-chat-appearance bg-background p-6 text-chat-foreground"
      data-native-chat-agent="antigravity"
    >
      <NativeChatAgentContext.Provider value="antigravity">
        <div className="mx-auto flex max-w-2xl flex-col gap-3">
          <div className="flex justify-end">
            <NativeChatUserBubble>
              对应的语言里面好像是没有对应的图标，比如这种
            </NativeChatUserBubble>
          </div>

          <NativeChatReasoningRow
            message={{
              id: 'ag-thought-1',
              role: 'assistant',
              state: 'completed',
              timestamp: 1000,
              completedAt: 5000
            }}
            markdown="Checking `NativeChatSurface.tsx` to scope the Antigravity visual tokens cleanly via `NativeChatAgentContext` so Claude and Codex sessions stay untouched."
          />

          <NativeChatTaskList list={taskList} active />

          <div className="space-y-1.5 pl-2.5">
            <NativeChatToolLine block={readCall} />
            <NativeChatToolLine block={readDocCall} />
            <NativeChatToolLine block={searchCall} />
            <NativeChatDiffCard file={diffFile} />
            <NativeChatToolLine block={commandCall} result={commandResult} />
          </div>

          <NativeChatTurnActivityLine
            line={{
              thinking: false,
              stopping: false,
              activityText: 'Reviewing changes',
              reasoning: null
            }}
          />

          <div className="text-chat-foreground-strong">
            <NativeChatMarkdown
              variant="document"
              className="text-sm"
              renderCodeBlock={NativeChatCodeBlock}
              content="已完成 **Antigravity 一阶段 UI 还原**：回合折叠栏 [NativeChatWorkingStatus.tsx](file:///Users/developer/codeproject/Tavro/src/renderer/src/components/native-chat/conversation/turns/NativeChatWorkingStatus.tsx)、样式表 [antigravity-chat-tokens.css](file:///Users/developer/codeproject/Tavro/src/renderer/src/components/native-chat/antigravity/antigravity-chat-tokens.css) 与交付报告 [2026-12-07-antigravity-chat-phase1.md](file:///Users/developer/codeproject/Tavro/docs/reports/2026-12-07-antigravity-chat-phase1.md) 均已接入品牌语言图标；作用域仅限 `agent === 'antigravity'`。"
            />
          </div>
        </div>
      </NativeChatAgentContext.Provider>
    </div>
  )
}

export const phase1 = defineFixture({
  width: 760,
  render: () => <AntigravityPhase1Showcase />
})

const proseWithFilePaths = `I traced it to [\`src/renderer/src/components/native-chat/translation/NativeChatReplyTranslation.tsx\`](file:///repo/src/renderer/src/components/native-chat/translation/NativeChatReplyTranslation.tsx):

- The reply translation starts as soon as the message's controls appear (\`showControls\` in \`NativeChatAssistantMessageRow.tsx:92\`).
- On the main-process side, \`readCompletedTranslationReply\` ([\`src/main/tavro-tools/translation/translation-journal-read.ts\`](file:///repo/src/main/tavro-tools/translation/translation-journal-read.ts)) refuses to translate unless three things are true.`

export const filePathsInProse = defineFixture({
  width: 640,
  render: () => (
    <div
      className="native-chat-appearance bg-background p-6 text-chat-foreground"
      data-native-chat-agent="antigravity"
    >
      <NativeChatAgentContext.Provider value="antigravity">
        <NativeChatMarkdown variant="document" className="text-sm" content={proseWithFilePaths} />
      </NativeChatAgentContext.Provider>
    </div>
  )
})
