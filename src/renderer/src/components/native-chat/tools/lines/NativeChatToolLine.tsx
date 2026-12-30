import { useMemo } from 'react'
import { ChevronRight, LoaderCircle } from 'lucide-react'
import { cn } from '@/lib/class-names'
import { useTranslate } from '@/i18n/use-translate'
import {
  isToolCallBlock,
  isToolResultBlock,
  type NativeChatBlock,
  type NativeChatToolCallBlock,
  type NativeChatToolResultBlock
} from '../../../../../../shared/native-chat/native-chat-types'
import { NativeChatSearchResults, NativeChatToolName } from './NativeChatToolAnnotations'
import { NativeChatToolRunIcon } from './NativeChatToolIcon'
import { NativeChatToolFilePill } from './NativeChatToolFileTarget'
import { nativeChatStepPath } from './native-chat-step-path'
import { FileLanguageIcon } from '@/components/icons/FileLanguageIcon'
import { NativeChatDiffView } from '../diffs/NativeChatDiffView'
import { NativeChatHighlightedCode } from '../../markdown/code/NativeChatHighlightedCode'
import { nativeChatToolRowVerb } from './native-chat-tool-line-label'
import { NATIVE_CHAT_TOOL_ACTIVITY_COPY } from '../../../../../../shared/native-chat/tools/native-chat-tool-activity'
import { nativeChatToolLineView } from '../../../../../../shared/native-chat/tools/native-chat-tool-line-view'
import type { NativeChatWebSearchResult } from '../../../../../../shared/native-chat/tools/native-chat-tool-identity'
import { formatToolDuration } from '../../../../../../shared/native-chat/tools/native-chat-tool-identity'
import {
  diffFromText,
  diffFromToolCall
} from '../../../../../../shared/native-chat/tools/native-chat-diff'
import { NativeChatExpandable } from '../../messages/disclosure/NativeChatExpandable'
import { useNativeChatDisclosure } from '../../messages/disclosure/native-chat-disclosure-store'
import { NativeChatToolOutput } from './NativeChatToolOutput'
import {
  nativeChatToolCategoryIconName,
  nativeChatToolCategory
} from '../../../../../../shared/native-chat/tools/native-chat-tool-icon'
import { useIsAntigravityNativeChat } from '../../native-chat-agent-context'
import { AntigravityFilePill } from '../../antigravity/AntigravityFilePill'
import { antigravityToolCategoryColor } from '../../antigravity/AntigravityFileIcon'
import { agentJournalToolCallLifecycle } from '../../../../../../shared/agent-session/journal/agent-journal-tool-call-lifecycle'
import { nativeChatToolCategoryBucket } from '../../../../../../shared/native-chat/tools/native-chat-tool-run-categories'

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

type DiffCounts = { added: number; removed: number }

/** Keep a Read row's basename suffix (for example `:10-40`) when showing the full path. */
function fileTargetLabel(filePath: string, target: string): string {
  const baseName = filePath.split(/[\\/]/).findLast((part) => part.length > 0) ?? ''
  const suffix = baseName && target.startsWith(baseName) ? target.slice(baseName.length) : ''
  return `${nativeChatStepPath(filePath)}${suffix}`
}

function toolLineDiffCounts(
  block: NativeChatBlock,
  body: NativeChatToolResultBlock | undefined
): DiffCounts | null {
  const diff = isToolCallBlock(block)
    ? diffFromToolCall(block.name, block.input)
    : isToolResultBlock(block)
      ? diffFromText(block.output)
      : body !== undefined
        ? diffFromText(body.output)
        : null
  if (!diff) {
    return null
  }
  let added = 0
  let removed = 0
  for (const line of diff) {
    if (line.kind === 'add') {
      added += 1
    } else if (line.kind === 'del') {
      removed += 1
    }
  }
  return added > 0 || removed > 0 ? { added, removed } : null
}

/** Quick steps say nothing by their time, so only the ones a reader could have waited on show it. */
const MIN_SHOWN_DURATION_MS = 1000

