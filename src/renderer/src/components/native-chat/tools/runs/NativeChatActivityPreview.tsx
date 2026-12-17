import { NativeChatSparkleGlyph } from '../../messages/reasoning/NativeChatSparkleGlyph'
import { useEffect, useState, type ReactElement } from 'react'
import { Terminal } from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'
import { usePrefersReducedMotion } from '@/hooks/theme/usePrefersReducedMotion'
import { cn } from '@/lib/class-names'
import { agentMessagePreviewLine } from '../../../../../../shared/agent-session/view/messages/agent-message-preview-line'
import type {
  NativeChatMessage,
  NativeChatToolCallBlock,
  NativeChatToolResultBlock
} from '../../../../../../shared/native-chat/native-chat-types'
import { deriveNativeChatRowContent } from '../../../../../../shared/native-chat/transcript/row-content/native-chat-row-content'
import {
  nativeChatToolCategory,
  nativeChatToolCategoryIconName
} from '../../../../../../shared/native-chat/tools/native-chat-tool-icon'
import { nativeChatToolLineView } from '../../../../../../shared/native-chat/tools/native-chat-tool-line-view'
import { NativeChatToolRunIcon } from '../lines/NativeChatToolIcon'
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

function PreviewRow({ entry }: { entry: NativeChatActivityPreviewEntry }): React.JSX.Element {
  const t = useTranslate()
  if (entry.kind === 'thought') {
    return (
      <div
        className="flex min-h-4 min-w-0 items-center gap-1.5"
        data-native-chat-activity-preview-row="thought"
      >
        <NativeChatSparkleGlyph className="size-4 shrink-0 text-chat-foreground-faint" />
        <span className="min-w-0 truncate text-chat-preview text-chat-foreground-faint">
          {entry.text}
        </span>
      </div>
    )
  }
  const view = nativeChatToolLineView(entry.block, entry.result)
  const label = view.label
  const verb = label?.verb ? nativeChatToolRowVerb(label.verb, t) : null
  const target = label?.target ?? view.resultPreview
  const icon = label?.command ? (
    <Terminal aria-hidden className="size-4 shrink-0 text-chat-foreground-faint" />
  ) : (
    <NativeChatToolRunIcon
      iconName={nativeChatToolCategoryIconName(
        nativeChatToolCategory(entry.block.name, entry.block.mcpIdentity, entry.block.input)
      )}
      className="size-4 shrink-0 text-chat-foreground-faint"
      glyphClassName="size-3.5"
    />
  )
  return (
    <div
      className="flex min-h-4 min-w-0 items-center gap-1.5"
      data-native-chat-activity-preview-row="tool"
    >
      {icon}
      {verb && !label?.command ? (
        <span className="shrink-0 text-chat-preview text-chat-foreground-faint">{verb}</span>
      ) : null}
      <span
        className={cn(
          'min-w-0 flex-1 truncate font-mono text-chat-foreground-faint',
          label?.command ? 'text-chat-command' : 'text-chat-preview'
        )}
      >
        {target}
      </span>
    </div>
  )
}

export function NativeChatActivityPreview({
  entries,
  open,
  className
}: {
  entries: readonly NativeChatActivityPreviewEntry[]
  open: boolean
  className?: string
}): React.JSX.Element | null {
  const { mounted, state } = usePreviewPresence(open)
  if (!mounted || entries.length === 0) {
    return null
  }
  return (
    <div
      className={cn('native-chat-activity-preview', className)}
      data-native-chat-activity-preview=""
      data-state={state}
      aria-hidden={!open || undefined}
      inert={!open}
    >
      <div className="native-chat-activity-preview-clip">
        <div className="native-chat-activity-preview-rows">
          {entries.map((entry) => (
            <PreviewRow key={entry.key} entry={entry} />
          ))}
        </div>
      </div>
    </div>
  )
}
