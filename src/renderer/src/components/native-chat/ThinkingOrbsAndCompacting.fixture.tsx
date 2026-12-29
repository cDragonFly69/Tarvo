import { setRendererUiLanguage } from '@/i18n/i18n'
import { defineFixture } from '../../component-fixtures/component-fixture'
import { getDefaultSettings } from '../../../../shared/tavro-profiles/constants'
import { nativeChatAppearanceStyle } from './appearance/native-chat-appearance-style'
import './antigravity/antigravity-chat-tokens.css'
import { NativeChatMessageList } from './NativeChatMessageList'
import { NativeChatAgentContext } from './native-chat-agent-context'
import { AgentCompactingGlyph } from './messages/reasoning/AgentCompactingGlyph'
import { ClaudeCircleLoader } from './messages/reasoning/ClaudeCircleLoader'
import { CLAUDE_CIRCLE_LOADER_REGISTRY } from './messages/reasoning/claude-circle-loaders'
import { NativeChatRetryNoticeRow } from './messages/notices/NativeChatRetryNoticeRow'
import { NativeChatTurnActivityLine } from './messages/reasoning/NativeChatTurnActivityLine'
import { ThinkingOrb } from './messages/reasoning/ThinkingOrb'
import {
  THINKING_ORB_VARIANTS,
  isThinkingOrbState,
  type ThinkingOrbState
} from './messages/reasoning/thinking-orbs-engine'

const store = {
  settings: { ...getDefaultSettings('/fixture'), uiLanguage: 'zh' as const }
}

const STATE_LABELS: Readonly<Record<ThinkingOrbState, string>> = {
  idle: '空闲 / 呼吸',
  working: '执行命令 / 编辑',
  reasoning: '思考 / 规划',
  searching: '检索 / 网页搜索',
  background: '后台 / 子代理',
  retrying: '重试 / 重连',
  compacting: '压缩上下文',
  waiting: '等待限额 / 倒计时',
  using: '操作浏览器'
}

const COMPACT_AGENTS = [
  { id: 'codex', name: 'Codex', desc: 'ThinkingOrbs 1:1 压缩态（向心扫掠收拢）' },
  { id: 'antigravity', name: 'Antigravity', desc: '星轨双环折叠 + 四芒星向心聚拢' },
  { id: 'claude', name: 'Claude', desc: '暖橙陶红八瓣星芒向内收束脉冲' },
  { id: 'grok', name: 'Grok', desc: '极简双弧对向收束 + 斜切几何核' },
  { id: 'dsh', name: 'DeepSeek Harness', desc: '深海蓝同心鲸波向心汇聚' },
  { id: 'default', name: '通用兜底', desc: '简洁虚环收拢 + 中心锚点脉冲' }
] as const