function ToolLineMeta({
  block,
  failed,
  diffCounts
}: {
  block: NativeChatToolCallBlock
  failed: boolean
  diffCounts: DiffCounts | null
}): React.JSX.Element | null {
  const t = useTranslate()
  const duration =
    (block.durationMs ?? 0) >= MIN_SHOWN_DURATION_MS ? formatToolDuration(block.durationMs) : null
  const ending =
    agentJournalToolCallLifecycle(block) === 'interrupted'
      ? t('components.native-chat.tool.stepInterrupted', 'Stopped')
      : failed
        ? t('components.native-chat.tool.stepFailed', 'Failed')
        : null
  if (!diffCounts && ending === null && duration === null) {
    return null
  }
  const exitCode =
    failed && Number.isSafeInteger(block.exitCode)
      ? t('components.native-chat.tool.exitCode', 'exit {{value0}}', { value0: block.exitCode })
      : undefined
  return (
    <span className="ml-auto flex shrink-0 items-center gap-1.5 pl-2 text-chat-command tabular-nums text-chat-foreground-faint">
      {diffCounts ? (
        <>
          <span className="text-chat-diff-added">+{diffCounts.added}</span>
          <span className="text-chat-diff-removed">-{diffCounts.removed}</span>
        </>
      ) : null}
      {ending || duration ? (
        <span title={exitCode}>{[ending, duration].filter(Boolean).join(' · ')}</span>
      ) : null}
    </span>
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
  // A failed step says so on its row; its output waits for the reader to open it.
  const { open: expanded, setOpen: setExpanded } = useNativeChatDisclosure(disclosureKey, false)
  const diffCounts = useMemo(
    () =>
      isCall && (view?.label?.filePath || view?.call)
        ? toolLineDiffCounts(block, view?.body)
        : null,
    [block, isCall, view]
  )
  if (!view) {
    return null
  }
  const name = isCall
    ? block.name
    : t('components.native-chat.tool.result', NATIVE_CHAT_TOOL_ACTIVITY_COPY.result)
  const { label: sharedLabel, body, resultPreview, failed, results } = view
  const label = sharedLabel && {
    ...sharedLabel,
    verb: sharedLabel.verb === null ? null : nativeChatToolRowVerb(sharedLabel.verb, t)
  }
  const category = isCall
    ? nativeChatToolCategory(block.name, block.mcpIdentity, block.input)
    : null
  const categoryBucket = nativeChatToolCategoryBucket(category)
  const fullCommand = label?.commandDetail ?? label?.fullCommand ?? null
  const hasDetail = view.hasDetail || Boolean(fullCommand)
  const iconName = nativeChatToolCategoryIconName(category)
  const iconColor = failed
    ? 'text-destructive'
    : isAntigravity
      ? antigravityToolCategoryColor(iconName)
      : 'text-chat-foreground-faint'

  const command = isCall && label?.command === true && label.target.length > 0
  return (
    <div>
      <button
        type="button"
        onClick={() => hasDetail && setExpanded(!expanded)}
        className={cn(
          'group/tool-line flex w-full min-w-0 items-center gap-1.5 rounded-md px-1.5 text-left text-chat-preview focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
          hasDetail ? 'cursor-pointer hover:bg-accent/20' : 'cursor-default',
          command && hasDetail && 'hover:bg-foreground/[0.03]'
        )}
        data-native-chat-tool-line=""
        data-native-chat-tool-category={categoryBucket}
        aria-expanded={hasDetail ? expanded : undefined}
      >
        {isCall && block.state === 'running' ? (
          <span className="flex size-4 shrink-0 items-center justify-center">
            <LoaderCircle
              aria-hidden
              data-native-chat-tool-running=""
              className="size-3.5 text-status-success motion-safe:animate-spin"
            />
          </span>
        ) : isCall ? (
          <NativeChatToolRunIcon
            iconName={iconName}
            className={cn('size-4 shrink-0', iconColor)}
            glyphClassName="size-3.5"
          />
        ) : (
          /* Translated result labels identify no tool category; reserve an empty slot for alignment. */
          <span aria-hidden className="size-4 shrink-0" />
        )}
        {label?.verb && label.verb !== name ? <span className="sr-only">{name} </span> : null}
        <span
          className={cn(
            'shrink-0 text-chat-foreground-faint',
            'transition-colors group-hover/tool-line:text-chat-foreground'
          )}
        >
          {label?.verb ??
            // A stopped command has no outcome to word; the row's end says it was cut short.
            (command ? (
              nativeChatToolRowVerb('ran', t)
            ) : isCall ? (
              <NativeChatToolName name={name} mcpIdentity={block.mcpIdentity} />
            ) : (
              name
            ))}
        </span>
        {label?.filePath && isAntigravity ? (
          <span className="flex min-w-0 flex-1">
            <AntigravityFilePill
              filePath={label.filePath}
              path={label.filePath}
              label={label.target}
            />
          </span>
        ) : label?.filePath ? (
          <span className="flex min-w-0 flex-1">
            <NativeChatToolFilePill
              path={label.filePath}
              label={fileTargetLabel(label.filePath, label.target)}
              icon={
                <FileLanguageIcon
                  filePath={label.filePath}
                  className="size-3 shrink-0 text-muted-foreground transition-colors group-hover/tool-line:text-foreground"
                />
              }
            />
          </span>
        ) : (label?.target ?? resultPreview) ? (
          <span
            className={cn(
              'min-w-0 flex-1 truncate text-chat-foreground-faint transition-colors group-hover/tool-line:text-chat-foreground',
              isAntigravity && command && 'font-mono text-chat-code'
            )}
            title={label?.title ?? resultPreview}
          >
            {label?.target ?? resultPreview}
          </span>
        ) : null}
        {isCall ? <ToolLineMeta block={block} failed={failed} diffCounts={diffCounts} /> : null}
        {hasDetail ? (
          <ChevronRight
            aria-hidden
            className={cn(
              'size-3 shrink-0 text-chat-foreground-faint transition-all motion-reduce:transition-none',
              expanded ? 'rotate-90 opacity-100' : 'opacity-50 group-hover/tool-line:opacity-100'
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
            commandLanguage={label?.commandLanguage ?? null}
            results={results}
          />
        </NativeChatExpandable>
      ) : null}
    </div>
  )
}
