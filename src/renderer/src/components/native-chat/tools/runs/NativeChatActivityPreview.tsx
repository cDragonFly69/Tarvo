import { NativeChatSparkleGlyph } from '../../messages/reasoning/NativeChatSparkleGlyph'
import { useEffect, useState, type ReactElement } from 'react'
import { usePrefersReducedMotion } from '@/hooks/theme/usePrefersReducedMotion'
import { cn } from '@/lib/class-names'
import type { Translate } from '@/i18n/use-translate'
import { agentMessagePreviewLine } from '../../../../../../shared/agent-session/view/messages/agent-message-preview-line'
import type {
  NativeChatMessage,
  NativeChatToolCallBlock,
  NativeChatToolResultBlock
} from '../../../../../../shared/native-chat/native-chat-types'
import { deriveNativeChatRowContent } from '../../../../../../shared/native-chat/transcript/row-content/native-chat-row-content'
import { nativeChatToolLineView } from '../../../../../../shared/native-chat/tools/native-chat-tool-line-view'
import { NativeChatToolLine } from '../lines/NativeChatToolLine'
import { nativeChatToolRowVerb } from '../lines/native-chat-tool-line-label'

export type NativeChatActivityPreviewEntry =
  | {
      kind: 'tool'
      key: string
      block: NativeChatToolCallBlock
      result?: NativeChatToolResultBlock
    }
  | { kind: 'thought'; key: string; text: string }

const COLLAPSE_CLEANUP_MS = 360

export function nativeChatActivityFirstSentence(markdown: string): string {
  const line = agentMessagePreviewLine(markdown).line
  return line.split(/(?<=[。！？]|[.!?](?=\s))/u, 1)[0]?.trim() ?? ''
}

/** Up to `limit` plain-text lines of a thought, for the live thinking preview. */
export function nativeChatActivityThoughtLines(markdown: string, limit = 3): string[] {
  const lines: string[] = []
  let fenced = false
  for (const raw of markdown.trim().split('\n')) {
    const line = raw.trim()
    if (line.startsWith('```') || line.startsWith('~~~')) {
      fenced = !fenced
      continue
    }
    if (fenced || line.length === 0) {
      continue
    }
    const plain = nativeChatActivityFirstSentence(agentMessagePreviewLine(line).line)
    if (plain.length > 0) {
      lines.push(plain)
    }
    if (lines.length >= limit) {
      break
    }
  }
  return lines
}

const ACTIVITY_TAIL_LINE_MAX_CHARS = 96

/** Split an overlong line into bounded pieces so the newest tail stays visible. */
function activityTailPieces(line: string, maxChars = ACTIVITY_TAIL_LINE_MAX_CHARS): string[] {
  const chars = Array.from(line)
  if (chars.length <= maxChars) {
    return [line]
  }
  const pieces: string[] = []
  for (let start = 0; start < chars.length; start += maxChars) {
    pieces.push(chars.slice(start, start + maxChars).join(''))
  }
  return pieces
}

/** Latest plain-text lines of a streaming thought, oldest first, for the tail preview. */
export function nativeChatActivityTailLines(markdown: string, limit = 3): string[] {
  const lines: string[] = []
  let fenced = false
  for (const raw of markdown.trim().split('\n')) {
    const line = raw.trim()
    if (line.startsWith('```') || line.startsWith('~~~')) {
      fenced = !fenced
      continue
    }
    if (fenced || line.length === 0) {
      continue
    }
    const plain = agentMessagePreviewLine(line).line.trim()
    if (plain.length > 0) {
      lines.push(...activityTailPieces(plain))
    }
  }
  return lines.slice(-limit)
}