export const codexAllOrbs = defineFixture({
  width: 960,
  store,
  setup: () => setRendererUiLanguage('zh'),
  render: () => {
    const theme = document.documentElement.classList.contains('dark') ? 'dark' : 'light'
    const states = Object.keys(THINKING_ORB_VARIANTS).filter(isThinkingOrbState)
    return (
      <div
        className="native-chat-appearance grid gap-5 bg-chat-canvas p-6 text-chat-foreground"
        style={nativeChatAppearanceStyle({ theme })}
        data-thinking-orbs-showcase=""
      >
        <header className="flex items-baseline justify-between border-b border-border pb-3">
          <h1 className="text-base font-semibold">
            Codex ThinkingOrbs 1:1 全套状态与变体（9 状态 · 23 种外观）
          </h1>
          <span className="text-xs text-chat-foreground-faint">
            20px 行内尺寸 + 64px 像素细节对照 · {theme === 'dark' ? '深色主题' : '浅色主题'}
          </span>
        </header>
        <div className="grid grid-cols-3 gap-4">
          {states.map((state) => {
            const variants = THINKING_ORB_VARIANTS[state]
            return (
              <section
                key={state}
                data-orb-state-card={state}
                className={`flex flex-col gap-3 rounded-xl border border-border bg-card/60 p-3.5 ${state === 'using' ? 'col-span-3' : state === 'compacting' ? 'col-span-2' : ''}`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-sm font-semibold">{state}</span>
                  <span className="text-xs text-chat-foreground-faint">{STATE_LABELS[state]}</span>
                </div>
                <div className="flex flex-wrap items-center gap-3">
                  {variants.map((variant) => (
                    <div
                      key={`${state}-${variant}`}
                      data-orb-look={`${state}:${variant}`}
                      className="flex flex-col items-center gap-1.5 rounded-lg bg-background/60 px-2.5 py-2"
                    >
                      <div className="flex items-center gap-2 text-chat-foreground">
                        <ThinkingOrb state={state} variant={variant} size={64} />
                        <ThinkingOrb state={state} variant={variant} size={20} />
                      </div>
                      <span className="text-2xs text-chat-foreground-faint">{variant}</span>
                    </div>
                  ))}
                </div>
              </section>
            )
          })}
        </div>
      </div>
    )
  }
})

export const agentCompactingCompare = defineFixture({
  width: 820,
  store,
  setup: () => setRendererUiLanguage('zh'),
  render: () => {
    const theme = document.documentElement.classList.contains('dark') ? 'dark' : 'light'
    return (
      <div
        className="native-chat-appearance grid gap-5 bg-chat-canvas p-6 text-chat-foreground"
        style={nativeChatAppearanceStyle({ theme })}
        data-agent-compacting-showcase=""
      >
        <header className="flex items-baseline justify-between border-b border-border pb-3">
          <h1 className="text-base font-semibold">各智能体专属压缩上下文动效对比</h1>
          <span className="text-xs text-chat-foreground-faint">
            {theme === 'dark' ? '深色主题' : '浅色主题'}
          </span>
        </header>
        <div className="grid grid-cols-2 gap-4">
          {COMPACT_AGENTS.map((item) => (
            <div
              key={item.id}
              data-agent-compact-card={item.id}
              data-native-chat-agent={item.id}
              className="native-chat-appearance flex items-center gap-3.5 rounded-xl border border-border bg-card/60 p-4"
            >
              <div className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-background/80">
                {item.id === 'codex' ? (
                  <ThinkingOrb state="compacting" size={28} />
                ) : item.id === 'antigravity' ? (
                  <AgentCompactingGlyph agentStyle="gemini" className="size-6" />
                ) : item.id === 'claude' ? (
                  <AgentCompactingGlyph agentStyle="claude" className="size-6" />
                ) : item.id === 'grok' ? (
                  <AgentCompactingGlyph agentStyle="grok" className="size-6" />
                ) : item.id === 'dsh' ? (
                  <AgentCompactingGlyph agentStyle="deepseek" className="size-6" />
                ) : (
                  <AgentCompactingGlyph agentStyle="default" className="size-6" />
                )}
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-sm font-semibold">{item.name}</div>
                <div className="text-xs text-chat-foreground-faint">{item.desc}</div>
              </div>
            </div>
          ))}
        </div>
        <section className="grid gap-3 rounded-xl border border-border bg-card/40 p-4">
          <div className="text-xs font-medium text-chat-foreground-faint">
            真实聊天活动行实机展示（Codex 与 Antigravity 压缩进行中）
          </div>
          <div className="grid gap-3">
            <div className="rounded-lg border border-border/70 bg-background/70 px-3.5 py-2.5">
              <div className="mb-1 text-2xs text-chat-foreground-faint">Codex 对话</div>
              <NativeChatAgentContext value="codex">
                <NativeChatTurnActivityLine
                  startedAt={Date.now() - 4000}
                  line={{
                    thinking: false,
                    stopping: false,
                    activityText: 'Compacting the conversation',
                    reasoning: null
                  }}
                />
              </NativeChatAgentContext>
            </div>
            <div
              data-native-chat-agent="antigravity"
              className="native-chat-appearance rounded-lg border border-border/70 bg-background/70 px-3.5 py-2.5"
            >
              <div className="mb-1 text-2xs text-chat-foreground-faint">Antigravity 对话</div>
              <NativeChatAgentContext value="antigravity">
                <NativeChatTurnActivityLine
                  startedAt={Date.now() - 3000}
                  line={{
                    thinking: true,
                    stopping: false,
                    activityText: 'Compacting the conversation',
                    reasoning: null
                  }}
                />
              </NativeChatAgentContext>
            </div>
            <div className="rounded-lg border border-border/70 bg-background/70 px-3.5 py-2.5">
              <div className="mb-1 text-2xs text-chat-foreground-faint">
                Claude / Grok / DeepSeek Harness 压缩进行中
              </div>
              <div className="grid gap-1.5">
                <NativeChatAgentContext value="claude">
                  <NativeChatTurnActivityLine
                    startedAt={Date.now() - 2000}
                    line={{
                      thinking: false,
                      stopping: false,
                      activityText: 'Compacting the conversation',
                      reasoning: null
                    }}
                  />
                </NativeChatAgentContext>
                <NativeChatAgentContext value="grok">
                  <NativeChatTurnActivityLine
                    startedAt={Date.now() - 2000}
                    line={{
                      thinking: false,
                      stopping: false,
                      activityText: 'Compacting the conversation',
                      reasoning: null
                    }}
                  />
                </NativeChatAgentContext>
                <NativeChatAgentContext value="dsh">
                  <NativeChatTurnActivityLine
                    startedAt={Date.now() - 2000}
                    line={{
                      thinking: false,
                      stopping: false,
                      activityText: 'Compacting the conversation',
                      reasoning: null
                    }}
                  />
                </NativeChatAgentContext>
              </div>
            </div>
          </div>
        </section>
      </div>
    )
  }
})

export const compactingChats = defineFixture({
  width: 800,
  store,
  setup: () => setRendererUiLanguage('zh'),
  render: () => {
    const theme = document.documentElement.classList.contains('dark') ? 'dark' : 'light'
    const start = Date.now() - 3000
    return (
      <div
        className="native-chat-appearance grid gap-4 bg-chat-canvas p-6 text-chat-foreground"
        style={nativeChatAppearanceStyle({ theme })}
      >
        {(['codex', 'antigravity'] as const).map((agent) => (
          <section
            key={agent}
            data-native-chat-agent={agent}
            className="native-chat-appearance rounded-xl border border-border p-4"
          >
            <h2 className="text-sm font-medium">{agent === 'codex' ? 'Codex' : 'Antigravity'}</h2>
            <div className="flex h-56 flex-col">
              <NativeChatAgentContext value={agent}>
                <NativeChatMessageList
                  session={{
                    messages: [
                      {
                        id: 'request',
                        role: 'user',
                        source: 'transcript',
                        timestamp: start,
                        blocks: [{ type: 'text', text: '请压缩当前对话，保留关键决定和待办事项。' }]
                      }
                    ],
                    agent,
                    sessionId: `compact-${agent}`,
                    status: 'ready',
                    readPhase: 'ready',
                    hasMore: false,
                    loadingEarlier: false,
                    olderHistoryGeneration: 0,
                    loadEarlier: async () => 'exhausted'
                  }}
                  isWorking
                  expandSignal={false}
                  workingStartedAt={start}
                  turnActivity={{ kind: 'description', text: 'Compacting the conversation' }}
                />
              </NativeChatAgentContext>
            </div>
          </section>
        ))}
      </div>
    )
  }
})

export const claudeAllCircleLoaders = defineFixture({
  width: 1200,
  store,
  setup: () => setRendererUiLanguage('zh'),
  render: () => {
    const theme = document.documentElement.classList.contains('dark') ? 'dark' : 'light'
    const states = Object.keys(THINKING_ORB_VARIANTS).filter(isThinkingOrbState)
    const now = Date.now()
    return (
      <div
        className="native-chat-appearance grid gap-3.5 bg-chat-canvas p-5 text-chat-foreground"
        style={nativeChatAppearanceStyle({ theme })}
        data-claude-circle-loaders-showcase=""
      >
        <header className="flex items-baseline justify-between border-b border-border pb-2.5">
          <h1 className="text-base font-semibold">
            Claude 24 Circle Loaders 全状态映射（9 阶段 · 24 种纯 SVG+CSS 动效）
          </h1>
          <span className="text-xs text-chat-foreground-faint">
            64px 细节 + 20px 行内尺寸对照 · {theme === 'dark' ? '深色主题' : '浅色主题'}
          </span>
        </header>
        <div className="grid grid-cols-4 gap-3">
          {states.map((state) => {
            const loaders = CLAUDE_CIRCLE_LOADER_REGISTRY.filter((item) => item.phase === state)
            return (
              <section
                key={state}
                data-claude-state-card={state}
                className={`flex flex-col gap-2 rounded-xl border border-border bg-card/60 p-3 ${
                  state === 'using'
                    ? 'col-span-4'
                    : state === 'working' || state === 'compacting'
                      ? 'col-span-2'
                      : ''
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-sm font-semibold">{state}</span>
                  <span className="text-xs text-chat-foreground-faint">{STATE_LABELS[state]}</span>
                </div>
                <div className="flex flex-wrap items-center gap-2.5">
                  {loaders.map((item) => {
                    const p = {
                      phase: item.phase,
                      variant: item.variant,
                      actionHint: item.actionHint
                    }
                    return (
                      <div
                        key={item.id}
                        data-claude-showcase-card={item.id}
                        className="flex flex-col items-center gap-1 rounded-lg bg-background/60 px-2.5 py-2"
                      >
                        <div className="flex items-center gap-2 text-chat-foreground">
                          <ClaudeCircleLoader {...p} size={64} />
                          <ClaudeCircleLoader {...p} size={20} />
                        </div>
                        <span className="text-xs font-medium text-chat-foreground">{item.id}</span>
                        <span className="text-2xs text-chat-foreground-faint">{item.stateKey}</span>
                      </div>
                    )
                  })}
                </div>
              </section>
            )
          })}
        </div>
        <section
          data-claude-live-preview=""
          className="grid gap-2 rounded-xl border border-border bg-card/40 p-3.5"
        >
          <div className="text-xs font-medium text-chat-foreground-faint">
            Claude 真实聊天活动行预览（20px 行内态）
          </div>
          <NativeChatAgentContext value="claude">
            <div className="grid grid-cols-2 gap-2.5">
              {(
                [
                  { text: 'Thinking through the request', thinking: true, offset: 3000 },
                  { text: 'Editing files', thinking: false, offset: 2000 },
                  { text: 'Searching the web', thinking: false, offset: 5000 },
                  { text: 'Compacting the conversation', thinking: false, offset: 4000 }
                ] as const
              ).map((row) => (
                <div
                  key={row.text}
                  className="rounded-lg border border-border/70 bg-background/70 px-3 py-2"
                >
                  <NativeChatTurnActivityLine
                    startedAt={now - row.offset}
                    line={{
                      thinking: row.thinking,
                      stopping: false,
                      activityText: row.text,
                      reasoning: null
                    }}
                  />
                </div>
              ))}
              <div className="col-span-2 rounded-lg border border-border/70 bg-background/70 px-3 py-2">
                <NativeChatRetryNoticeRow
                  agentName="claude"
                  block={{
                    type: 'text',
                    text: 'Retrying',
                    failure: { kind: 'providerRetrying', retry: { attempt: 2, maxRetries: 5 } }
                  }}
                />
              </div>
            </div>
          </NativeChatAgentContext>
        </section>
      </div>
    )
  }
})
