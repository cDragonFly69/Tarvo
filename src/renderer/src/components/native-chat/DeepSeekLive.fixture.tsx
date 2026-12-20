import { setRendererUiLanguage } from '@/i18n/i18n'
import { defineFixture } from '../../component-fixtures/component-fixture'
import { getDefaultSettings } from '../../../../shared/tavro-profiles/constants'
import type { NativeChatBlock } from '../../../../shared/native-chat/native-chat-types'
import { NativeChatAgentContext } from './native-chat-agent-context'
import { NativeChatTurnActivityLine } from './messages/reasoning/NativeChatTurnActivityLine'
import {
  NativeChatDisclosureContext,
  useNativeChatDisclosures
} from './messages/disclosure/native-chat-disclosure-store'
import { NativeChatReasoningBody } from './messages/reasoning/NativeChatReasoningDisclosure'
import type { NativeChatToolRunAsides } from './tools/runs/NativeChatToolRun'
import { NativeChatToolRun } from './tools/runs/NativeChatToolRun'
import { nativeChatAppearanceStyle } from './appearance/native-chat-appearance-style'

const PREVIEW_FILE =
  'src/renderer/src/components/native-chat/tools/runs/NativeChatActivityPreview.tsx'

const BLOCKS: NativeChatBlock[] = [
  {
    type: 'tool-call',
    callId: 'dsh-live-bash',
    name: 'bash',
    state: 'running',
    input: { command: 'pnpm test --run' }
  },
  {
    type: 'tool-call',
    callId: 'dsh-live-read',
    name: 'Read',
    state: 'running',
    input: { file_path: PREVIEW_FILE }
  }
]
const ASIDES: NativeChatToolRunAsides = {
  before: new Map([
    [
      BLOCKS[0]!,
      [<NativeChatReasoningBody key="dsh-live-thought" markdown="先核对工作区改动，再运行检查。" />]
    ]
  ]),
  after: []
}
const TOOLS_STARTED_AT = Date.now() - 11_000
const THINKING_STARTED_AT = Date.now() - 3_000

function DeepSeekLiveShowcase(): React.JSX.Element {
  const store = useNativeChatDisclosures()
  const theme = document.documentElement.classList.contains('dark') ? 'dark' : 'light'
  return (
    <NativeChatAgentContext value="dsh">
      <NativeChatDisclosureContext.Provider value={store}>
        <div
          className="native-chat-appearance grid gap-5 bg-chat-canvas p-6 text-chat-foreground"
          style={nativeChatAppearanceStyle({ theme })}
        >
          <NativeChatTurnActivityLine
            startedAt={THINKING_STARTED_AT}
            line={{
              thinking: true,
              stopping: false,
              activityText: null,
              reasoning: {
                message: {
                  id: 'dsh-live-reasoning',
                  role: 'reasoning',
                  source: 'transcript',
                  timestamp: 1,
                  blocks: []
                },
                markdown: '先检查现有时间线组件。\n\n再合并重复的摘要行。'
              }
            }}
          />
          <NativeChatToolRun
            blocks={BLOCKS}
            asides={ASIDES}
            expandSignal={false}
            activeTurnIsWorking
            trailing
            followsProse={false}
            disclosureId="dsh-live-tools"
            turnStartedAt={TOOLS_STARTED_AT}
          />
        </div>
      </NativeChatDisclosureContext.Provider>
    </NativeChatAgentContext>
  )
}

export const deepSeekLive = defineFixture({
  width: 720,
  store: { settings: { ...getDefaultSettings('/fixture'), uiLanguage: 'zh' as const } },
  interact: () => setRendererUiLanguage('zh'),
  render: () => <DeepSeekLiveShowcase />
})
