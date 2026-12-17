import { defineFixture } from '../../../component-fixtures/component-fixture'
import { setRendererUiLanguage } from '@/i18n/i18n'
import type { Bot } from '../../../../../shared/bot-types'
import { BotSubsessionClosedPage } from './BotSubsessionClosedPage'
import type { SubsessionUsageSummary } from './subsession-closed-model'

const BOT: Bot = {
  id: 'bot-rust',
  name: 'Rust 迁移',
  hostId: 'local',
  folder: 'rust',
  folderWorkspaceId: 'fw-rust',
  agent: 'codex',
  avatar: null,
  paused: false,
  notifications: { needsPermission: true, taskComplete: true, couldNotFinish: true },
  members: [],
  slack: null,
  linear: null,
  github: null,
  chatSessionId: 'home-session',
  createdAt: 1,
  updatedAt: 1
}

const ORIGIN = {
  botId: BOT.id,
  botHostId: BOT.hostId,
  botName: BOT.name,
  subsessionWorktreeId: 'wt-sub',
  itemUid: 'item-1',
  title: '修复四项桌面 UI 细节'
}

const USAGE: SubsessionUsageSummary = {
  totalTokens: 1_216_000,
  inputTokens: 68_000,
  cacheCreationTokens: 40_000,
  cacheReadTokens: 1_092_000,
  outputTokens: 16_000,
  cacheHitPercent: 91
}

const NOW_MS = Date.parse('2026-12-17T10:00:00.000Z')
const noop = (): void => {}

function scene(options: {
  width: number
  height: number
  outcome: 'completed' | 'stopped' | 'failed'
  usage: SubsessionUsageSummary | null
  commitSha?: string | null
}) {
  const { width, height, outcome, usage, commitSha = 'a1b2c3d' } = options
  return defineFixture({
    width,
    setup: () => {
      void setRendererUiLanguage('zh')
    },
    render: () => (
      <div
        data-subsession-closed-fixture=""
        className="flex overflow-hidden rounded-xl border border-border bg-chat-canvas"
        style={{ width, height }}
      >
        <BotSubsessionClosedPage
          bot={BOT}
          origin={ORIGIN}
          outcome={outcome}
          taskTitle="修复四项桌面 UI 细节"
          executorLabel="Codex · gpt-6.3-astra (medium)"
          workspaceLabel="feat-subsession-closed-state-page"
          elapsedLabel="2m"
          commitSha={commitSha}
          usage={usage}
          nowMs={NOW_MS}
          onReturn={noop}
          onReopen={noop}
          onCloseTab={noop}
        />
      </div>
    ),
    interact: async (frame) => {
      await setRendererUiLanguage('zh')
      await new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
      )
      const root = frame.querySelector<HTMLElement>('[data-bot-subsession-closed]')!
      const header = root.querySelector<HTMLElement>('[data-bot-subsession-header]')!
      const card = root.querySelector<HTMLElement>('[data-bot-subsession-closed-card]')!
      const metaBox = root.querySelector<HTMLElement>('[data-bot-subsession-meta-box]')!
      if (Math.round(header.getBoundingClientRect().height) !== 40) {
        throw new Error(`Expected 40px header, got ${header.getBoundingClientRect().height}`)
      }
      if (Math.round(card.getBoundingClientRect().width) > 420) {
        throw new Error(`Card exceeds 420px: ${card.getBoundingClientRect().width}`)
      }
      if (
        root.scrollWidth > root.clientWidth + 1 ||
        metaBox.scrollWidth > metaBox.clientWidth + 1
      ) {
        throw new Error('Closed page overflows horizontally')
      }
      frame.dataset.fixtureMeasurement = JSON.stringify({
        outcome,
        width,
        height,
        headerHeight: Math.round(header.getBoundingClientRect().height),
        cardWidth: Math.round(card.getBoundingClientRect().width),
        hasUsage: Boolean(root.querySelector('[data-bot-subsession-usage]')),
        dark: document.documentElement.classList.contains('dark')
      })
    }
  })
}

export const completedWithUsage = scene({
  width: 960,
  height: 620,
  outcome: 'completed',
  usage: USAGE
})

export const completedWithUsageNarrow = scene({
  width: 480,
  height: 640,
  outcome: 'completed',
  usage: USAGE
})

export const stopped = scene({
  width: 960,
  height: 560,
  outcome: 'stopped',
  usage: null,
  commitSha: null
})

export const failed = scene({
  width: 960,
  height: 560,
  outcome: 'failed',
  usage: null
})
