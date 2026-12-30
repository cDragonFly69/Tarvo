import { setRendererUiLanguage } from '@/i18n/i18n'
import { defineFixture } from '../../component-fixtures/component-fixture'
import { getDefaultSettings } from '../../../../shared/tavro-profiles/constants'
import type {
  NativeChatBlock,
  NativeChatMessage
} from '../../../../shared/native-chat/native-chat-types'
import type { AgentTurnOutcome } from '../../../../shared/agent-status/lifecycle/agent-turn-outcome'
import type { NativeChatTurnActivity } from '../../../../shared/native-chat/transcript/turns/native-chat-turn-activity'
import { nativeChatAppearanceStyle } from './appearance/native-chat-appearance-style'
import './antigravity/antigravity-chat-tokens.css'
import { NativeChatTurnControlsProvider } from './messages/actions/native-chat-turn-controls-context'
import { NativeChatMessageList } from './NativeChatMessageList'
import { NativeChatAgentContext } from './native-chat-agent-context'

const AGENTS = [
  ['codex', 'Codex'],
  ['claude', 'Claude'],
  ['antigravity', 'Antigravity'],
  ['dsh', 'DeepSeek'],
  ['grok', 'Grok']
] as const
const TURN_MS = 24_000

type Stage = {
  /** How far the turn got. */
  through: 'prompt' | 'thought' | 'tool' | 'reply'
  live?: boolean
  verdict?: AgentTurnOutcome
  /** The last step began this long ago, for a stage that has gone quiet. */
  quietMs?: number
  steps?: number
  retry?: { attempt: number; maxRetries: number }
  failure?: string
  awaiting?: 'approval' | 'question'
  activity?: NativeChatTurnActivity
}

function row(
  id: string,
  role: NativeChatMessage['role'],
  timestamp: number,
  blocks: NativeChatBlock[],
  extra: Partial<NativeChatMessage> = {}
): NativeChatMessage {
  return { id, role, source: 'transcript', timestamp, blocks, ...extra }
}

function tool(
  id: string,
  name: string,
  input: unknown,
  end: { output: string; failed?: boolean; durationMs?: number } | null
): NativeChatBlock[] {
  return [
    {
      type: 'tool-call',
      callId: id,
      name,
      input,
      state: end === null ? 'running' : end.failed ? 'failed' : 'completed',
      ...(end?.durationMs === undefined ? {} : { durationMs: end.durationMs })
    },
    ...(end === null
      ? []
      : [
          {
            type: 'tool-result' as const,
            callId: id,
            output: end.output,
            ...(end.failed ? { isError: true } : {})
          }
        ])
  ]
}

function turn(stage: Stage, start: number): NativeChatMessage[] {
  const { through, live = false } = stage
  const messages = [
    row('u', 'user', start, [{ type: 'text', text: '登录页点击没反应，帮我修一下。' }])
  ]
  if (stage.retry) {
    messages.push(
      row('retry', 'system', start + 2000, [
        {
          type: 'text',
          text: 'Retrying',
          tone: 'warning',
          failure: { kind: 'providerRetrying', retry: stage.retry }
        }
      ])
    )
  }
  if (through === 'prompt') {
    return messages
  }
  const thinking = live && through === 'thought'
  messages.push(
    row(
      'r1',
      'reasoning',
      thinking ? start + 12_000 : start + 2000,
      [{ type: 'text', text: '先看登录按钮绑定的事件，再确认请求有没有发出去。' }],
      thinking ? { state: 'running' } : { state: 'completed', completedAt: start + 5000 }
    )
  )
  if (through === 'thought') {
    return messages
  }
  messages.push(
    row('a1', 'assistant', start + 5000, [
      { type: 'text', text: '我先看登录按钮的代码，再跑一遍测试。' }
    ]),
    row(
      't1',
      'assistant',
      start + 6000,
      tool('c1', 'Read', { file_path: '/Users/me/app/src/login/LoginButton.tsx' }, { output: 'ok' })
    ),
    ...Array.from({ length: stage.steps ?? 0 }, (_, index) =>
      row(
        `x${index}`,
        'assistant',
        start + 6100 + index,
        tool(`x${index}`, 'Read', { file_path: `src/login/step-${index}.ts` }, { output: 'ok' })
      )
    ),
    row(
      't2',
      'assistant',
      start + 7000,
      tool(
        'c2',
        'bash',
        { command: 'pnpm test login' },
        { output: '1 test failed', failed: true, durationMs: 8200 }
      )
    ),
    row(
      'r2',
      'reasoning',
      start + 9000,
      [{ type: 'text', text: '校验函数少了返回值，改完再测。' }],
      { state: 'completed', completedAt: start + 10_000 }
    ),
    row(
      't3',
      'assistant',
      start + 10_000,
      tool(
        'c3',
        'Edit',
        {
          file_path: 'src/login/validate.ts',
          old_string: 'check(value)',
          new_string: 'return check(value)'
        },
        { output: 'ok' }
      )
    )
  )
  const running = live && through === 'tool'
  messages.push(
    row(
      't4',
      'assistant',
      running ? Date.now() - (stage.quietMs ?? 8000) : start + 12_000,
      tool(
        'c4',
        'bash',
        { command: 'pnpm test login' },
        running ? null : { output: 'PASS', durationMs: 7900 }
      )
    )
  )
  if (stage.failure) {
    messages.push(
      row('f', 'system', start + 20_000, [
        {
          type: 'text',
          text: stage.failure,
          tone: 'error',
          failure: { kind: 'providerResponseFailed' }
        }
      ])
    )
  }
  if (through === 'tool') {
    return messages
  }
  messages.push(
    row('a2', 'assistant', start + 22_000, [
      {
        type: 'text',
        text: live
          ? '修好了。校验函数少写了返回值，所以点击后'
          : '修好了。校验函数少写了返回值，所以点击后直接停在校验这一步。登录相关测试已全部通过。'
      }
    ])
  )
  return messages
}

