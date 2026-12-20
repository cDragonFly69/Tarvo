import { useTranslate } from '@/i18n/use-translate'
import { DndContext } from '@dnd-kit/core'
import { MessageSquare, X } from 'lucide-react'
import { defineFixture } from './component-fixture'
import { stubBots } from './fixture-bots'
import { setBotHostListing } from '@/lib/bot-catalog-snapshot'
import TabBar from '@/components/tab-bar/TabBar'
import { NativeChatPaneHeader } from '@/components/native-chat/pane/actions/NativeChatPaneHeader'
import { BotInlineDispatchesBar } from '@/components/bots/dispatches/BotInlineDispatchesBar'
import {
  AGENTS,
  BOT,
  EFFORTS,
  GROUP_ID,
  HOME_KEY,
  MODELS,
  STORE,
  homeTab,
  sideTab
} from './code-conversation-panel-fixture-data'

const setup = (): void => {
  setBotHostListing({ hosts: [{ hostId: 'local', state: 'live' }], updateNeeded: [] })
  stubBots([BOT], undefined, {
    results: { 'bots.items.owner.list': { items: [], counts: {}, seenEventId: 'e0' } }
  })
  Reflect.set(window.api, 'ccSwitch', {
    selection: async (sessionId: string) => {
      const match = /session-(\d+)/.exec(sessionId)
      const index = Number(match?.[1] ?? 0)
      const agent = AGENTS[index % AGENTS.length]
      const model = MODELS[index % MODELS.length]
      const effort = EFFORTS[index % EFFORTS.length]
      return {
        route: { app: agent, providerId: `provider-${index % 3}`, model, effort },
        effectiveRoute: {
          providerId: `provider-${index % 3}`,
          providerLabel: ['xsj-1000', 'kernex', 'cc-switch'][index % 3],
          modelId: model,
          effort
        },
        canChange: false
      }
    },
    accounts: async () => [],
    list: async () => []
  })
}

const noop = (): void => {}
const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 90))

function rectsOverlap(a: DOMRect, b: DOMRect): boolean {
  return (
    a.left < b.right - 0.5 &&
    b.left < a.right - 0.5 &&
    a.top < b.bottom - 0.5 &&
    b.top < a.bottom - 0.5
  )
}

