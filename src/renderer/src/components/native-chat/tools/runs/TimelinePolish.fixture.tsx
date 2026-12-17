import { setRendererUiLanguage } from '@/i18n/i18n'
import { defineFixture } from '../../../../component-fixtures/component-fixture'
import { NativeChatAgentContext } from '../../native-chat-agent-context'
import { NativeChatReasoningRow } from '../../messages/reasoning/NativeChatReasoningRow'
import { NativeChatTurnActivityLine } from '../../messages/reasoning/NativeChatTurnActivityLine'
import { NativeChatToolRun } from './NativeChatToolRun'

export const timeline = defineFixture({
  width: 680,
  interact: async () => {
    await setRendererUiLanguage('zh')
  },
  render: () => (
    <div className="native-chat-appearance grid gap-5 bg-chat-canvas p-6 text-chat-foreground">
      {['antigravity', 'codex'].map((agent, i) => (
        <NativeChatAgentContext key={agent} value={agent}>
          <div className="min-w-0">
            <div className="mb-2 text-sm font-medium">{i ? 'Codex' : 'Antigravity'}</div>
            {[
              '**核对工作区改动**\n\n检查文件列表。',
              '确认测试范围。只运行受影响的测试。',
              '```\n1\n```'
            ].map((markdown, j) => (
              <NativeChatReasoningRow
                key={j}
                message={{
                  id: agent + j,
                  role: 'reasoning',
                  timestamp: 1000,
                  ...(j === 2 ? { state: 'completed' as const, completedAt: 5000 } : {})
                }}
                markdown={markdown}
              />
            ))}
            <NativeChatToolRun
              blocks={[
                {
                  type: 'tool-call',
                  name: 'bash',
                  callId: 'b',
                  input: { command: 'git status --short && echo "ready"' },
                  state: 'completed'
                },
                { type: 'tool-result', callId: 'b', output: 'ready' },
                {
                  type: 'tool-call',
                  name: 'Read',
                  callId: 'r',
                  input: { file_path: 'src/app.ts' },
                  state: 'running'
                }
              ]}
              expandSignal
              activeTurnIsWorking
              trailing
              followsProse={false}
              disclosureId={agent}
            />
            <NativeChatTurnActivityLine
              line={{
                thinking: true,
                stopping: false,
                activityText: i ? 'Drafting a response' : null,
                reasoning: null
              }}
            />
          </div>
        </NativeChatAgentContext>
      ))}
    </div>
  )
})
