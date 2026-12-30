// @vitest-environment happy-dom

import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import { ConfirmationDialogProvider } from '../dismiss/confirmation/confirmation-dialog'
import { useAppStore } from '@/store'
import { getDefaultSettings } from '../../../../shared/tavro-profiles/constants'
import { installWebPreloadApi } from '@/web/web-preload-api'
import RightSidebar from '@/components/right-sidebar/RightSidebar'
import {
  botPanelPage,
  fixtureChat,
  fixtureCos,
  stubBotPanel
} from '@/component-fixtures/fixture-bot-panel'
import type { BotChatTreeWorker } from '../../../../shared/bots/bot-chat-tree'
import BotChatsPanel from './BotChatsPanel'

const ACTIVITY = {
  workers: [],
  inProgress: [],
  completed: [],
  automations: [],
  waits: [],
  upNext: { state: { running: false, seenAt: 1 }, items: [] }
}

const runningWorker: BotChatTreeWorker = {
  key: 'worker:w1',
  title: 'Fix bot chat tab crash',
  state: 'running',
  startedAt: 1_800_000_000_000,
  dispatchId: 'w1'
}

const chats = [
  fixtureChat('home', 'Home Chat', {
    origin: 'home',
    running: [runningWorker],
    runningTotal: 1
  }),
  fixtureChat('side', 'Side chat')
]

function renderErrors(spy: ReturnType<typeof vi.spyOn>): unknown[][] {
  return spy.mock.calls.filter((args) =>
    /Maximum update|Rendered|Cannot read properties|Element type is invalid|Invalid hook|render crash|ReactError/i.test(
      args.map(String).join(' ')
    )
  )
}

function seedPanel(tab: 'bot-activity' | 'bot-chats'): void {
  installWebPreloadApi()
  Reflect.set(window.api, 'ccSwitch', {
    officialModels: async () => ({ models: [], error: null, nextCheckAt: 0 })
  })
  useAppStore.setState({
    settings: { ...getDefaultSettings('/tmp'), theme: 'dark', topBarStyle: 'tabs' }
  })
  useAppStore.setState({ ...botPanelPage(true, null), rightSidebarTab: tab })
}

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('BotChatsPanel', () => {
  it('renders chats and unfolds workers without errors', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    seedPanel('bot-chats')
    stubBotPanel(ACTIVITY, fixtureCos, chats)()
    const { container } = render(
      <TooltipProvider>
        <BotChatsPanel />
      </TooltipProvider>
    )
    await waitFor(() => expect(container.textContent).toContain('Home Chat'))
    const unfold = container.querySelector<HTMLButtonElement>(
      'button[aria-label="Unfold Home Chat"]'
    )
    expect(unfold).not.toBeNull()
    await act(async () => {
      fireEvent.click(unfold!)
    })
    expect(container.textContent).toContain('Fix bot chat tab crash')
    expect(renderErrors(consoleError)).toEqual([])
  })

  it('cycles the bot sidebar through Home, Connectors, Chats, and Files without crashing', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    seedPanel('bot-activity')
    stubBotPanel(ACTIVITY, fixtureCos, chats)()
    const { container } = render(
      <TooltipProvider>
        <ConfirmationDialogProvider>
          <RightSidebar />
        </ConfirmationDialogProvider>
      </TooltipProvider>
    )
    const chatsTab = container.querySelector<HTMLButtonElement>(
      '[data-activity-item-id="bot-chats"]'
    )
    const homeTab = container.querySelector<HTMLButtonElement>(
      '[data-activity-item-id="bot-activity"]'
    )
    expect(chatsTab).not.toBeNull()
    expect(homeTab).not.toBeNull()
    await act(async () => {
      fireEvent.click(chatsTab!)
    })
    await waitFor(() =>
      expect(
        container.querySelector('input[placeholder="Search chats and workers"]')
      ).not.toBeNull()
    )
    expect(useAppStore.getState().rightSidebarTab).toBe('bot-chats')
    const connectorsTab = container.querySelector<HTMLButtonElement>(
      '[data-activity-item-id="bot-connectors"]'
    )
    expect(connectorsTab).not.toBeNull()
    await act(async () => {
      fireEvent.click(connectorsTab!)
    })

    expect(useAppStore.getState().rightSidebarTab).toBe('bot-connectors')
    const filesTab = container.querySelector<HTMLButtonElement>(
      '[data-activity-item-id="explorer"]'
    )
    expect(filesTab).not.toBeNull()
    await act(async () => {
      fireEvent.click(filesTab!)
    })
    await waitFor(() =>
      expect(container.querySelector('[data-tavro-explorer-shell]')).not.toBeNull()
    )
    expect(useAppStore.getState().rightSidebarTab).toBe('explorer')
    await act(async () => {
      fireEvent.click(homeTab!)
    })

    expect(useAppStore.getState().rightSidebarTab).toBe('bot-activity')
    expect(renderErrors(consoleError)).toEqual([])
  })
})
