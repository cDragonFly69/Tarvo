import { cn } from '@/lib/class-names'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { useTranslate } from '@/i18n/use-translate'
import { agentMessagePreviewLine } from '../../../../../../shared/agent-session/view/messages/agent-message-preview-line'
import type { NativeChatMessage } from '../../../../../../shared/native-chat/native-chat-types'
import {
  nativeChatReasoningDisclosureKey,
  nativeChatReasoningHeadline
} from '../../../../../../shared/native-chat/transcript/row-content/native-chat-reasoning-row'
import {
  NativeChatReplyRevealsContext,
  useNativeChatHeldReveals
} from '../../markdown/native-chat-reply-reveals'
import { useInWorkLogList } from '../../tools/runs/WorkLog'
import { useNativeChatDisclosure } from '../disclosure/native-chat-disclosure-store'
import { liveReasoningPreview } from './live-reasoning-preview'
import { useNativeChatThinkingStyle } from './native-chat-thinking-style'
import {
  NativeChatReasoningBody,
  NativeChatReasoningChevron
} from './NativeChatReasoningDisclosure'
import { NativeChatThinkingGlyph } from './NativeChatThinkingGlyph'

function firstSentence(markdown: string): string {
  return agentMessagePreviewLine(markdown).line.split(/(?<=[。！？]|[.!?](?=\s))/u, 1)[0] ?? ''
}

type ThoughtSegment = {
  message: Pick<
    NativeChatMessage,
    'id' | 'role' | 'state' | 'completedAt' | 'timestamp' | 'journalRevision' | 'model' | 'provider'
  >
  markdown: string
}

function historyPreview(history: readonly ThoughtSegment[]): string {
  for (let index = history.length - 1; index >= 0; index--) {
    const preview = firstSentence(history[index]!.markdown)
    if (preview) {
      return preview
    }
  }
  return ''
}

/** A thought as one step row: the same words and columns for every agent, with its own figure. */
export function NativeChatReasoningRow({
  message,
  markdown,
  history,
  turnIsWorking = false
}: ThoughtSegment & {
  /** Thoughts that ran back to back, read as one row. */
  history?: readonly ThoughtSegment[]
  /** The row is the running turn's sole active tail thought; only then may it animate. */
  turnIsWorking?: boolean
}): React.JSX.Element | null {
  const t = useTranslate()
  const thinkingStyle = useNativeChatThinkingStyle()
  const inWorkLog = useInWorkLogList()
  // Keyed like the live line, so a block opened while it streamed lands open, and windowing keeps it.
  const disclosureKey = nativeChatReasoningDisclosureKey(message.id)
  const disclosure = useNativeChatDisclosure(disclosureKey, false)
  // Held outside the collapsible body, so collapsing and reopening a streaming thought resumes its reveal.
  const heldReveals = useNativeChatHeldReveals(disclosureKey)
  if (!markdown.trim()) {
    return null
  }
  const segments = history ?? [{ message, markdown }]
  const streaming = turnIsWorking && message.state !== 'completed'
  const fact = nativeChatReasoningHeadline(message, { live: turnIsWorking })
  const duration = segments.length === 1 && fact.kind === 'thoughtFor' ? fact.duration : null
  const summary = streaming ? liveReasoningPreview(markdown) : historyPreview(segments)

  return (
    <div
      // Alone it starts at the text edge; among steps the list has already moved it there.
      className={cn('min-w-0 text-sm text-chat-foreground-faint', !inWorkLog && '-ms-1.5')}
      data-native-chat-thinking={thinkingStyle}
      data-native-chat-reasoning-id={message.id}
      data-native-chat-reasoning-state={streaming ? 'live' : 'settled'}
    >
      <Collapsible open={disclosure.open} onOpenChange={disclosure.setOpen}>
        <CollapsibleTrigger asChild>
          <button
            type="button"
            className="group/reasoning flex min-h-8 w-full min-w-0 items-center gap-1.5 rounded-md px-1.5 text-left text-chat-preview focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
          >
            <span
              className={cn(
                'flex size-4 shrink-0 items-center justify-center',
                !streaming && '[&_svg]:size-3.5',
                thinkingStyle === 'gemini' && 'text-[var(--ag-thought)]'
              )}
            >
              <NativeChatThinkingGlyph
                style={thinkingStyle}
                live={streaming}
                sparkleClassName="size-3.5"
              />
            </span>
            <span className="shrink-0 transition-colors group-hover/reasoning:text-chat-foreground">
              {streaming
                ? t('components.native-chat.historyThinking', 'Thinking')
                : t('components.native-chat.historyThought', 'Thought')}
            </span>
            {segments.length > 1 ? (
              <span className="shrink-0 rounded-full bg-muted px-1.5 text-xs tabular-nums">
                {t('components.native-chat.thoughtCount', '{{count}} thoughts', {
                  count: segments.length
                })}
              </span>
            ) : null}
            {summary && !disclosure.open ? (
              <span
                data-native-chat-reasoning-preview={streaming ? 'live' : undefined}
                className="min-w-0 truncate"
              >
                {summary}
              </span>
            ) : null}
            <span className="ml-auto flex shrink-0 items-center gap-1.5 pl-2">
              {duration ? <span className="text-chat-command tabular-nums">{duration}</span> : null}
              <NativeChatReasoningChevron />
            </span>
          </button>
        </CollapsibleTrigger>
        <CollapsibleContent animation="height">
          {segments.length > 1 ? (
            <ol className="ml-1.5 divide-y divide-border/50 border-l border-border/60 pl-2">
              {segments.map((segment, index) => (
                <li key={segment.message.id} className="flex min-w-0 py-1">
                  <span className="mt-1.5 text-xs tabular-nums">{index + 1}</span>
                  <div className="min-w-0 flex-1">
                    <NativeChatReasoningBody markdown={segment.markdown} />
                  </div>
                </li>
              ))}
            </ol>
          ) : (
            <NativeChatReplyRevealsContext.Provider value={heldReveals}>
              <NativeChatReasoningBody
                rowKey={disclosureKey}
                markdown={markdown}
                streaming={streaming}
                savedRevision={message.journalRevision}
              />
            </NativeChatReplyRevealsContext.Provider>
          )}
        </CollapsibleContent>
      </Collapsible>
    </div>
  )
}