function assertNoLayoutDefects(frame: HTMLElement, panelWidth: number): void {
  const panel = frame.querySelector<HTMLElement>('[data-code-conversations]')!
  const panelHeader = panel.querySelector<HTMLElement>('[data-code-conversations-header]')!
  const header = panel.querySelector<HTMLElement>('.pane-title-bar')!
  const banner = panel.querySelector<HTMLElement>('[data-bot-home-banner]')!
  const trigger = panel.querySelector<HTMLElement>('[data-bot-home-banner-trigger]')!
  const actions = panel.querySelector<HTMLElement>('.pane-title-actions')!
  const panelRect = panel.getBoundingClientRect()
  const panelHeaderRect = panelHeader.getBoundingClientRect()
  const headerRect = header.getBoundingClientRect()
  const bannerRect = banner.getBoundingClientRect()
  const triggerRect = trigger.getBoundingClientRect()
  const actionsRect = actions.getBoundingClientRect()
  if (Math.round(panelHeaderRect.height) !== 32 || Math.round(headerRect.height) !== 40) {
    throw new Error(
      `Panel ${panelWidth}: unexpected header heights (${panelHeaderRect.height}, ${headerRect.height}).`
    )
  }
  if (bannerRect.width < 20 || triggerRect.width < 20) {
    throw new Error(`Panel ${panelWidth}: bot identity collapsed (${bannerRect.width}px)`)
  }
  if (rectsOverlap(bannerRect, actionsRect) || rectsOverlap(triggerRect, actionsRect)) {
    throw new Error(
      `Panel ${panelWidth}: bot banner overlaps actions (${JSON.stringify({ bannerRect, actionsRect })}).`
    )
  }
  for (const [name, rect] of [
    ['banner', bannerRect],
    ['actions', actionsRect]
  ] as const) {
    if (rect.left < headerRect.left - 0.5 || rect.right > headerRect.right + 0.5) {
      throw new Error(`Panel ${panelWidth}: ${name} escapes header horizontally.`)
    }
    if (rect.top < headerRect.top - 0.5 || rect.bottom > headerRect.bottom + 0.5) {
      throw new Error(
        `Panel ${panelWidth}: ${name} escapes header vertically (${JSON.stringify({ rect, headerRect })}).`
      )
    }
  }
  if (actionsRect.right > panelRect.right + 0.5 || bannerRect.left < panelRect.left - 0.5) {
    throw new Error(`Panel ${panelWidth}: header content escapes panel.`)
  }
  for (const selector of [
    '[data-code-conversations]',
    '[data-code-conversations-header]',
    '.pane-title-bar',
    '[data-bot-inline-dispatches]',
    '[data-tab-group-strip-id]'
  ]) {
    const element = panel.matches(selector) ? panel : panel.querySelector<HTMLElement>(selector)
    if (element && element.scrollWidth > element.clientWidth + 1) {
      throw new Error(
        `Panel ${panelWidth}: ${selector} overflows horizontally (${element.scrollWidth} > ${element.clientWidth}).`
      )
    }
  }
  const rows = [...panel.querySelectorAll<HTMLElement>('[data-bot-inline-dispatch-row]')]
  if (rows.length === 0) {
    throw new Error(`Panel ${panelWidth}: dispatch rows missing after expand.`)
  }
  const firstTitle =
    rows[0]!.querySelector<HTMLElement>('[data-bot-inline-dispatch-title]')?.textContent ?? ''
  if (firstTitle.includes('You are working inside Tavro')) {
    throw new Error(`Panel ${panelWidth}: raw dispatch preamble leaked into title (${firstTitle}).`)
  }
  if (rows.some((row) => row.textContent?.includes('查看子会话'))) {
    throw new Error(`Panel ${panelWidth}: noisy 查看子会话 text still rendered.`)
  }
  const rowRects = rows.slice(0, 3).map((row) => row.getBoundingClientRect())
  for (let i = 0; i < rowRects.length; i += 1) {
    for (let j = i + 1; j < rowRects.length; j += 1) {
      if (rectsOverlap(rowRects[i]!, rowRects[j]!)) {
        throw new Error(`Panel ${panelWidth}: dispatch rows overlap.`)
      }
    }
  }
  const list = panel.querySelector<HTMLElement>('[data-bot-inline-dispatches-list]')!
  if (list.scrollHeight <= list.clientHeight) {
    throw new Error(`Panel ${panelWidth}: expanded dispatch list is not height-capped.`)
  }
  const transcript = panel.querySelector<HTMLElement>('[data-fixture-transcript]')!
  if (transcript.clientHeight < 160) {
    throw new Error(
      `Panel ${panelWidth}: main chat area too short (${transcript.clientHeight}px) with list expanded.`
    )
  }
  frame.dataset.fixtureMeasurement = JSON.stringify({
    panelWidth,
    bannerWidth: Math.round(bannerRect.width),
    actionsWidth: Math.round(actionsRect.width),
    headerHeight: Math.round(headerRect.height),
    listHeight: Math.round(list.clientHeight),
    listScrollHeight: Math.round(list.scrollHeight),
    transcriptHeight: Math.round(transcript.clientHeight),
    firstTitle
  })
}

