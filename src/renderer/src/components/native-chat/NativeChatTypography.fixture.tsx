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
import {
  NativeChatDisclosureContext,
  useNativeChatDisclosures
} from './messages/disclosure/native-chat-disclosure-store'
import { NativeChatReasoningBody } from './messages/reasoning/NativeChatReasoningDisclosure'
import type { NativeChatToolRunAsides } from './tools/runs/NativeChatToolRun'
import { NativeChatToolRun } from './tools/runs/NativeChatToolRun'
import { nativeChatAppearanceStyle } from './appearance/native-chat-appearance-style'

const BODY_MARKDOWN = `**排版核对完成。** 正文、行内代码与活动流现在采用 T3 Code / Orca 的三级层次：

1. 正文使用 \`text-sm\` 与 \`leading-relaxed\`，中英文混排保持锐利清晰；
2. 合并分支前运行 \`git merge --no-ff\`，并复查 \`pnpm verify\` 的输出；
3. 摘要行、实时预览与 \`NativeChatActivityPreview\` 逐级收敛，避免与正文争抢注意力。`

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
            <div className="max-w-[42rem] select-text text-sm font-medium leading-relaxed text-chat-foreground-strong">
              <NativeChatMarkdown variant="document" className="text-sm" content={BODY_MARKDOWN} />
            </div>
          </section>
          <section className="grid gap-2" data-showcase-section="live">
            <div className="text-xs font-medium text-chat-foreground-faint">
              活动流摘要行与实时预览
            </div>
            <div className="native-chat-progress-prose text-sm leading-relaxed text-chat-foreground-faint">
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
