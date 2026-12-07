import { defineFixture } from '../../../component-fixtures/component-fixture'
import { useAppStore } from '../../../store'
import { BotAvatarTile } from '../../bots/BotAvatar'
import { useNativeChatAppearanceStyle } from '../appearance/native-chat-appearance-style'
import { NativeChatComposer } from '../composer/NativeChatComposer'
import { NativeChatContextClearFade } from '../conversation/projection/NativeChatContextClearFade'
import { NativeChatEmptyState } from './NativeChatEmptyState'
import { NativeChatAgentPixelMascot } from './NativeChatAgentPixelMascot'
import type { DailyHeatmapPoint } from './NativeChatDailyHeatmap'
import { AgentIcon } from '@/components/agent/icons/AgentIcon'
import type { AgentType } from '../../../../../shared/agent-status/contracts/agent-status-types'
import type { TerminalAgent } from '../../../../../shared/agent-status/identity/terminal-agent'

const LONG_PURPOSE =
  'Investigates product issues, reviews changes, checks release readiness, and helps the team ship reliable software. It explains what changed, verifies the result, and keeps the work moving across local folders, remote hosts, and every supported platform.'

function WelcomePane({
  purpose,
  height,
  withIcon = true
}: {
  purpose: string
  height: number
  withIcon?: boolean
}) {
  const settings = useAppStore((state) => state.settings)
  const appearance = useNativeChatAppearanceStyle(settings)
  return (
    <div
      data-welcome-fixture
      className="native-chat-appearance bg-chat-canvas flex min-h-0 w-full flex-col overflow-hidden"
      style={{ ...appearance, height }}
    >
      <div className="relative flex min-h-0 flex-1 flex-col">
        <NativeChatContextClearFade clearing={false}>
          <NativeChatEmptyState
            kind="empty"
            agent="antigravity"
            persona={{
              name: 'Layout Bot',
              subtitle: purpose,
              icon: withIcon ? (
                <BotAvatarTile src={null} fallback="L" className="size-14 rounded-xl text-xl" />
              ) : null
            }}
          />
        </NativeChatContextClearFade>
      </div>
      <NativeChatComposer
        terminalTabId="fixture-welcome"
        paneKey="fixture-welcome"
        targetPtyId="fixture-welcome"
        agent="antigravity"
      />
    </div>
  )
}

const pane = (width: number, height: number, purpose: string, withIcon = true) =>
  defineFixture({
    width: width + 32,
    render: () => <WelcomePane purpose={purpose} height={height} withIcon={withIcon} />
  })

export const longPurpose = pane(817, 225, LONG_PURPOSE)
export const shortPurpose = pane(817, 225, 'Helps the team ship reliable software.')
export const emptyPurpose = pane(817, 225, '')
export const ordinary = pane(817, 600, LONG_PURPOSE)
export const narrow = pane(260, 225, LONG_PURPOSE)
export const minimumTerminalSplit = pane(50, 600, LONG_PURPOSE)
export const noIcon = pane(817, 225, LONG_PURPOSE, false)

const FIXTURE_ANCHOR = new Date('2026-12-06T12:00:00')

const SAMPLE_HEATMAP_POINTS: readonly DailyHeatmapPoint[] = Array.from(
  { length: 252 },
  (_, idx) => {
    const date = new Date(FIXTURE_ANCHOR)
    date.setDate(FIXTURE_ANCHOR.getDate() - (251 - idx))
    const day = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
    const wave = (idx * 7 + (idx % 5) * 13) % 19
    const tokens =
      idx === 251
        ? 148_000
        : wave < 5
          ? 0
          : wave < 10
            ? 24_000
            : wave < 14
              ? 68_000
              : wave < 17
                ? 132_000
                : 215_000
    return { day, tokens }
  }
)

