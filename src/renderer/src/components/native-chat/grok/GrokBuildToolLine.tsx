import { Bot, ChevronRight, FileText, Pencil, Search, SquareTerminal, Wrench } from 'lucide-react'
import { cn } from '@/lib/class-names'
import { useTranslate } from '@/i18n/use-translate'
import type {
  NativeChatBlock,
  NativeChatToolCallBlock
} from '../../../../../shared/native-chat/native-chat-types'
import { NativeChatToolFileTarget } from '../tools/lines/NativeChatToolFileTarget'
import { NativeChatExpandable } from '../messages/disclosure/NativeChatExpandable'
import type { NativeChatToolCategory } from '../../../../../shared/native-chat/tools/native-chat-tool-icon'
import type { NativeChatToolRunCategory } from '../../../../../shared/native-chat/tools/native-chat-tool-run-categories'

const PILL_CHROME =
  'rounded-md bg-foreground/[0.05] px-1.5 py-px font-mono text-chat-code text-chat-foreground-faint'
const PILL = `inline-flex min-w-0 max-w-full items-center overflow-hidden ${PILL_CHROME}`

type DiffCounts = { added: number; removed: number }

function grokGlyph(category: NativeChatToolCategory | null, command: boolean): React.ReactNode {
  const props = { 'aria-hidden': true as const, className: 'size-3.5 shrink-0', strokeWidth: 1.7 }
  if (command) {
    return <SquareTerminal {...props} />
  }
  switch (category) {
    case 'read':
      return <FileText {...props} />
    case 'search':
    case 'webSearch':
      return <Search {...props} />
    case 'fileChange':
      return <Pencil {...props} />
    case 'subAgentActivity':
      return <Bot {...props} />
    default:
      return <Wrench {...props} />
  }
}

/** One flat Grok tool sentence: icon, verb, capsule, and optional counts. Detail opens underneath. */
export function GrokBuildToolLine({
  block,
  isCall,
  category,
  categoryBucket,
  command,
  failed,
  verb,
  target,
  filePath,
  query,
  searching,
  creating,
  diffCounts,
  hasDetail,
  expanded,
  onToggle,
  detail
}: {
  block: NativeChatBlock
  isCall: boolean
  category: NativeChatToolCategory | null
  categoryBucket: NativeChatToolRunCategory
  command: boolean
  failed: boolean
  verb: string | null
  target: string
  filePath: string | null
  query: string | null
  searching: boolean
  creating: boolean
  diffCounts: DiffCounts | null
  hasDetail: boolean
  expanded: boolean
  onToggle: () => void
  detail: React.ReactNode
}): React.JSX.Element {
  const t = useTranslate()
  const call = isCall ? (block as NativeChatToolCallBlock) : null
  const sentence = query
    ? t(
        searching
          ? 'components.native-chat.grok.searchingFiles'
          : 'components.native-chat.grok.searchedFiles',
        searching ? 'Searching files for “{{query}}”' : 'Searched files for “{{query}}”',
        { query }
      )
    : creating
      ? t('components.native-chat.grok.create', 'Create')
      : category === 'read'
        ? t('components.native-chat.grok.read', 'Read')
        : category === 'fileChange'
          ? t('components.native-chat.grok.edit', 'Edit')
          : command
            ? t('components.native-chat.grok.run', 'Run')
            : verb
  const status =
    !command || !call
      ? null
      : call.state === 'running'
        ? t('components.native-chat.grok.runningNow', 'Running')
        : failed
          ? t('components.native-chat.grok.failed', 'Failed')
          : t('components.native-chat.grok.done', 'Done')
  return (
    <div data-grok-build-tool-line="">
      <button
        type="button"
        onClick={() => hasDetail && onToggle()}
        className={cn(
          'group/tool-line flex w-full min-w-0 items-center gap-1.5 overflow-hidden bg-transparent px-0.5 py-0.5 text-left text-chat-preview text-chat-foreground-faint hover:text-chat-foreground',
          hasDetail ? 'cursor-pointer' : 'cursor-default'
        )}
        data-native-chat-tool-line=""
        data-native-chat-tool-category={categoryBucket}
        aria-expanded={hasDetail ? expanded : undefined}
      >
        {grokGlyph(category, command)}
        {sentence ? (
          <span className={query ? 'min-w-0 truncate' : 'shrink-0'}>{sentence}</span>
        ) : null}
        {filePath ? (
          <span className={PILL}>
            <NativeChatToolFileTarget
              path={filePath}
              label={filePath}
              className="block min-w-0 max-w-full truncate"
            />
          </span>
        ) : command && target ? (
          <span className={PILL} title={target}>
            <span className="block min-w-0 max-w-full truncate">{target}</span>
          </span>
        ) : !query && target ? (
          <span className="min-w-0 flex-1 truncate">{target}</span>
        ) : null}
        {diffCounts ? (
          <span className="ml-auto flex shrink-0 items-center gap-1.5 pl-2 font-mono text-chat-code tabular-nums">
            <span className="text-chat-diff-added">+{diffCounts.added}</span>
            <span className="text-chat-diff-removed">-{diffCounts.removed}</span>
          </span>
        ) : null}
        {status ? (
          <span data-grok-build-tool-status="" className="shrink-0 text-2xs">
            {status}
          </span>
        ) : null}
        {hasDetail ? (
          <ChevronRight
            aria-hidden
            className={cn(
              'size-3 shrink-0 opacity-50 transition-transform group-hover/tool-line:opacity-100 motion-reduce:transition-none',
              expanded && 'rotate-90 opacity-100'
            )}
          />
        ) : null}
      </button>
      {hasDetail ? <NativeChatExpandable open={expanded}>{detail}</NativeChatExpandable> : null}
    </div>
  )
}
