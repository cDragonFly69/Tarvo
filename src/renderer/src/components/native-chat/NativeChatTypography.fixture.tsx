import { setRendererUiLanguage } from '@/i18n/i18n'
import { defineFixture } from '../../component-fixtures/component-fixture'
import { getDefaultSettings } from '../../../../shared/tavro-profiles/constants'
import type {
  NativeChatBlock,
  NativeChatToolCallBlock
} from '../../../../shared/native-chat/native-chat-types'
import { NativeChatMarkdown } from './markdown/NativeChatMarkdown'
import { NativeChatAgentContext } from './native-chat-agent-context'
import { NativeChatThinkingMotion } from './messages/reasoning/NativeChatThinkingMotion'
import { NativeChatTurnActivityLine } from './messages/reasoning/NativeChatTurnActivityLine'
import { NativeChatReasoningRow } from './messages/reasoning/NativeChatReasoningRow'
import {
  NativeChatDisclosureContext,
  useNativeChatDisclosures
} from './messages/disclosure/native-chat-disclosure-store'
import { NativeChatReasoningBody } from './messages/reasoning/NativeChatReasoningDisclosure'
import type { NativeChatToolRunAsides } from './tools/runs/NativeChatToolRun'
import { NativeChatToolRun } from './tools/runs/NativeChatToolRun'
import { nativeChatAppearanceStyle } from './appearance/native-chat-appearance-style'

const BODY_MARKDOWN = `我先说明一点：下面是根据仓库时间线与回执核对的最近两项工作。

### 最近一项：项目协作派发确认

证据和文档也在：[verification.json](/repo/verification.json) 记录了类型检查通过、渲染层 4 项测试通过等结果；需求和 [DSH-local-first.md](/repo/docs/milestones/DSH-local-first.md) 的完成记录已写入。

但按项目**代码、证据、报告三件齐全**的标准，这一项还缺独立的 \`docs/reports/2026-11-26-*.md\` 报告与签名安装包验收。

### 再上一项：排版与活动流

1. 正文使用 500 Medium 与 \`leading-relaxed\`，标题 600 与加粗 700 层次分明；
2. 合并分支前运行 \`git merge --no-ff\`，并复查 \`pnpm verify\` 的输出；
3. Antigravity 与 Codex、Claude 统一使用 WorkLog 摘要行与三行实时预览。`

const PREVIEW_FILE =
  'src/renderer/src/components/native-chat/tools/runs/NativeChatActivityPreview.tsx'

function bashBlocks(
  id: string,
  command: string,
  running: boolean,
  durationMs = 800
): NativeChatBlock[] {
  return [
    {
      type: 'tool-call',
      callId: id,
      name: 'bash',
      state: running ? 'running' : 'completed',
      input: { command },
      ...(running ? {} : { durationMs })
    },
    ...(running
      ? []
      : [
          {
            type: 'tool-result' as const,
            callId: id,
            output: 'ok'
          }
        ])
  ]
}

function readBlocks(
  id: string,
  path: string,
  running: boolean,
  durationMs = 1200
): NativeChatBlock[] {
  return [
    {
      type: 'tool-call',
      callId: id,
      name: 'Read',
      state: running ? 'running' : 'completed',
      input: { file_path: path },
      ...(running ? {} : { durationMs })
    },
    ...(running
      ? []
      : [
          {
            type: 'tool-result' as const,
            callId: id,
            output: 'ok'
          }
        ])
  ]
}

const liveCommands = Array.from({ length: 109 }, (_, index) =>
  bashBlocks(`live-bash-${index}`, `pnpm test --run ${index}`, false, 600)
).flat()
const liveReads = Array.from({ length: 6 }, (_, index) =>
  readBlocks(`live-read-${index}`, PREVIEW_FILE, false, 400)
).flat()
const liveLastBash: NativeChatToolCallBlock = {
  type: 'tool-call',
  callId: 'live-bash-last',
  name: 'bash',
  state: 'running',
  input: { command: 'export PATH="$HOME/.local/bin:$PATH" && pnpm test' }
}
const liveLastRead = readBlocks('live-read-last', PREVIEW_FILE, true)
const liveBlocks: NativeChatBlock[] = [...liveCommands, ...liveReads, liveLastBash, ...liveLastRead]
const liveAsides: NativeChatToolRunAsides = {
  before: new Map([
    [
      liveLastBash,
      [<NativeChatReasoningBody key="thought" markdown="Now format/lint and tests, smoke." />]
    ]
  ]),
  after: []
}

