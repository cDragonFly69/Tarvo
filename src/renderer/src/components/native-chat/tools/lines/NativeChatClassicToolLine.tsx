import { ChevronRight, Terminal } from 'lucide-react'
import { cn } from '@/lib/class-names'
import { useTranslate } from '@/i18n/use-translate'
import type {
  NativeChatBlock,
  NativeChatToolCallBlock,
  NativeChatToolResultBlock
} from '../../../../../../shared/native-chat/native-chat-types'
import { NativeChatCommandMetadata, NativeChatToolName } from './NativeChatToolAnnotations'
import { NativeChatToolIcon } from './NativeChatToolIcon'
import { NativeChatToolFileTarget } from './NativeChatToolFileTarget'
import { NativeChatHighlightedCode } from '../../markdown/code/NativeChatHighlightedCode'
import { NativeChatExpandable } from '../../messages/disclosure/NativeChatExpandable'
import { NativeChatToolOutput } from './NativeChatToolOutput'
import { nativeChatToolIconName } from '../../../../../../shared/native-chat/tools/native-chat-tool-icon'
import {
  AntigravityFileIcon,
  antigravityToolCategoryColor
} from '../../antigravity/AntigravityFileIcon'
import type { NativeChatToolRunCategory } from '../../../../../../shared/native-chat/tools/native-chat-tool-run-categories'

const CLASSIC_TARGET_CLASS =
  'min-w-0 truncate text-chat-foreground transition-colors group-hover/tool-line:text-chat-foreground-strong'

export type NativeChatClassicToolLineLabel = {
  verb: string | null
  target: string
  title?: string
  filePath?: string | null
  command?: boolean
  commandLanguage?: string | null
  commandDetail?: string | null
}

/** Classic Gemini / Antigravity tool line: command cards, bordered file pills, and 14px rows. */
export function NativeChatClassicToolLine({
  block,
  isCall,
  name,
  label,
  body,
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
  body: NativeChatToolResultBlock | undefined
  resultPreview: string | undefined
  failed: boolean
  hasDetail: boolean
  expanded: boolean
  onToggle: () => void
  categoryBucket: NativeChatToolRunCategory
  detail: React.ReactNode
}): React.JSX.Element {
  const t = useTranslate()
  const fullCommand = label?.commandDetail ?? null
  const callBlock = isCall ? (block as NativeChatToolCallBlock) : null
  const commandAlone = label?.command === true && label.verb !== null && label.target.length > 0

  if (callBlock && label?.command === true && label.target.length > 0) {
    const exitCode = Number.isSafeInteger(callBlock.exitCode) ? callBlock.exitCode : undefined
    return (
      <div
        data-antigravity-command-card="true"
        className="my-1 overflow-hidden rounded-lg border border-chat-code-border bg-chat-code-surface"
      >
        <button
          type="button"
          onClick={onToggle}
          className={cn(
            'group/tool-line flex min-h-7 w-full items-center gap-2 px-2.5 py-1.5 text-left font-sans text-sm transition-colors hover:bg-accent/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
            hasDetail ? 'cursor-pointer' : 'cursor-default'
          )}
          data-native-chat-tool-line=""
          data-native-chat-tool-category={categoryBucket}
          aria-expanded={hasDetail ? expanded : undefined}
        >
          <span
            aria-hidden
            className={cn(
              'flex size-4 shrink-0 items-center justify-center',
              failed ? 'text-destructive' : 'text-[var(--ag-terminal)]'
            )}
          >
            <Terminal className="size-3.5" />
          </span>
          <span
            className="min-w-0 flex-1 truncate font-mono text-chat-code text-chat-foreground-strong"
            title={label.title ?? label.target}
          >
            {label.target}
          </span>
          <span className="ml-auto flex shrink-0 items-center gap-2 pl-2">
            {exitCode !== undefined ? (
              <span
                className={cn(
                  'rounded-full border px-1.5 py-0.5 font-mono text-3xs font-medium tabular-nums',
                  exitCode === 0
                    ? 'border-[var(--ag-success-border)] bg-[var(--ag-success-soft)] text-[var(--ag-success)]'
                    : 'border-destructive/30 bg-destructive/10 text-destructive'
                )}
              >
                {t('components.native-chat.tool.exitCode', 'exit {{value0}}', {
                  value0: exitCode
                })}
              </span>
            ) : null}
            <NativeChatCommandMetadata block={{ ...callBlock, exitCode: undefined }} />
            {hasDetail ? (
              <ChevronRight
                className={cn(
                  'size-3.5 shrink-0 text-chat-foreground-faint transition-transform motion-reduce:transition-none',
                  expanded && 'rotate-90'
                )}
              />
            ) : null}
          </span>
        </button>
        {hasDetail ? (
          <NativeChatExpandable open={expanded}>
            <div className="space-y-1.5 border-t border-chat-code-border px-2.5 py-2">
              {fullCommand ? (
                <pre
                  data-native-chat-code-content
                  className="max-h-48 overflow-auto whitespace-pre-wrap break-words font-mono text-chat-code text-chat-foreground scrollbar-sleek"
                >
                  {label.commandLanguage ? (
                    <NativeChatHighlightedCode
                      code={fullCommand}
                      language={label.commandLanguage}
                    />
                  ) : (
                    fullCommand
                  )}
                </pre>
              ) : null}
              {body ? <NativeChatToolOutput body={body} /> : null}
            </div>
          </NativeChatExpandable>
        ) : null}
      </div>
    )
  }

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
          <span className="inline-flex min-w-0 max-w-full items-center gap-1.5 rounded-md border border-chat-code-border bg-chat-inline-code-surface px-2 py-0.5 text-chat-foreground-strong">
            <AntigravityFileIcon filePath={label.filePath} className="size-3.5" />
            <NativeChatToolFileTarget
              path={label.filePath}
              label={label.target}
              className="min-w-0 truncate text-chat-foreground-strong"
            />
          </span>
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
        {commandAlone ? (
          <span className="sr-only">{label?.verb} </span>
        ) : (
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
        )}
        {label?.filePath ? (
          <NativeChatToolFileTarget
            path={label.filePath}
            label={label.target}
            className={CLASSIC_TARGET_CLASS}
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