function AgentWorkbenchPane({
  width,
  height,
  agent = 'codex'
}: {
  width: number
  height: number
  agent?: TerminalAgent
}) {
  const settings = useAppStore((state) => state.settings)
  const appearance = useNativeChatAppearanceStyle(settings)
  return (
    <div
      data-agent-workbench-fixture=""
      className="native-chat-appearance bg-chat-canvas flex min-h-0 w-full flex-col overflow-hidden"
      style={{ ...appearance, width, height }}
    >
      <div className="relative flex min-h-0 flex-1 flex-col">
        <NativeChatContextClearFade clearing={false}>
          <NativeChatEmptyState
            kind="empty"
            agent={agent}
            workspaceContext={{ name: 'ai_test', branch: 'dragon_dev' }}
            dailyActivity={SAMPLE_HEATMAP_POINTS}
            heatmapAnchorDate={FIXTURE_ANCHOR}
            onSelectStarter={(prompt) => {
              const host = document.querySelector<HTMLElement>('[data-agent-workbench-fixture]')
              if (host) {
                host.dataset.selectedPrompt = prompt
              }
            }}
          />
        </NativeChatContextClearFade>
      </div>
      <NativeChatComposer
        terminalTabId="fixture-agent-workbench"
        paneKey="fixture-agent-workbench"
        targetPtyId="fixture-agent-workbench"
        agent={agent}
      />
    </div>
  )
}

export const agentWorkbench = defineFixture({
  width: 860,
  render: () => <AgentWorkbenchPane width={828} height={640} />,
  interact: async (frame) => {
    const button = frame.querySelector<HTMLButtonElement>('[data-empty-starter-id="explore-repo"]')
    if (!button) {
      throw new Error('Expected explore-repo starter card to render')
    }
    if (!frame.querySelector('[data-empty-daily-heatmap]')) {
      throw new Error('Expected daily usage heatmap to render')
    }
    const todayCell = frame.querySelector<HTMLButtonElement>('[data-heatmap-cell="2026-12-06"]')
    if (!todayCell) {
      throw new Error('Expected today heatmap cell to render')
    }
    todayCell.click()
    const mascotBtn = frame.querySelector<HTMLButtonElement>('[data-composer-mascot-button]')
    if (!mascotBtn) {
      throw new Error('Expected composer pixel mascot button to render')
    }
    mascotBtn.click()
    await new Promise((resolve) => requestAnimationFrame(() => resolve(undefined)))
    if (!frame.querySelector('[data-heatmap-readout]')) {
      throw new Error('Expected clicking heatmap cell to show live readout pill')
    }
    if (!frame.querySelector('[data-composer-mascot-bubble]')) {
      throw new Error('Expected clicking composer mascot to show speech bubble')
    }
    button.click()
    const host = frame.querySelector<HTMLElement>('[data-agent-workbench-fixture]')
    if (!host?.dataset.selectedPrompt) {
      throw new Error('Expected clicking starter card to dispatch prompt')
    }
  }
})

export const agentWorkbenchNarrow = defineFixture({
  width: 392,
  render: () => <AgentWorkbenchPane width={360} height={640} />
})

const MASCOT_GALLERY_AGENTS: readonly { agent: AgentType; label: string }[] = [
  { agent: 'codex', label: 'Codex · 白龙' },
  { agent: 'claude', label: 'Claude · 赤狐' },
  { agent: 'antigravity', label: 'Gemini · 星灵' },
  { agent: 'deepseek', label: 'DeepSeek · 蓝鲸' },
  { agent: 'copilot', label: 'Copilot · 领航员' }
]

function AgentMascotGallery() {
  const settings = useAppStore((state) => state.settings)
  const appearance = useNativeChatAppearanceStyle(settings)
  return (
    <div
      className="native-chat-appearance bg-chat-canvas flex items-center justify-center gap-4 p-6"
      style={appearance}
    >
      {MASCOT_GALLERY_AGENTS.map(({ agent, label }) => (
        <div key={agent} className="flex flex-col items-center gap-2">
          <div className="native-chat-empty-emblem flex size-14 items-center justify-center rounded-2xl text-chat-foreground-strong">
            <NativeChatAgentPixelMascot agent={agent} size={40} />
            <span className="native-chat-empty-emblem-badge absolute -right-1.5 -bottom-1.5 flex size-5 items-center justify-center rounded-full">
              <AgentIcon agent={agent as TerminalAgent} size={12} />
            </span>
          </div>
          <span className="text-2xs text-chat-foreground-faint">{label}</span>
        </div>
      ))}
    </div>
  )
}

export const agentMascotGallery = defineFixture({
  width: 680,
  render: () => <AgentMascotGallery />
})
