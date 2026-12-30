import { useRef, useState } from 'react'
import { ArrowUpRight, ChevronLeft, ChevronRight, ChevronUp, X } from 'lucide-react'
import { AgentTypeIcon } from '@/components/agent/icons/agent-type-icon'
import { BotAvatar } from '@/components/bots/BotAvatar'
import { useBotForWorkspace } from '@/components/bots/bot-workspace'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/class-names'
import { useTranslate } from '@/i18n/use-translate'
import { activateAiVaultStructuredSession } from '@/lib/agent-session/open/activate-ai-vault-structured-session'
import { useAppStore } from '@/store/index'
import { selectWaitingChats, type WaitingChat } from './waiting-chats'
import { ApprovalCardLayer } from './ApprovalCardLayer'
import { WaitingChatRequest } from './WaitingChatRequest'

const MAX_FACES = 3

function WaitingChatFace({ chat }: { chat: WaitingChat }): React.JSX.Element {
  const bot = useBotForWorkspace(chat.worktreeId, chat.hostId)
  return bot ? (
    <BotAvatar bot={bot} className="size-5 shrink-0 rounded-md" />
  ) : (
    <span className="grid size-5 shrink-0 place-items-center rounded-md bg-background">
      <AgentTypeIcon agentType={chat.agentType} size={13} />
    </span>
  )
}

/**
 * Every chat waiting on the user, answerable from the sidebar's foot: a new request opens its card by
 * itself, and folding the card leaves this one-line bar until nothing waits.
 */
export function SidebarApprovalBar(): React.JSX.Element | null {
  const t = useTranslate()
  const chats = useAppStore(selectWaitingChats)
  const [foldedKeys, setFoldedKeys] = useState<ReadonlySet<string>>(new Set())
  const barRef = useRef<HTMLButtonElement>(null)
  const [opened, setOpened] = useState(false)
  const [selected, setSelected] = useState<string | null>(null)
  const keyOf = (chat: WaitingChat): string => `${chat.sessionId}:${chat.since}`

  const chosen = chats.findIndex((chat) => chat.sessionId === selected)
  const index = chosen === -1 ? 0 : chosen
  const chat = chats[index]
  if (!chat) {
    return null
  }
  const open = opened || chats.some((item) => !foldedKeys.has(keyOf(item)))
  const fold = (): void => {
    setFoldedKeys(new Set(chats.map(keyOf)))
    setOpened(false)
  }
  const step = (delta: number): void =>
    setSelected(chats[(index + delta + chats.length) % chats.length]!.sessionId)
  const openChat = (): void => {
    fold()
    void activateAiVaultStructuredSession({
      structuredSession: { sessionId: chat.sessionId, workspaceId: chat.worktreeId }
    })
  }
  const foldLabel = t('sidebar.approvals.fold', 'Fold')
  const openLabel = t('sidebar.approvals.openChat', 'Open chat')

  return (
    <>
      <button
        ref={barRef}
        type="button"
        data-sidebar-approval-bar=""
        aria-expanded={open}
        onClick={() => (open ? fold() : setOpened(true))}
        className="my-1.5 flex h-9 w-full min-w-0 items-center gap-2 rounded-lg bg-agent-question/10 px-2.5 text-left text-[13px] font-medium transition-colors hover:bg-agent-question/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <span className="flex shrink-0 items-center -space-x-1.5">
          {chats.slice(0, MAX_FACES).map((item) => (
            <WaitingChatFace key={item.sessionId} chat={item} />
          ))}
        </span>
        <span className="min-w-0 flex-1 truncate">
          {t('sidebar.approvals.bar', '{{count}} requests need you', {
            count: chats.length,
            defaultValue_one: '{{count}} request needs you'
          })}
        </span>
        <ChevronUp
          aria-hidden
          className={cn(
            'size-3.5 shrink-0 text-muted-foreground transition-transform motion-reduce:transition-none',
            open && 'rotate-180'
          )}
        />
      </button>
      {open ? (
        <ApprovalCardLayer anchor={barRef} label={chat.title} onEscape={fold}>
          <div className="flex shrink-0 items-center gap-2 border-b border-border py-1.5 pr-1.5 pl-3">
            <WaitingChatFace chat={chat} />
            <span className="min-w-0 flex-1 truncate text-[13px] font-medium" title={chat.title}>
              {chat.title || t('bots.chats.untitled', 'New chat')}
            </span>
            {chats.length > 1 ? (
              <span className="flex shrink-0 items-center text-xs text-muted-foreground tabular-nums">
                <Button
                  type="button"
                  size="icon-xs"
                  variant="ghost"
                  aria-label={t('sidebar.approvals.previous', 'Previous request')}
                  onClick={() => step(-1)}
                >
                  <ChevronLeft className="size-3.5" aria-hidden />
                </Button>
                {index + 1}/{chats.length}
                <Button
                  type="button"
                  size="icon-xs"
                  variant="ghost"
                  aria-label={t('sidebar.approvals.next', 'Next request')}
                  onClick={() => step(1)}
                >
                  <ChevronRight className="size-3.5" aria-hidden />
                </Button>
              </span>
            ) : null}
            <Button
              type="button"
              size="icon-xs"
              variant="ghost"
              aria-label={openLabel}
              title={openLabel}
              onClick={openChat}
            >
              <ArrowUpRight className="size-3.5" aria-hidden />
            </Button>
            <Button
              type="button"
              size="icon-xs"
              variant="ghost"
              aria-label={foldLabel}
              title={foldLabel}
              onClick={fold}
            >
              <X className="size-3.5" aria-hidden />
            </Button>
          </div>
          <div className="scrollbar-sleek min-h-0 overflow-y-auto">
            <WaitingChatRequest
              key={chat.sessionId}
              chat={chat}
              onOpen={openChat}
              onCollapse={fold}
            />
          </div>
        </ApprovalCardLayer>
      ) : null}
    </>
  )
}
