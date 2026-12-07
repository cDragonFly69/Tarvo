import { useMemo } from 'react'
import { ChevronRight, Terminal } from 'lucide-react'
import { cn } from '@/lib/class-names'
import { useTranslate } from '@/i18n/use-translate'
import {
  isToolCallBlock,
  isToolResultBlock,
  type NativeChatBlock,
  type NativeChatToolResultBlock
} from '../../../../../../shared/native-chat/native-chat-types'
import {
  NativeChatCommandMetadata,
  NativeChatSearchResults,
  NativeChatToolName
} from './NativeChatToolAnnotations'
import { NativeChatToolIcon } from './NativeChatToolIcon'
import { NativeChatToolFileTarget } from './NativeChatToolFileTarget'
import { NativeChatDiffView } from '../diffs/NativeChatDiffView'
import { NativeChatHighlightedCode } from '../../markdown/code/NativeChatHighlightedCode'
import { nativeChatToolRowVerb } from './native-chat-tool-line-label'
import { NATIVE_CHAT_TOOL_ACTIVITY_COPY } from '../../../../../../shared/native-chat/tools/native-chat-tool-activity'
import { nativeChatToolLineView } from '../../../../../../shared/native-chat/tools/native-chat-tool-line-view'
import type { NativeChatWebSearchResult } from '../../../../../../shared/native-chat/tools/native-chat-tool-identity'
import {
  diffFromText,
  diffFromToolCall
} from '../../../../../../shared/native-chat/tools/native-chat-diff'
import { NativeChatExpandable } from '../../messages/disclosure/NativeChatExpandable'
import { useNativeChatDisclosure } from '../../messages/disclosure/native-chat-disclosure-store'
import { NativeChatToolOutput } from './NativeChatToolOutput'
import { useIsAntigravityNativeChat } from '../../native-chat-agent-context'
import {
  AntigravityFileIcon,
  antigravityToolCategoryColor
} from '../../antigravity/AntigravityFileIcon'
import { nativeChatToolIconName } from '../../../../../../shared/native-chat/tools/native-chat-tool-icon'

const TARGET_CLASS =
  'min-w-0 truncate text-chat-foreground transition-colors group-hover/tool-line:text-chat-foreground-strong'

/** Mount detail separately so collapsed rows do no diff work. */
function ToolLineDetail({
  block,
  body,
  fullCommand,
  commandLanguage,
  results
}: {
  block: NativeChatBlock
  body: NativeChatToolResultBlock | undefined
  fullCommand: string | null
  commandLanguage: string | null
  results: NativeChatWebSearchResult[]
}): React.JSX.Element {
  const diff = isToolCallBlock(block)
    ? diffFromToolCall(block.name, block.input)
    : isToolResultBlock(block)
      ? diffFromText(block.output)
      : null
  return (
    <div className="ml-6 space-y-1.5 py-1">
      {results.length > 0 ? <NativeChatSearchResults results={results} /> : null}
      {diff ? <NativeChatDiffView lines={diff} /> : null}
      {!diff && fullCommand ? (
        <pre
          data-native-chat-code-content
          className="max-h-64 overflow-auto whitespace-pre-wrap break-words rounded-lg border border-chat-code-border bg-chat-code-surface p-2 font-mono text-chat-code text-chat-foreground scrollbar-sleek"
        >
          {commandLanguage ? (
            <NativeChatHighlightedCode code={fullCommand} language={commandLanguage} />
          ) : (
            fullCommand
          )}
        </pre>
      ) : null}
      {body ? <NativeChatToolOutput body={body} /> : null}
    </div>
  )
}