function panelScene(panelWidth: number) {
  function Scene(): React.JSX.Element {
    const t = useTranslate()
    return (
      <div
        data-code-conversations=""
        className="flex flex-col overflow-hidden rounded-lg border border-border bg-editor-surface"
        style={{ width: panelWidth, height: 620 }}
      >
        <div
          data-code-conversations-header=""
          className="flex h-8 shrink-0 items-center gap-1.5 border-b border-border/60 px-2.5"
        >
          <MessageSquare className="size-3.5 shrink-0 text-muted-foreground" />
          <span className="min-w-0 flex-1 truncate text-xs font-medium text-foreground">
            {t('conversationPanel.title', 'Agent conversations')}
          </span>
          <button
            type="button"
            aria-label={t('conversationPanel.hide', 'Hide conversations')}
            className="flex size-6 items-center justify-center rounded-md text-muted-foreground hover:bg-accent"
          >
            <X className="size-3.5" />
          </button>
        </div>
        <div
          data-tab-group-strip-id={GROUP_ID}
          className="h-(--workspace-tab-row-height) shrink-0 border-b border-border bg-tab-bar"
        >
          <div className="flex h-full items-stretch pr-1">
            <div className="@container/tab-strip group/tab-strip-row flex min-w-0 flex-1 items-stretch">
              <div className="h-full min-w-10 flex-1">
                <DndContext>
                  <TabBar
                    tabs={[]}
                    agentSessionTabs={[homeTab, sideTab]}
                    tabBarOrder={[homeTab.id, sideTab.id]}
                    activeTabId={homeTab.id}
                    activeTabType="agent-session"
                    worktreeId={HOME_KEY}
                    groupId={GROUP_ID}
                    expandedPaneByTabId={{}}
                    showAgentLaunchItems={false}
                    onActivate={noop}
                    onActivateAgentSession={noop}
                    onClose={noop}
                    onCloseOthers={noop}
                    onCloseToRight={noop}
                    onCloseToLeft={noop}
                    onNewTerminalTab={noop}
                    onNewBrowserTab={noop}
                    onSetCustomTitle={noop}
                    onSetTabColor={noop}
                    onTogglePaneExpand={noop}
                  />
                </DndContext>
              </div>
              <div
                data-tab-strip-quick-commands=""
                className="flex items-center pr-1"
                aria-hidden="true"
              >
                <span className="block h-6 w-12 rounded-md bg-muted" />
              </div>
            </div>
          </div>
        </div>
        <div
          data-tab-group-body-id={GROUP_ID}
          className="relative flex min-h-0 flex-1 flex-col overflow-hidden"
        >
          <div className="native-chat-appearance relative flex min-h-0 flex-1 flex-col bg-chat-canvas [container-type:size]">
            <NativeChatPaneHeader
              tabId={homeTab.id}
              worktreeId={HOME_KEY}
              groupId={GROUP_ID}
              nativeChat={{ sessionId: homeTab.entityId, agent: 'codex' }}
              focused
              colorScheme={undefined}
            />
            <BotInlineDispatchesBar bot={BOT} />
            <div
              data-fixture-transcript=""
              className="scrollbar-sleek min-h-0 flex-1 space-y-2 overflow-y-auto px-3 py-3 text-xs text-chat-foreground"
            >
              <p className="rounded-lg border border-border/60 bg-muted/30 px-2.5 py-2">
                {t('conversationPanel.sample', 'Main chat stays readable in a narrow panel.')}
              </p>
              <p className="text-muted-foreground">
                {t('conversationPanel.dispatches', '24 sub-sessions dispatched.')}
              </p>
            </div>
            <div className="shrink-0 border-t border-border/60 px-3 py-2 text-xs text-muted-foreground">
              {t('conversationPanel.message', 'Message {{bot}}…', { bot: BOT.name })}
            </div>
          </div>
        </div>
      </div>
    )
  }
  return Scene
}

export function widthFixture(panelWidth: number) {
  return defineFixture({
    width: panelWidth + 32,
    store: STORE,
    setup,
    render: () => {
      const Scene = panelScene(panelWidth)
      return <Scene />
    },
    interact: async (frame) => {
      await settle()
      frame.querySelector<HTMLButtonElement>('[data-bot-inline-dispatches-toggle]')?.click()
      await settle()
      assertNoLayoutDefects(frame, panelWidth)
    }
  })
}