const noop = (): void => {}

function stageFixture(stage: Stage, height: string) {
  return defineFixture({
    width: 1240,
    store: { settings: { ...getDefaultSettings('/fixture'), uiLanguage: 'zh' as const } },
    setup: () => setRendererUiLanguage('zh'),
    render: () => {
      const start = Date.now() - Math.max(TURN_MS, (stage.quietMs ?? 0) + TURN_MS)
      const theme = document.documentElement.classList.contains('dark') ? 'dark' : 'light'
      const { live = false } = stage
      return (
        <div
          className="native-chat-appearance grid grid-cols-3 gap-3 bg-chat-canvas p-4 text-chat-foreground"
          style={nativeChatAppearanceStyle({ theme })}
        >
          {AGENTS.map(([agent, name]) => {
            const messages = turn(stage, start)
            return (
              <section
                key={agent}
                data-native-chat-agent={agent}
                className="native-chat-appearance min-w-0 rounded-xl border border-border p-2"
              >
                <h2 className="px-2 text-sm font-medium">{name}</h2>
                <div className={`flex flex-col ${height}`}>
                  <NativeChatAgentContext value={agent}>
                    <NativeChatTurnControlsProvider
                      composer={{
                        onStop: noop,
                        ...(live ? {} : { resume: { pending: false, disabled: false, run: noop } })
                      }}
                    >
                      <NativeChatMessageList
                        session={{
                          messages,
                          agent,
                          sessionId: `stage-${agent}`,
                          status: 'ready',
                          readPhase: 'ready',
                          hasMore: false,
                          loadingEarlier: false,
                          olderHistoryGeneration: 0,
                          loadEarlier: async () => 'exhausted'
                        }}
                        journalItems={
                          stage.through === 'thought' && live
                            ? messages.flatMap((message, index) =>
                                message.role === 'reasoning'
                                  ? [
                                      {
                                        itemId: message.id,
                                        revision: 1,
                                        sequence: index,
                                        observedAt: message.timestamp ?? 0,
                                        body: {
                                          kind: 'message' as const,
                                          role: 'reasoning' as const,
                                          state: 'running' as const,
                                          blocks: message.blocks
                                        }
                                      }
                                    ]
                                  : []
                              )
                            : undefined
                        }
                        journalLatestTurn={
                          stage.through === 'thought' && live
                            ? {
                                itemId: 'turn',
                                observedAt: start,
                                turn: { turnId: 'turn', state: 'running', userItemId: 'u' }
                              }
                            : undefined
                        }
                        isWorking={live}
                        expandSignal={false}
                        workingStartedAt={live ? start : null}
                        settledTurns={
                          live
                            ? undefined
                            : new Map([
                                [
                                  'u',
                                  {
                                    startedAt: start,
                                    workedSeconds: TURN_MS / 1000,
                                    verdict: stage.verdict ?? 'success'
                                  }
                                ]
                              ])
                        }
                        awaitingInput={stage.awaiting ?? null}
                        turnActivity={stage.activity ?? null}
                      />
                    </NativeChatTurnControlsProvider>
                  </NativeChatAgentContext>
                </div>
              </section>
            )
          })}
        </div>
      )
    }
  })
}

export const waiting = stageFixture({ through: 'prompt', live: true }, 'h-44')
export const thinking = stageFixture({ through: 'thought', live: true }, 'h-48')
export const working = stageFixture({ through: 'tool', live: true }, 'h-96')
export const manySteps = stageFixture({ through: 'tool', live: true, steps: 52 }, 'h-96')
export const replying = stageFixture({ through: 'reply', live: true }, 'h-[28rem]')
export const quiet = stageFixture({ through: 'tool', live: true, quietMs: 72_000 }, 'h-[26rem]')
export const awaitingApproval = stageFixture(
  { through: 'tool', live: true, awaiting: 'approval' },
  'h-96'
)
export const reconnecting = stageFixture(
  { through: 'prompt', live: true, retry: { attempt: 2, maxRetries: 5 } },
  'h-44'
)
export const compacting = stageFixture(
  {
    through: 'prompt',
    live: true,
    activity: { kind: 'description', text: 'Compacting the conversation' }
  },
  'h-44'
)
export const finished = stageFixture({ through: 'reply' }, 'h-80')
export const stopped = stageFixture({ through: 'tool', verdict: 'cancellation' }, 'h-96')
export const failed = stageFixture(
  { through: 'tool', verdict: 'failure', failure: 'API Error: 403 quota exceeded' },
  'h-[28rem]'
)
