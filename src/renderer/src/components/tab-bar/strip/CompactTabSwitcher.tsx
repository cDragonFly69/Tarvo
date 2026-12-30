import { useRef, useState } from 'react'
import {
  ChevronDown,
  File,
  Globe,
  Laptop,
  MessagesSquare,
  Pin,
  Plus,
  Smartphone,
  X
} from 'lucide-react'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { useTranslate } from '@/i18n/use-translate'
import { useAppStore } from '@/store'
import {
  terminalTabHasUnreadActivity,
  isTerminalTabActivityLive
} from '../terminal-tabs/terminal-tab-activity-status'
import { useTabAgent } from '@/lib/agent-session/tab-identity/use-tab-agent'
import { useStructuredChatTabNaming } from '@/runtime/native-chat/naming/structured-conversation-name'
import { agentTypeToIconAgent } from '../../../../../shared/agent-status/presentation/agent-type-icon-agent'
import { structuredAgentSessionAddressTabId } from '../../../../../shared/agent-session/view/structured-agent-session-projection'
import { getTabDragLabel, type TabBarItem } from '../model/tab-bar-item-model'
import type { TabBarItemActions } from '../model/use-tab-bar-item-actions'
import {
  TerminalTabLeadingIcon,
  TerminalTabTrailingStatus
} from '../terminal-tabs/TerminalTabLeadingIcon'
import { useTerminalTabActivity } from '../terminal-tabs/use-terminal-tab-activity'
import ClientHostedBrowserTabRows from '../browser-tabs/ClientHostedBrowserTabRows'
import { getClientHostedBrowserRowLabel } from '../browser-tabs/client-hosted-browser-row-label'
import { BotAvatar } from '../../bots/BotAvatar'
import { useBotForWorkspace } from '../../bots/bot-workspace'
import { isHostedBotChatTab } from '../../../../../shared/bots/bot-home-tab'
import type { Bot } from '../../../../../shared/bot-types'
import type { RenderedTabStrip } from './rendered-tab-strip'

type Props = {
  strip: RenderedTabStrip
  activeId: string | null
  hostedId: string | null
  actions: TabBarItemActions
  generated: boolean
  worktreeId: string
  groupId: string
  groupActiveTabId: string | null
  onCreate: () => void
  /** The bot whose switcher already titles this bar: its Home needs no second name. */
  home: Bot | null
}

function TerminalIcon({ tab }: { tab: Extract<TabBarItem, { type: 'terminal' }>['data'] }) {
  const agent = useTabAgent(tab)
  return <TerminalTabLeadingIcon agent={agent} shell={tab.shellOverride} isActive />
}

function TabIcon({ item }: { item: TabBarItem }) {
  if (item.type === 'terminal') {
    return <TerminalIcon tab={item.data} />
  }
  if (item.type === 'agent-session') {
    return (
      <TerminalTabLeadingIcon
        agent={agentTypeToIconAgent(item.data.agentSessionAgent)}
        shell={undefined}
        isActive
      />
    )
  }
  const Icon = { editor: File, browser: Globe, simulator: Smartphone, room: MessagesSquare }[
    item.type
  ]
  return <Icon className="mr-1.5 size-4 shrink-0 text-muted-foreground" />
}

function Activity({ item, title }: { item: TabBarItem; title: string }) {
  const id =
    item.type === 'agent-session'
      ? structuredAgentSessionAddressTabId(item.id, item.data.entityId)
      : item.id
  const unread = useAppStore((s) =>
    terminalTabHasUnreadActivity({
      terminalTabId: item.id,
      completionTabId: id,
      unreadTerminalTabs: s.unreadTerminalTabs,
      unreadAgentCompletionPanes: s.unreadAgentCompletionPanes
    })
  )
  const { activityStatus, programProgress } = useTerminalTabActivity({
    id,
    title,
    launchAgent: item.type === 'terminal' ? item.data.launchAgent : undefined
  })
  return (
    <TerminalTabTrailingStatus
      activityStatus={activityStatus}
      showUnreadActivity={unread && !isTerminalTabActivityLive(activityStatus)}
      progress={programProgress}
    />
  )
}

function TabLabel({
  item,
  generated,
  full
}: {
  item: TabBarItem
  generated: boolean
  full?: boolean
}) {
  const t = useTranslate()
  const { name } = useStructuredChatTabNaming(item.type === 'agent-session' ? item.data : undefined)
  const title = getTabDragLabel(item, generated, name, t)
  const bot = useBotForWorkspace(item.type === 'agent-session' ? item.data.worktreeId : null)
  if (item.type === 'agent-session' && bot && isHostedBotChatTab(item.data, bot)) {
    return (
      <>
        <BotAvatar bot={bot} className="mr-1.5 size-5 shrink-0 rounded-md text-3xs" />
        <span className={full ? 'min-w-0 flex-1 wrap-anywhere' : 'truncate'}>{bot.name}</span>
      </>
    )
  }
  return (
    <>
      <TabIcon item={item} />
      <span className={full ? 'min-w-0 flex-1 wrap-anywhere' : 'truncate'} title={title}>
        {title}
      </span>
      {item.isPinned && <Pin className="ml-1 size-3 shrink-0" />}
      {(item.type === 'terminal' || item.type === 'agent-session') && (
        <span className="ml-1 inline-flex shrink-0">
          <Activity item={item} title={title} />
        </span>
      )}
    </>
  )
}

