// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import type { Bot } from '../../../../../shared/bot-types'
import type { WorkerAutoCloseState } from '../../../../../shared/orchestration/workers/worker-auto-close'
import {
  setBotSubsessionReturnOrigin,
  useBotSubsessionReturnOrigin
} from './bot-dispatch-navigation'
import {
  BotSubsessionUnifiedHeader,
  BotSubsessionUnifiedHeaderView
} from './BotSubsessionUnifiedHeader'
import { WorkspaceBarSlot } from '../../tab-bar/workspace-bar/WorkspaceBarSlot'
import { BotStageTopChrome } from './BotStage'
import { NativeChatPaneHeader } from '../../native-chat/pane/actions/NativeChatPaneHeader'

const mocks = vi.hoisted(() => {
  const autoClose: {
    state: WorkerAutoCloseState | null
    nowMs: number
    keepOpen: ReturnType<typeof vi.fn>
  } = { state: null, nowMs: 0, keepOpen: vi.fn() }
  return {
    autoClose,
    openBotHomeTab: vi.fn(async () => true),
    openBotHomePanelFromSidebar: vi.fn(),
    openBotDispatchItemDetail: vi.fn()
  }
})

vi.mock('@/runtime/agent-orchestration/worker-auto-close', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>()
  return { ...actual, useWorkerAutoClose: () => mocks.autoClose }
})

vi.mock('@/lib/bot-catalog', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>()
  return { ...actual, openBotHomeTab: mocks.openBotHomeTab }
})

vi.mock('../BotRow', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>()
  return { ...actual, openBotHomePanelFromSidebar: mocks.openBotHomePanelFromSidebar }
})

vi.mock('./bot-dispatch-navigation', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>()
  return { ...actual, openBotDispatchItemDetail: mocks.openBotDispatchItemDetail }
})