const expandedBlocks: NativeChatBlock[] = [
  {
    type: 'tool-call',
    callId: 'expanded-list',
    name: 'List',
    state: 'completed',
    input: { path: 'src/renderer' }
  },
  {
    type: 'tool-call',
    callId: 'expanded-grep',
    name: 'Grep',
    state: 'completed',
    input: { pattern: 'NativeChatActivityPreview', path: 'src/renderer' }
  },
  {
    type: 'tool-call',
    callId: 'expanded-search',
    name: 'bash',
    state: 'failed',
    input: { command: 'rg obsolete src' },
    durationMs: 800
  },
  { type: 'tool-result', callId: 'expanded-search', output: 'No matches', isError: true },
  ...bashBlocks('expanded-test', 'pnpm test src/renderer/src/components/native-chat', false, 4200),
  ...readBlocks('expanded-read', PREVIEW_FILE, false, 1200)
]

const LIVE_STARTED_AT = Date.now() - 604_000
const EXPANDED_STARTED_AT = Date.now() - 8_000

function Showcase(): React.JSX.Element {
  const store = useNativeChatDisclosures()
  const theme = document.documentElement.classList.contains('dark') ? 'dark' : 'light'
  return (
    <div
      className="native-chat-appearance grid gap-6 bg-chat-canvas p-6 text-chat-foreground"
      style={nativeChatAppearanceStyle({ theme })}
      data-native-chat-typography-showcase=""
    >
      <NativeChatAgentContext value="codex">
        <NativeChatDisclosureContext.Provider value={store}>
          <section className="grid gap-2" data-showcase-section="prose">
            <div className="text-xs font-medium text-chat-foreground-faint">聊天正文与行内代码</div>
            <div className="max-w-[42rem] select-text text-sm font-medium leading-relaxed text-chat-foreground">
              <NativeChatMarkdown
                variant="document"
                className="text-sm leading-relaxed"
                content={BODY_MARKDOWN}
              />
            </div>
          </section>
          <section className="grid gap-2" data-showcase-section="live">
            <div className="text-xs font-medium text-chat-foreground-faint">
              活动流摘要行与实时预览
            </div>
            <div className="text-sm font-medium leading-relaxed text-chat-foreground">
              我会先核对命令结果，再检查消息发送状态。
            </div>
            <NativeChatToolRun
              blocks={liveBlocks}
              asides={liveAsides}
              expandSignal={false}
              activeTurnIsWorking
              trailing
              followsProse={false}
              disclosureId="typography-live"
              turnStartedAt={LIVE_STARTED_AT}
            />
          </section>
          <section className="grid gap-2" data-showcase-section="expanded">
            <div className="text-xs font-medium text-chat-foreground-faint">展开明细</div>
            <NativeChatToolRun
              blocks={expandedBlocks}
              expandSignal
              activeTurnIsWorking={false}
              trailing={false}
              followsProse={false}
              disclosureId="typography-expanded"
              turnStartedAt={EXPANDED_STARTED_AT}
              turnWorkedSeconds={8}
            />
          </section>
        </NativeChatDisclosureContext.Provider>
      </NativeChatAgentContext>
    </div>
  )
}

const store = {
  settings: { ...getDefaultSettings('/fixture'), uiLanguage: 'zh' as const }
}

export const showcase = defineFixture({
  width: 760,
  store,
  interact: () => setRendererUiLanguage('zh'),
  render: () => <Showcase />
})

const THINKING_PHASES = [
  { phase: 'reasoning', label: '正在思考' },
  { phase: 'searching', label: '搜索网页' },
  { phase: 'working', label: '运行命令' },
  { phase: 'using', label: '操作浏览器' },
  { phase: 'background', label: '协作代理' },
  { phase: 'compacting', label: '压缩对话' },
  { phase: 'waiting', label: '等待中' }
] as const

