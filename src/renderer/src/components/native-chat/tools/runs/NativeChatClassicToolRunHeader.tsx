import { Check, ChevronRight } from 'lucide-react'
import { cn } from '@/lib/class-names'
import {
  isToolCallBlock,
  type NativeChatBlock
} from '../../../../../../shared/native-chat/native-chat-types'
import { NativeChatToolRunIcon } from '../lines/NativeChatToolIcon'
import { NativeChatToolRunCallCounts } from './NativeChatToolRunCallCounts'
import { NativeChatBrowserRunPageButton } from './NativeChatBrowserPageButton'
import { antigravityToolCategoryColor } from '../../antigravity/AntigravityFileIcon'
import type { NativeChatToolIconName } from '../../../../../../shared/native-chat/tools/native-chat-tool-icon'

/** Classic Gemini / Antigravity tool-run header, restored from the pre-timeline presentation. */
export function NativeChatClassicToolRunHeader({
  isAntigravity,
  live,
  open,
  onToggle,
  settledHeaderIcon,
  title,
  latestCallLabel,
  failedCallCount,
  interruptedCallCount,
  runSucceeded,
  headerBlocks
}: {
  isAntigravity: boolean
  live: boolean
  open: boolean
  onToggle: () => void
  settledHeaderIcon?: NativeChatToolIconName | null
  title: string
  latestCallLabel?: string | null
  failedCallCount: number
  interruptedCallCount: number
  runSucceeded: boolean
  headerBlocks: readonly NativeChatBlock[]
}): React.JSX.Element {
  return (
    <div
      data-antigravity-tool-run={isAntigravity ? 'true' : undefined}
      className={cn(
        'flex items-start gap-1 rounded-xl transition-colors hover:bg-accent/25',
        isAntigravity
          ? 'border-transparent bg-transparent'
          : 'border border-chat-code-border bg-chat-code-surface shadow-[inset_0_1px_0_rgba(255,255,255,0.04)]'
      )}
    >
      <button
        type="button"
        onClick={onToggle}
        className={cn(
          'group/tool-run flex min-h-7 min-w-0 flex-1 flex-col gap-0.5 rounded-lg text-left text-sm leading-relaxed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
          isAntigravity ? 'px-1.5 py-1' : 'px-2.5 py-1.5'
        )}
        aria-expanded={open}
        aria-live="polite"
        data-native-chat-tool-run-header=""
        data-native-chat-tool-run-state={live ? 'live' : 'settled'}
      >
        <span className="flex w-full min-w-0 items-start gap-1.5">
          <span className="flex h-[1lh] shrink-0 items-center">
            <ChevronRight
              aria-hidden
              className={cn(
                'size-3.5 shrink-0 text-chat-foreground-faint transition-transform motion-reduce:transition-none',
                open && 'rotate-90'
              )}
            />
          </span>
          {settledHeaderIcon ? (
            <span className="flex h-[1lh] shrink-0 items-center">
              <NativeChatToolRunIcon
                iconName={settledHeaderIcon}
                className={
                  isAntigravity
                    ? antigravityToolCategoryColor(settledHeaderIcon)
                    : 'text-chat-foreground-faint'
                }
              />
            </span>
          ) : null}
          <span
            className={cn(
              'min-w-0 flex-1 line-clamp-2 whitespace-normal break-words text-sm leading-relaxed transition-colors',
              live
                ? 'animate-pulse text-chat-foreground-strong motion-reduce:animate-none'
                : 'text-chat-foreground group-hover/tool-run:text-chat-foreground-strong'
            )}
            data-native-chat-tool-run-title=""
          >
            {title}
          </span>
          <NativeChatToolRunCallCounts
            failed={failedCallCount}
            interrupted={interruptedCallCount}
            classic
          />
          {!live && runSucceeded ? (
            <span className="flex h-[1lh] shrink-0 items-center">
              <Check
                aria-hidden
                className={cn(
                  'size-3.5 shrink-0',
                  isAntigravity ? 'text-[var(--ag-success)]' : 'text-chat-foreground-faint'
                )}
              />
            </span>
          ) : live ? (
            <span className="flex h-[1lh] shrink-0 items-center">
              <span
                aria-hidden
                className={cn(
                  'size-1.5 shrink-0 rounded-full animate-pulse motion-reduce:animate-none',
                  isAntigravity ? 'bg-[var(--ag-accent)]' : 'bg-chat-foreground-strong'
                )}
              />
            </span>
          ) : null}
        </span>
        {latestCallLabel && !open ? (
          <span className="flex w-full min-w-0 items-center pl-5">
            <span
              className="min-w-0 truncate font-mono text-chat-code text-chat-foreground"
              title={latestCallLabel}
            >
              {latestCallLabel}
            </span>
          </span>
        ) : null}
      </button>
      <NativeChatBrowserRunPageButton calls={headerBlocks.filter(isToolCallBlock)} />
    </div>
  )
}