const BOT: Bot = {
  id: 'bot-rust',
  name: 'Rust 迁移',
  hostId: 'local',
  folder: 'rust',
  folderWorkspaceId: 'fw-rust',
  agent: 'claude',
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

const PANE = {
  tabId: 'tab-sub',
  sessionId: 'session-sub',
  target: { kind: 'local' as const },
  isVisible: true
}

function Actions(): React.JSX.Element {
  return (
    <div data-testid="pane-actions">
      {['New', 'Terminal', 'Split', 'Focus', 'Settings'].map((label) => (
        <button key={label} type="button" aria-label={label}>
          {label}
        </button>
      ))}
    </div>
  )
}

function renderView(
  overrides: Partial<React.ComponentProps<typeof BotSubsessionUnifiedHeaderView>> = {}
): ReturnType<typeof render> {
  return render(
    <BotSubsessionUnifiedHeaderView
      bot={BOT}
      origin={ORIGIN}
      state={{ kept: false, closesAt: '2026-12-16T12:02:00.000Z' }}
      nowMs={Date.parse('2026-12-16T12:00:18.000Z')}
      onKeepOpen={vi.fn()}
      onReturn={vi.fn()}
      actions={<Actions />}
      {...overrides}
    />
  )
}

beforeEach(() => {
  mocks.autoClose.state = null
  mocks.autoClose.nowMs = Date.parse('2026-12-16T12:00:18.000Z')
  mocks.autoClose.keepOpen = vi.fn()
  mocks.openBotHomeTab.mockClear()
  mocks.openBotHomePanelFromSidebar.mockClear()
  mocks.openBotDispatchItemDetail.mockClear()
  setBotSubsessionReturnOrigin(null)
})

afterEach(() => {
  cleanup()
  setBotSubsessionReturnOrigin(null)
})

describe('BotSubsessionUnifiedHeader', () => {
  it('renders one in-flow 40px header with navigation, hint, lifecycle pill and actions', async () => {
    const { container } = renderView()
    const header = container.querySelector<HTMLElement>('[data-bot-subsession-header]')!
    expect(header).not.toBeNull()
    expect(header.className).toContain('h-10')
    expect(header.className).toContain('shrink-0')
    expect(header.className).toContain('bg-subsession-header-background')
    expect(header.className).toContain('border-subsession-header-border')
    expect(header.className).not.toContain('gradient')
    expect(header.className).not.toContain('callout-note')
    expect(header.className).not.toMatch(/\b(absolute|fixed|sticky)\b/)
    expect(header.className).not.toContain('text-[')
    expect(container.querySelectorAll('[data-bot-subsession-header]')).toHaveLength(1)
    expect(container.querySelector('[data-bot-subsession-return-bar]')).toBeNull()
    expect(container.querySelector('.pane-top-banner')).toBeNull()

    const back = container.querySelector<HTMLButtonElement>('[data-bot-subsession-return-button]')!
    expect(back.getAttribute('aria-label')).toBe('Back to Rust 迁移 home chat')
    expect(back.textContent).toBe('Back')
    expect(back.title).toBe('Back to Rust 迁移')
    expect(back.className).toContain('shrink-0')
    expect(back.className).toContain('whitespace-nowrap')
    expect(back.querySelector('.truncate')).toBeNull()
    expect(back.classList.contains('border')).toBe(false)
    expect(back.className).toContain('focus-visible:ring-ring')
    expect(back.className).not.toContain('/40')
    expect(back.className).not.toContain('text-[')
    const hint = container.querySelector<HTMLElement>('[data-bot-subsession-hint]')!
    expect(hint.textContent).toBe('修复四项桌面 UI 细节')
    expect(hint.title).toBe('修复四项桌面 UI 细节')
    expect(hint.className).toContain('text-xs')
    expect(hint.className).not.toContain('text-[')
    const pill = container.querySelector<HTMLElement>('[data-bot-subsession-lifecycle]')!
    expect(pill.getAttribute('data-bot-subsession-lifecycle')).toBe('closing')
    expect(pill.className).toContain('bg-subsession-pill-background')
    expect(pill.className).toContain('border-subsession-pill-border')
    expect(pill.className).toContain('text-subsession-pill-foreground')
    expect(pill.className).not.toContain('status-warning')
    expect(pill.className).toContain('text-2xs')
    expect(pill.className).not.toContain('text-[')
    expect(pill.textContent).toContain('1:42')
    const closingDot = pill.querySelector<HTMLElement>('[data-bot-subsession-status-dot]')!
    expect(closingDot.getAttribute('data-bot-subsession-status-dot')).toBe('closing')
    expect(closingDot.className).toContain('size-1.5')
    expect(closingDot.className).toContain('bg-subsession-status-closing')
    expect(closingDot.className).not.toContain('animate-pulse')
    expect(pill.querySelector('svg')).toBeNull()
    const keepButton = screen.getByRole('button', { name: 'Keep open' })
    expect(keepButton.className).toContain('text-subsession-pill-action-foreground')
    expect(keepButton.className).toContain('focus-visible:ring-ring')
    expect(keepButton.className).not.toContain('/40')
    expect(keepButton.className).not.toContain('text-[')
    expect(container.querySelectorAll('[data-bot-subsession-separator]')).toHaveLength(1)
    expect(container.querySelectorAll('[data-bot-subsession-actions] button')).toHaveLength(1)
    expect(container.querySelector('[data-bot-subsession-more]')).not.toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'More actions' }))
    expect(await screen.findByTestId('pane-actions')).toBeTruthy()
    expect(document.querySelectorAll('[data-bot-subsession-actions-menu] button')).toHaveLength(5)
  })

  it('switches from the running breath dot and keep-open action to the kept pill', () => {
    const onKeepOpen = vi.fn()
    const { container, rerender } = renderView({
      state: { kept: false, closesAt: null },
      onKeepOpen
    })
    const running = container.querySelector<HTMLElement>('[data-bot-subsession-lifecycle]')!
    expect(running.getAttribute('data-bot-subsession-lifecycle')).toBe('running')
    expect(running.className).toContain('bg-subsession-pill-background')
    expect(running.className).not.toContain('status-success')
    const runningDot = running.querySelector<HTMLElement>('[data-bot-subsession-status-dot]')!
    expect(runningDot.getAttribute('data-bot-subsession-status-dot')).toBe('running')
    expect(runningDot.className).toContain('size-1.5')
    expect(runningDot.className).toContain('bg-subsession-status-running')
    expect(runningDot.className).toContain('animate-pulse')
    expect(running.querySelector('svg')).toBeNull()
    const keepButton = screen.getByRole('button', { name: 'Keep open' })
    expect(keepButton.className).toContain('focus-visible:ring-ring')
    expect(keepButton.className).not.toContain('/40')
    fireEvent.click(keepButton)
    expect(onKeepOpen).toHaveBeenCalledTimes(1)

    rerender(
      <BotSubsessionUnifiedHeaderView
        bot={BOT}
        origin={null}
        state={{ kept: true }}
        nowMs={0}
        onKeepOpen={onKeepOpen}
        onReturn={vi.fn()}
        actions={<Actions />}
      />
    )
    const kept = container.querySelector<HTMLElement>('[data-bot-subsession-lifecycle]')!
    expect(kept.getAttribute('data-bot-subsession-lifecycle')).toBe('kept')
    expect(kept.className).toContain('bg-subsession-pill-background')
    expect(kept.className).toContain('border-subsession-pill-border')
    expect(kept.className).toContain('text-subsession-pill-foreground')
    expect(kept.className).not.toContain('callout-important')
    expect(kept.className).not.toContain('text-chat-thinking-deepseek')
    const keptDot = kept.querySelector<HTMLElement>('[data-bot-subsession-status-dot]')!
    expect(keptDot.getAttribute('data-bot-subsession-status-dot')).toBe('kept')
    expect(keptDot.className).toContain('size-1.5')
    expect(keptDot.className).toContain('bg-subsession-status-kept')
    expect(kept.querySelector('svg')).toBeNull()
    expect(kept.textContent).toBe('Kept open')
    expect(screen.queryByRole('button', { name: 'Keep open' })).toBeNull()
    expect(container.querySelector('[data-bot-subsession-hint]')).toBeNull()
  })

  it('returns to the bot home chat, clears the return origin, keeps open and opens item details', () => {
    setBotSubsessionReturnOrigin(ORIGIN)
    mocks.autoClose.state = { kept: false, closesAt: null }
    function OriginProbe(): React.JSX.Element {
      const origin = useBotSubsessionReturnOrigin(ORIGIN.subsessionWorktreeId)
      return <span data-testid="origin">{origin?.title ?? 'cleared'}</span>
    }
    const { container } = render(
      <>
        <BotSubsessionUnifiedHeader
          bot={BOT}
          worktreeId={ORIGIN.subsessionWorktreeId}
          pane={PANE}
          actions={<Actions />}
        />
        <OriginProbe />
      </>
    )
    expect(screen.getByTestId('origin').textContent).toBe(ORIGIN.title)
    fireEvent.click(screen.getByRole('button', { name: 'Keep open' }))
    expect(mocks.autoClose.keepOpen).toHaveBeenCalledTimes(1)

    fireEvent.click(screen.getByRole('button', { name: 'More actions' }))
    const detail = document.querySelector<HTMLButtonElement>('[data-bot-subsession-detail]')!
    expect(detail.className).toContain('focus-visible:ring-ring')
    expect(detail.className).not.toContain('/40')
    expect(detail.getAttribute('aria-label')).toBe('Item details')
    fireEvent.click(detail)
    expect(mocks.openBotHomeTab).toHaveBeenCalledWith(BOT)
    expect(mocks.openBotHomePanelFromSidebar).toHaveBeenCalledWith(BOT, expect.any(Function))
    expect(mocks.openBotDispatchItemDetail).toHaveBeenCalledWith(BOT, ORIGIN.itemUid)
    expect(screen.getByTestId('origin').textContent).toBe('cleared')

    setBotSubsessionReturnOrigin(ORIGIN)
    fireEvent.click(
      container.querySelector<HTMLButtonElement>('[data-bot-subsession-return-button]')!
    )
    expect(mocks.openBotHomeTab).toHaveBeenCalledTimes(2)
    expect(mocks.openBotHomePanelFromSidebar).toHaveBeenCalledTimes(2)
  })

  it('hides the separator with the lifecycle pill when state is null', () => {
    const { container } = renderView({ state: null })
    expect(container.querySelector('[data-bot-subsession-lifecycle]')).toBeNull()
    expect(container.querySelector('[data-bot-subsession-separator]')).toBeNull()
    expect(container.querySelectorAll('[data-bot-subsession-actions] button')).toHaveLength(1)
    expect(container.querySelector('[data-bot-subsession-more]')).not.toBeNull()
  })

  it('suppresses the legacy auto-close banner and return bar only for subsessions', () => {
    mocks.autoClose.state = { kept: false, closesAt: null }
    const subsession = render(<BotStageTopChrome subsessionBot={BOT} pageBot={null} pane={PANE} />)
    expect(subsession.container.firstChild).toBeNull()
    expect(subsession.container.querySelector('.pane-top-banner')).toBeNull()
    expect(subsession.container.querySelector('[data-bot-subsession-return-bar]')).toBeNull()

    const ordinary = render(<BotStageTopChrome subsessionBot={null} pageBot={null} pane={PANE} />)
    expect(ordinary.container.querySelector('[data-tone="quiet"]')).not.toBeNull()
    expect(ordinary.container.querySelector('[data-bot-subsession-return-bar]')).toBeNull()
  })

  it('keeps the ordinary chat pane toolbar unchanged and swaps it only for a subsession', async () => {
    const common = {
      tabId: 'tab-1',
      worktreeId: 'wt-1',
      groupId: 'grp-1',
      nativeChat: { sessionId: 'session-1', agent: 'claude' },
      focused: true,
      colorScheme: 'light' as const
    }
    const ordinary = render(
      <TooltipProvider>
        <NativeChatPaneHeader {...common} />
      </TooltipProvider>
    )
    expect(ordinary.container.querySelector('.pane-title-bar')).not.toBeNull()
    expect(ordinary.container.querySelector('[data-bot-subsession-header]')).toBeNull()
    expect(screen.getByRole('button', { name: /Split Right/ })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Chat settings' })).toBeTruthy()
    cleanup()

    setBotSubsessionReturnOrigin({ ...ORIGIN, subsessionWorktreeId: 'wt-1' })
    const subsession = render(
      <TooltipProvider>
        <NativeChatPaneHeader {...common} subsession={{ bot: BOT, target: PANE.target }} />
      </TooltipProvider>
    )
    expect(subsession.container.querySelector('.pane-title-bar')).toBeNull()
    expect(subsession.container.querySelectorAll('[data-bot-subsession-header]')).toHaveLength(1)
    expect(subsession.container.querySelector('[data-bot-subsession-hint]')?.textContent).toBe(
      '修复四项桌面 UI 细节'
    )
    expect(
      subsession.container.querySelectorAll('[data-bot-subsession-actions] button')
    ).toHaveLength(1)
    fireEvent.click(screen.getByRole('button', { name: 'More actions' }))
    expect(await screen.findByRole('button', { name: 'Chat settings' })).toBeTruthy()
    cleanup()

    const compact = render(
      <TooltipProvider>
        <WorkspaceBarSlot groupId={common.groupId} slot="crumb" />
        <WorkspaceBarSlot groupId={common.groupId} slot="status" />
        <NativeChatPaneHeader {...common} subsession={{ bot: BOT, target: PANE.target }} />
      </TooltipProvider>
    )
    expect(compact.container.querySelector('[data-bot-subsession-header]')).toBeNull()
    const back = compact.container.querySelector(
      '[data-workspace-bar-slot="crumb"] [data-bot-subsession-return-button]'
    )
    expect(back?.textContent).toBe(BOT.name)
  })
})