export const thinking = defineFixture({
  width: 520,
  store,
  render: () => (
    <div className="grid gap-3 bg-background p-6 text-chat-summary text-foreground">
      <div className="grid grid-cols-[72px_1fr_1fr] items-center gap-4 text-xs text-chat-foreground-faint">
        <span>阶段</span>
        <span>Claude</span>
        <span>Codex</span>
      </div>
      {THINKING_PHASES.map(({ phase, label }) => (
        <div
          key={phase}
          className="grid grid-cols-[72px_1fr_1fr] items-center gap-4"
          data-thinking-phase-row={phase}
        >
          <span className="text-xs text-chat-foreground-faint">{phase}</span>
          <NativeChatAgentContext value="claude">
            <NativeChatThinkingMotion label={label} phase={phase} />
          </NativeChatAgentContext>
          <NativeChatAgentContext value="codex">
            <NativeChatThinkingMotion label={label} phase={phase} />
          </NativeChatAgentContext>
        </div>
      ))}
    </div>
  )
})

export const thinkingHistory = defineFixture({
  width: 720,
  store,
  interact: () => setRendererUiLanguage('zh'),
  render: () => (
    <div
      className="native-chat-appearance grid grid-cols-3 gap-4 bg-chat-canvas p-5 text-chat-foreground"
      style={nativeChatAppearanceStyle({
        theme: document.documentElement.classList.contains('dark') ? 'dark' : 'light'
      })}
    >
      {['claude', 'codex', 'dsh'].map((agent, index) => (
        <NativeChatAgentContext value={agent} key={agent}>
          <section data-agent-preview={agent} className="grid content-start gap-4">
            <strong>{['Claude', 'Codex', 'DeepSeek'][index]}</strong>
            <NativeChatTurnActivityLine
              line={{
                thinking: true,
                stopping: false,
                activityText: null,
                reasoning: {
                  message: {
                    id: agent,
                    role: 'reasoning',
                    source: 'transcript',
                    timestamp: 1000,
                    blocks: []
                  },
                  markdown: '核对文件。\n再运行测试。'
                }
              }}
            />
            <NativeChatTurnActivityLine
              line={{ thinking: false, stopping: true, activityText: null, reasoning: null }}
            />
            <NativeChatReasoningRow
              message={{
                id: `${agent}-past`,
                role: 'reasoning',
                timestamp: 1000,
                completedAt: 13000,
                state: 'completed'
              }}
              markdown="已核对工作区。"
            />
          </section>
        </NativeChatAgentContext>
      ))}
    </div>
  )
})

export const deepSeekActivity = defineFixture({
  width: 720,
  store,
  interact: () => setRendererUiLanguage('zh'),
  render: () => (
    <NativeChatAgentContext value="dsh">
      <div
        className="native-chat-appearance grid gap-5 bg-chat-canvas p-6 text-chat-foreground"
        style={nativeChatAppearanceStyle({
          theme: document.documentElement.classList.contains('dark') ? 'dark' : 'light'
        })}
      >
        <NativeChatTurnActivityLine
          startedAt={Date.now() - 2000}
          line={{ thinking: true, stopping: false, activityText: null, reasoning: null }}
        />
        <NativeChatReasoningRow
          message={{
            id: 'dsh-reasoning',
            role: 'reasoning',
            timestamp: 1000,
            completedAt: 6000,
            state: 'completed'
          }}
          markdown="已核对注册流程和测试结果。"
        />
        <NativeChatToolRun
          blocks={expandedBlocks.filter(
            (block) => !('callId' in block && block.callId === 'expanded-search')
          )}
          expandSignal
          activeTurnIsWorking={false}
          trailing={false}
          followsProse={false}
          disclosureId="dsh-tools"
          turnWorkedSeconds={5}
        />
        <NativeChatMarkdown content="部署步骤已整理到说明文档中。" />
      </div>
    </NativeChatAgentContext>
  )
})