function tabHandlers(item: TabBarItem, actions: TabBarItemActions) {
  switch (item.type) {
    case 'browser':
      return { activate: actions.activateBrowserTab, close: actions.closeBrowserTab }
    case 'editor':
    case 'simulator':
      return { activate: actions.activateFile, close: actions.closeFile }
    case 'terminal':
      return { activate: actions.activateTerminal, close: actions.close }
    case 'agent-session':
    case 'room':
      return { activate: actions.activateAgentSession, close: actions.close }
  }
}

export function CompactTabSwitcher({
  strip,
  activeId,
  hostedId,
  actions,
  generated,
  onCreate,
  home,
  ...group
}: Props) {
  const t = useTranslate()
  const createAfterClose = useRef(false)
  const [open, setOpen] = useState(false)
  const { orderedItems, clientHostedBrowserRows } = strip
  const hosted = clientHostedBrowserRows.find((r) => r.browserPageId === hostedId)
  const active = orderedItems.find((i) => i.id === activeId)
  const label = t('workspaceBar.switch', 'Switch tabs')
  const close = t('workspaceBar.close', 'Close tab')
  const onHome =
    !hosted &&
    home !== null &&
    active?.type === 'agent-session' &&
    isHostedBotChatTab(active.data, home)
  if (onHome && orderedItems.length === 1 && clientHostedBrowserRows.length === 0) {
    return null
  }
  const trigger = (
    <>
      {onHome ? (
        <span className="truncate font-normal text-muted-foreground">
          {t('workspaceBar.openTabs', '{{count}} tabs', {
            count: orderedItems.length + clientHostedBrowserRows.length,
            defaultValue_one: '{{count}} tab'
          })}
        </span>
      ) : hosted ? (
        <>
          <Laptop className="mr-1.5 size-4" />
          <span className="truncate">{getClientHostedBrowserRowLabel(hosted, t)}</span>
        </>
      ) : active ? (
        <TabLabel item={active} generated={generated} />
      ) : (
        label
      )}
    </>
  )
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          title={label}
          className="my-auto ml-1 flex h-7 min-w-0 overflow-hidden items-center rounded-md px-2 text-[13px] font-medium hover:bg-accent"
          style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
        >
          {trigger}
          <ChevronDown className="ml-1.5 size-3.5 shrink-0 text-muted-foreground" />
        </button>
      </PopoverTrigger>
      <PopoverContent
        tone="menu"
        onCloseAutoFocus={(event) => {
          if (createAfterClose.current) {
            event.preventDefault()
            createAfterClose.current = false
            onCreate()
          }
        }}
        align="start"
        aria-label={label}
        className="w-80 max-w-[calc(100vw-1rem)]"
      >
        <div className="flex items-center justify-between px-2 py-1 text-xs font-medium text-muted-foreground">
          {label}
          <button
            type="button"
            className="grid size-6 place-items-center rounded hover:bg-accent"
            aria-label={t('workspaceBar.dismiss', 'Close switcher')}
            onClick={() => setOpen(false)}
          >
            <X className="size-3.5" />
          </button>
        </div>
        <div className="scrollbar-sleek max-h-[50vh] overflow-y-auto text-[13px]">
          {orderedItems.map((item) => {
            const { activate, close: remove } = tabHandlers(item, actions)
            const current = !hosted && active === item
            return (
              <div
                key={item.unifiedTabId}
                className="flex items-center rounded-md pr-1 hover:bg-accent aria-current:bg-accent"
                aria-current={current}
              >
                <button
                  type="button"
                  className="flex min-h-8 min-w-0 flex-1 items-center px-2 py-1 text-left"
                  onClick={() => {
                    setOpen(false)
                    activate(item.id)
                  }}
                >
                  <TabLabel full item={item} generated={generated} />
                </button>
                {!strip.pinnedSortableIds.includes(item.id) && (
                  <button
                    type="button"
                    title={close}
                    aria-label={close}
                    className="grid size-6 shrink-0 place-items-center rounded text-muted-foreground hover:bg-background hover:text-foreground"
                    onClick={() => {
                      setOpen(false)
                      remove(item.id)
                    }}
                  >
                    <X className="size-3.5" />
                  </button>
                )}
              </div>
            )
          })}
          {clientHostedBrowserRows.length > 0 && (
            <ClientHostedBrowserTabRows
              {...group}
              rows={clientHostedBrowserRows}
              includeTopTabBorder={false}
              onSelectRow={() => setOpen(false)}
            />
          )}
        </div>
        <button
          type="button"
          className="mt-1 flex h-8 w-full items-center text-[13px] gap-2 rounded-md border-t border-border/60 px-2 hover:bg-accent"
          onClick={() => {
            createAfterClose.current = true
            setOpen(false)
          }}
        >
          <Plus className="size-4" />
          {t('workspaceBar.create', 'New chat or tab')}
        </button>
      </PopoverContent>
    </Popover>
  )
}
