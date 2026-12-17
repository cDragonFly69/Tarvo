import { ChevronRight } from 'lucide-react'
import { cn } from '@/lib/class-names'
import type {
  NativeChatBlock,
  NativeChatToolCallBlock
} from '../../../../../../shared/native-chat/native-chat-types'
import { NativeChatCommandMetadata, NativeChatToolName } from './NativeChatToolAnnotations'
import { NativeChatToolIcon } from './NativeChatToolIcon'
import { NativeChatToolFilePill, NativeChatToolFileTarget } from './NativeChatToolFileTarget'
import { NativeChatExpandable } from '../../messages/disclosure/NativeChatExpandable'
import { nativeChatToolIconName } from '../../../../../../shared/native-chat/tools/native-chat-tool-icon'
import { antigravityToolCategoryColor } from '../../antigravity/AntigravityFileIcon'
import type { NativeChatToolRunCategory } from '../../../../../../shared/native-chat/tools/native-chat-tool-run-categories'

const CLASSIC_TARGET_CLASS =
  'min-w-0 truncate text-chat-foreground transition-colors group-hover/tool-line:text-chat-foreground-strong'

export type NativeChatClassicToolLineLabel = {
  verb: string | null
  target: string
  title?: string
  filePath?: string | null
}

/** Classic Gemini / Antigravity tool line: file pills, and 14px rows. */
export function NativeChatClassicToolLine({
  block,
  isCall,
  name,
  label,
  resultPreview,
  failed,
  hasDetail,
  expanded,
  onToggle,
  categoryBucket,
  detail
}: {
  block: NativeChatBlock
  isCall: boolean
  name: string
  label: NativeChatClassicToolLineLabel | null
  resultPreview: string | undefined
  failed: boolean
  hasDetail: boolean
  expanded: boolean
  onToggle: () => void
  categoryBucket: NativeChatToolRunCategory
  detail: React.ReactNode
}): React.JSX.Element {
  const callBlock = isCall ? (block as NativeChatToolCallBlock) : null

  if (callBlock && label?.filePath) {
    return (
      <div>
        <button
          type="button"
          onClick={onToggle}
          className={cn(
            'group/tool-line flex min-h-7 w-full items-center gap-2 rounded-md px-1 text-left font-sans text-sm hover:bg-accent/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
            hasDetail ? 'cursor-pointer' : 'cursor-default'
          )}
          data-native-chat-tool-line=""
          data-native-chat-tool-category={categoryBucket}
          aria-expanded={hasDetail ? expanded : undefined}
        >
          {label.verb && label.verb !== name ? <span className="sr-only">{name} </span> : null}
          <span className="shrink-0 text-chat-foreground-faint transition-colors group-hover/tool-line:text-chat-foreground">
            {label.verb ?? <NativeChatToolName name={name} mcpIdentity={callBlock.mcpIdentity} />}
          </span>
          <NativeChatToolFilePill path={label.filePath} label={label.target} />
          {hasDetail ? (
            <ChevronRight
              className={cn(
                'ml-auto size-3.5 shrink-0 text-chat-foreground-faint transition-transform motion-reduce:transition-none',
                expanded && 'rotate-90'
              )}
            />
          ) : null}
        </button>
        {hasDetail ? <NativeChatExpandable open={expanded}>{detail}</NativeChatExpandable> : null}
      </div>
    )
  }

  return (
    <div>
      <button
        type="button"
        onClick={onToggle}
        className={cn(
          'group/tool-line flex min-h-6.5 w-full items-center gap-2 rounded-md px-1.5 text-left font-sans text-sm hover:bg-accent/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
          hasDetail ? 'cursor-pointer' : 'cursor-default'
        )}
        data-native-chat-tool-line=""
        data-native-chat-tool-category={categoryBucket}
        aria-expanded={hasDetail ? expanded : undefined}
      >
        {callBlock ? (
          <NativeChatToolIcon
            mcpIdentity={callBlock.mcpIdentity}
            rowWord={name}
            input={callBlock.input}
            className={
              failed
                ? 'text-destructive/70'
                : antigravityToolCategoryColor(
                    nativeChatToolIconName(name, callBlock.mcpIdentity, callBlock.input)
                  )
            }
          />
        ) : (
          <span aria-hidden className="size-4 shrink-0" />
        )}
        {label?.verb && label.verb !== name ? <span className="sr-only">{name} </span> : null}
        <span
          className={cn(
            'text-chat-foreground-faint transition-colors group-hover/tool-line:text-chat-foreground',
            label?.verb ? 'shrink-0' : 'min-w-0 truncate'
          )}
        >
          {label?.verb ??
            (callBlock ? (
              <NativeChatToolName name={name} mcpIdentity={callBlock.mcpIdentity} />
            ) : (
              name
            ))}
        </span>
        {label?.filePath ? (
          <NativeChatToolFileTarget
            path={label.filePath}
            label={label.target}
            className="min-w-0 truncate group-hover/tool-line:text-foreground"
          />
        ) : (label?.target ?? resultPreview) ? (
          <span className={CLASSIC_TARGET_CLASS} title={label?.title ?? resultPreview}>
            {label?.target ?? resultPreview}
          </span>
        ) : null}
        <span className="ml-auto flex shrink-0 items-center gap-1.5 pl-2">
          {callBlock ? <NativeChatCommandMetadata block={callBlock} /> : null}
          {hasDetail ? (
            <ChevronRight
              aria-hidden
              className={cn(
                'size-3.5 shrink-0 text-chat-foreground-faint transition-transform motion-reduce:transition-none',
                expanded && 'rotate-90'
              )}
            />
          ) : null}
        </span>
      </button>
      {hasDetail ? <NativeChatExpandable open={expanded}>{detail}</NativeChatExpandable> : null}
    </div>
  )
}