/** A tool sentence with its output behind its own remembered disclosure. */
export function NativeChatToolLine({
  block,
  result,
  disclosureKey
}: {
  block: NativeChatBlock
  /** Pair output with its call instead of adding a separate Result row. */
  result?: NativeChatToolResultBlock
  /** Identity this line's open state is remembered under while it is unmounted. */
  disclosureKey?: string
}): React.JSX.Element | null {
  const t = useTranslate()
  const isAntigravity = useIsAntigravityNativeChat()
  const view = useMemo(
    () =>
      isToolCallBlock(block) || isToolResultBlock(block)
        ? nativeChatToolLineView(block, result)
        : null,
    [block, result]
  )
  const isCall = isToolCallBlock(block)
  const defaultExpanded = Boolean(
    view && (view.failed || (isAntigravity && isCall && view.label?.command === true))
  )
  const { open: expanded, setOpen: setExpanded } = useNativeChatDisclosure(
    disclosureKey,
    defaultExpanded
  )
  if (!view) {
    return null
  }
  const name = isCall
    ? block.name
    : t('components.native-chat.tool.result', NATIVE_CHAT_TOOL_ACTIVITY_COPY.result)
  const { label: sharedLabel, body, resultPreview, failed, results, hasDetail } = view
  const label = sharedLabel && {
    ...sharedLabel,
    verb: sharedLabel.verb === null ? null : nativeChatToolRowVerb(sharedLabel.verb, t)
  }
  // A call opens to its output; its arguments are the row's own words, bar a shortened command.
  const fullCommand = label?.commandDetail ?? null
  const commandAlone = label?.command === true && label.verb !== null && label.target.length > 0

  if (isAntigravity && isCall && label?.command === true && label.target.length > 0) {
    const exitCode = Number.isSafeInteger(block.exitCode) ? block.exitCode : undefined
    return (
      <div
        data-antigravity-command-card="true"
        className="my-1 overflow-hidden rounded-lg border border-chat-code-border bg-chat-code-surface"
      >
        <button
          type="button"
          onClick={() => hasDetail && setExpanded(!expanded)}
          className={cn(
            'group/tool-line flex min-h-7 w-full items-center gap-2 px-2.5 py-1.5 text-left font-sans text-sm transition-colors hover:bg-accent/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
            hasDetail ? 'cursor-pointer' : 'cursor-default'
          )}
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
            <NativeChatCommandMetadata block={{ ...block, exitCode: undefined }} />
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

  if (isAntigravity && isCall && label?.filePath) {
    return (
      <div>
        <button
          type="button"
          onClick={() => hasDetail && setExpanded(!expanded)}
          className={cn(
            'group/tool-line flex min-h-7 w-full items-center gap-2 rounded-md px-1 text-left font-sans text-sm hover:bg-accent/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
            hasDetail ? 'cursor-pointer' : 'cursor-default'
          )}
          aria-expanded={hasDetail ? expanded : undefined}
        >
          {label.verb && label.verb !== name ? <span className="sr-only">{name} </span> : null}
          <span className="shrink-0 text-chat-foreground-faint transition-colors group-hover/tool-line:text-chat-foreground">
            {label.verb ?? <NativeChatToolName name={name} mcpIdentity={block.mcpIdentity} />}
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
        {hasDetail ? (
          <NativeChatExpandable open={expanded}>
            <ToolLineDetail
              block={block}
              body={body}
              fullCommand={fullCommand}
              commandLanguage={label.commandLanguage ?? null}
              results={results}
            />
          </NativeChatExpandable>
        ) : null}
      </div>
    )
  }

  return (
    <div>
      <button
        type="button"
        onClick={() => hasDetail && setExpanded(!expanded)}
        className={cn(
          'group/tool-line flex min-h-6.5 w-full items-center gap-2 rounded-md text-left font-sans text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
          isAntigravity && 'px-1.5 hover:bg-accent/20',
          hasDetail ? 'cursor-pointer' : 'cursor-default'
        )}
        aria-expanded={hasDetail ? expanded : undefined}
      >
        {isCall ? (
          isAntigravity && label?.filePath ? (
            <AntigravityFileIcon filePath={label.filePath} />
          ) : (
            <NativeChatToolIcon
              mcpIdentity={block.mcpIdentity}
              rowWord={name}
              input={block.input}
              className={
                failed
                  ? 'text-destructive/70'
                  : isAntigravity
                    ? antigravityToolCategoryColor(
                        nativeChatToolIconName(name, block.mcpIdentity, block.input)
                      )
                    : 'text-chat-foreground-faint'
              }
            />
          )
        ) : (
          /* Translated result labels identify no tool category; reserve an empty slot for alignment. */
          <span aria-hidden className="size-4 shrink-0" />
        )}
        {label?.verb && label.verb !== name ? <span className="sr-only">{name} </span> : null}
        {commandAlone ? (
          // The run's header already says these ran; the row is the command itself.
          <span className="sr-only">{label?.verb} </span>
        ) : (
          <span
            className={cn(
              'text-chat-foreground-faint transition-colors group-hover/tool-line:text-chat-foreground',
              label?.verb ? 'shrink-0' : 'min-w-0 truncate'
            )}
          >
            {label?.verb ??
              (isCall ? <NativeChatToolName name={name} mcpIdentity={block.mcpIdentity} /> : name)}
          </span>
        )}
        {label?.filePath ? (
          <NativeChatToolFileTarget
            path={label.filePath}
            label={label.target}
            className={TARGET_CLASS}
          />
        ) : (label?.target ?? resultPreview) ? (
          <span className={TARGET_CLASS} title={label?.title ?? resultPreview}>
            {label?.target ?? resultPreview}
          </span>
        ) : null}
        <span className="ml-auto flex shrink-0 items-center gap-1.5 pl-2">
          {isCall ? <NativeChatCommandMetadata block={block} /> : null}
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
          <ToolLineDetail
            block={block}
            body={body}
            fullCommand={fullCommand}
            commandLanguage={label?.commandLanguage ?? null}
            results={results}
          />
        </NativeChatExpandable>
      ) : null}
    </div>
  )
}