/** Compact rows of the running tool: its row label and the latest output tail. */
export function nativeChatToolPreviewEntries(
  tool: { block: NativeChatToolCallBlock; result?: NativeChatToolResultBlock },
  t: Translate,
  limit = 3
): NativeChatActivityPreviewEntry[] {
  const view = nativeChatToolLineView(tool.block, tool.result)
  const label = view.label
  const summary = [
    label?.verb ? nativeChatToolRowVerb(label.verb, t) : tool.block.name,
    label?.filePath ?? label?.target ?? ''
  ]
    .filter((part) => part.length > 0)
    .join(' ')
  const outputLines = (view.body?.output ?? '')
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
    .flatMap((line) => activityTailPieces(line))
  const lines = [summary, ...outputLines.slice(-(limit - 1))].filter((line) => line.length > 0)
  return lines.slice(-limit).map((text, index) => ({
    kind: 'thought',
    key: `tool-live:${index}`,
    text
  }))
}

/** Text of a thought drawn as an aside, resolving streamed revisions when available. */
export function nativeChatActivityAsideText(
  element: ReactElement,
  streamed?: ReadonlyMap<string, NativeChatMessage> | null
): string | null {
  const props = element.props as { markdown?: unknown; message?: NativeChatMessage }
  if (typeof props.markdown === 'string') {
    return nativeChatActivityFirstSentence(props.markdown) || null
  }
  if (props.message) {
    const current = streamed?.get(props.message.id) ?? props.message
    return (
      nativeChatActivityFirstSentence(deriveNativeChatRowContent(current.blocks).markdown) || null
    )
  }
  return null
}

/** Mount the preview through its CSS close transition, then remove it to stop all motion. */
function usePreviewPresence(open: boolean): { mounted: boolean; state: 'open' | 'closed' } {
  const reduceMotion = usePrefersReducedMotion()
  const [mounted, setMounted] = useState(open)
  useEffect(() => {
    if (open) {
      setMounted(true)
      return
    }
    if (!mounted) {
      return
    }
    if (reduceMotion) {
      setMounted(false)
      return
    }
    const timer = setTimeout(() => setMounted(false), COLLAPSE_CLEANUP_MS)
    return () => clearTimeout(timer)
  }, [mounted, open, reduceMotion])
  return { mounted: open || mounted, state: open ? 'open' : 'closed' }
}

function PreviewRow({
  entry,
  plainThought
}: {
  entry: NativeChatActivityPreviewEntry
  plainThought: boolean
}): React.JSX.Element {
  if (entry.kind === 'thought') {
    return (
      <div
        className="flex min-w-0 items-center gap-1.5"
        data-native-chat-activity-preview-row="thought"
      >
        {!plainThought && (
          <NativeChatSparkleGlyph className="size-4 shrink-0 text-chat-foreground-faint" />
        )}
        <span className="min-w-0 truncate text-chat-preview text-chat-foreground-faint">
          {entry.text}
        </span>
      </div>
    )
  }
  return (
    <div className="min-w-0" data-native-chat-activity-preview-row="tool">
      <NativeChatToolLine block={entry.block} result={entry.result} />
    </div>
  )
}

export function NativeChatActivityPreview({
  entries,
  open,
  plainThought = false,
  className
}: {
  entries: readonly NativeChatActivityPreviewEntry[]
  plainThought?: boolean
  open: boolean
  className?: string
}): React.JSX.Element | null {
  // Keep the last rows through the collapse transition when the phase ends and entries empty.
  const [retainedEntries, setRetainedEntries] = useState(entries)
  useEffect(() => {
    if (entries.length > 0) {
      setRetainedEntries(entries)
    }
  }, [entries])
  const shownEntries = entries.length > 0 ? entries : retainedEntries
  const visible = open && entries.length > 0
  const { mounted, state } = usePreviewPresence(visible)
  if (!mounted || shownEntries.length === 0) {
    return null
  }
  return (
    <div
      className={cn('native-chat-activity-preview', className)}
      data-native-chat-activity-preview=""
      data-state={state}
      aria-hidden={!visible || undefined}
      inert={!visible}
    >
      <div className="native-chat-activity-preview-clip">
        <div className="native-chat-activity-preview-rows">
          {shownEntries.map((entry) => (
            <PreviewRow key={entry.key} entry={entry} plainThought={plainThought} />
          ))}
        </div>
      </div>
    </div>
  )
}
