import { NativeChatTurnActivityLine } from '../../messages/reasoning/NativeChatTurnActivityLine'
import { NativeChatReasoningBody } from '../../messages/reasoning/NativeChatReasoningDisclosure'
import { defineFixture } from '../../../../component-fixtures/component-fixture'
import type { NativeChatBlock } from '../../../../../../shared/native-chat/native-chat-types'
import { NativeChatAgentContext } from '../../native-chat-agent-context'
import { NativeChatToolRun } from './NativeChatToolRun'

const calls: NativeChatBlock[] = [
  {
    type: 'tool-call',
    name: 'Read',
    callId: 'r',
    input: { file_path: 'src/app.ts' },
    state: 'completed',
    durationMs: 1200
  },
  { type: 'tool-result', callId: 'r', output: 'ok' },
  {
    type: 'tool-call',
    name: 'bash',
    callId: 'b',
    input: { command: 'pnpm test' },
    state: 'completed',
    durationMs: 16800
  },
  { type: 'tool-result', callId: 'b', output: 'PASS' }
]
const failed: NativeChatBlock[] = [
  ...calls,
  {
    type: 'tool-call',
    callId: 'err',
    name: 'bash',
    input: { command: 'pnpm lint' },
    state: 'failed'
  },
  { type: 'tool-result', callId: 'err', isError: true, output: 'lint failed' }
]
const live: NativeChatBlock[] = [
  ...calls,
  {
    type: 'tool-call',
    callId: 'next',
    name: 'Read',
    input: { file_path: 'src/index.ts' },
    state: 'running'
  }
]
export const allAgentNativeTimelines = defineFixture({
  width: 760,
  render: () => (
    <div className="native-chat-appearance grid gap-5 bg-chat-canvas p-6 text-chat-foreground">
      {(['codex', 'claude', 'dsh', 'gemini', 'antigravity'] as const).map((agent, i) => (
        <div key={agent} className="min-w-0">
          <div className="mb-1 text-xs font-medium">
            {['Codex', 'Claude Code', 'DeepSeek Harness', 'Gemini CLI', 'Google Antigravity'][i]}
          </div>
          <NativeChatAgentContext value={agent}>
            <NativeChatToolRun
              blocks={i === 1 ? failed : i === 2 ? live : calls}
              expandSignal={i === 1}
              activeTurnIsWorking={i === 2}
              trailing={i === 2}
              followsProse={false}
              disclosureId={agent}
              asides={
                i === 1
                  ? {
                      before: new Map(),
                      after: [
                        <NativeChatReasoningBody
                          key="thought"
                          markdown="Tests passed. Checking the lint failure in `src/app.ts`."
                        />
                      ]
                    }
                  : undefined
              }
            />
            {i === 4 && (
              <NativeChatTurnActivityLine
                line={{ thinking: true, stopping: false, activityText: null, reasoning: null }}
              />
            )}
          </NativeChatAgentContext>
        </div>
      ))}
    </div>
  )
})
