import { cn } from '@/lib/class-names'
import { NativeChatThinkingMotion } from './NativeChatThinkingMotion'
import { GrokBuildReasoningFold } from '../../grok/GrokBuildReasoningFold'
import { DeepSeekAnalysis, DeepSeekReasoningStatus } from './DeepSeekActivity'
import { ChevronDown } from 'lucide-react'
import { useInWorkLogList } from '../../tools/runs/WorkLog'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { agentMessagePreviewLine } from '../../../../../../shared/agent-session/view/messages/agent-message-preview-line'
import { useTranslate } from '@/i18n/use-translate'
import type { NativeChatMessage } from '../../../../../../shared/native-chat/native-chat-types'
import {
  nativeChatReasoningDisclosureKey,
  nativeChatReasoningHeadline
} from '../../../../../../shared/native-chat/transcript/row-content/native-chat-reasoning-row'
import {
  NativeChatReasoningBody,
  NativeChatReasoningChevron
} from './NativeChatReasoningDisclosure'
import { NativeChatThinkingGlyph } from './NativeChatThinkingGlyph'
import { nativeChatThinkingLabel, useNativeChatThinkingStyle } from './native-chat-thinking-style'
import { useNativeChatDisclosure } from '../disclosure/native-chat-disclosure-store'
import {
  NativeChatReplyRevealsContext,
  useNativeChatHeldReveals
} from '../../markdown/native-chat-reply-reveals'

function firstSentence(markdown: string): string {
  return agentMessagePreviewLine(markdown).line.split(/(?<=[。！？]|[.!?](?=\s))/u, 1)[0] ?? ''
}

const MAX_LIVE_PREVIEW_CHARS = 120

/** Latest non-empty thought line for immediate streaming feedback while collapsed. */
export function liveReasoningPreview(markdown: string): string {
  const lines = markdown.split(/\r?\n/u)
  for (let index = lines.length - 1; index >= 0; index--) {
    const cleaned = lines[index]!.replace(/^\s*(?:#{1,6}\s+|[-*+]\s+|\d+\.\s+|>\s+)/u, '')
      .replace(/[*_`~]+/gu, '')
      .replace(/\s+/gu, ' ')
      .trim()
    if (cleaned.length > 0) {
      return cleaned.length > MAX_LIVE_PREVIEW_CHARS
        ? `${cleaned.slice(0, MAX_LIVE_PREVIEW_CHARS - 1)}…`
        : cleaned
    }
  }
  return ''
}

type ThoughtSegment = { message: NativeChatMessage; markdown: string }

function historyPreview(history: readonly ThoughtSegment[]): string {
  for (let index = history.length - 1; index >= 0; index--) {
    const preview = firstSentence(history[index]!.markdown)
    if (preview) {
      return preview
    }
  }
  return ''
}

export function NativeChatReasoningRow({
  message,
  markdown,
  history,
  turnIsWorking = false
}: {
  message: Pick<
    NativeChatMessage,
    'id' | 'role' | 'state' | 'completedAt' | 'timestamp' | 'journalRevision' | 'model' | 'provider'
  >
  markdown: string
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
  const label = t('components.native-chat.reasoning', 'Reasoning')
  const fact = nativeChatReasoningHeadline(message, { live: turnIsWorking })
  const streaming = turnIsWorking && message.state !== 'completed'
  const livePreview =
    !history && streaming && !disclosure.open ? liveReasoningPreview(markdown) : ''
  const summary = history ? historyPreview(history) : streaming ? '' : firstSentence(markdown)
  const headline = history
    ? streaming
      ? t('components.native-chat.historyThinking', 'Thinking')
      : t('components.native-chat.historyThought', 'Thought')
    : thinkingStyle === 'gemini'
      ? nativeChatThinkingLabel(
          thinkingStyle,
          streaming,
          t,
          fact.kind === 'thoughtFor' ? fact.duration : undefined
        )
      : summary ||
        (!streaming && fact.kind === 'reasoning'
          ? label
          : nativeChatThinkingLabel(
              thinkingStyle,
              streaming,
              t,
              fact.kind === 'thoughtFor' ? fact.duration : undefined
            ))

  const body =
    history && history.length > 1 ? (
      <ol className="ml-1.5 divide-y divide-border/50 border-l border-border/60 pl-2">
        {history.map((segment, index) => (
          <li key={segment.message.id} className="flex min-w-0 py-1">
            <span className="mt-1.5 text-xs tabular-nums text-chat-foreground-faint">
              {index + 1}
            </span>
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
    )
  if (!history && thinkingStyle === 'deepseek') {
    if (inWorkLog) {
      return body
    }
    return (
      <Collapsible
        data-native-chat-thinking={thinkingStyle}
        data-native-chat-reasoning-id={message.id}
        data-native-chat-reasoning-state={streaming ? 'live' : 'settled'}
        open={disclosure.open}
        onOpenChange={disclosure.setOpen}
      >
        <CollapsibleTrigger asChild>
          <button
            type="button"
            className="group flex min-h-6 w-full min-w-0 items-center gap-1.5 text-chat-summary text-chat-foreground-faint hover:text-chat-foreground"
          >
            <span className="shrink-0">
              <DeepSeekReasoningStatus
                startedAt={message.timestamp}
                completedAt={message.completedAt}
                live={streaming}
              />
            </span>
            {livePreview ? (
              <span
                data-native-chat-reasoning-preview="live"
                className="min-w-0 flex-1 truncate text-left text-xs text-chat-foreground-faint/80"
              >
                {livePreview}
              </span>
            ) : null}
            <ChevronDown
              aria-hidden
              className="size-3.5 shrink-0 group-data-[state=open]:rotate-180"
            />
          </button>
        </CollapsibleTrigger>
        <CollapsibleContent animation="height">
          {streaming ? body : <DeepSeekAnalysis thought>{body}</DeepSeekAnalysis>}
        </CollapsibleContent>
      </Collapsible>
    )
  }
  if (thinkingStyle === 'grok') {
    const thoughtSeconds =
      !history &&
      fact.kind === 'thoughtFor' &&
      message.completedAt != null &&
      message.timestamp != null
        ? Math.max(1, (message.completedAt - message.timestamp) / 1000)
        : null
    return (
      <div
        className="min-w-0 text-sm text-chat-foreground-faint"
        data-native-chat-thinking={thinkingStyle}
        data-native-chat-reasoning-id={message.id}
        data-native-chat-reasoning-state={streaming ? 'live' : 'settled'}
      >
        <GrokBuildReasoningFold
          open={disclosure.open}
          onOpenChange={disclosure.setOpen}
          seconds={thoughtSeconds}
        >
          {body}
        </GrokBuildReasoningFold>
      </div>
    )
  }
  return (
    <div
      className="min-w-0 text-sm text-chat-foreground-faint"
      data-native-chat-thinking={thinkingStyle}
      data-native-chat-reasoning-id={message.id}
      data-native-chat-reasoning-state={streaming ? 'live' : 'settled'}
    >
      <Collapsible open={disclosure.open} onOpenChange={disclosure.setOpen}>
        <CollapsibleTrigger asChild>
          <button
            type="button"
            className={cn(
              'group/reasoning flex min-h-6 w-full min-w-0 items-center gap-1.5 rounded-md py-0.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
              // In a work log it is one row among the tool rows, on their columns.
              history && 'px-1.5'
            )}
          >
            {history || headline === label ? null : <span className="sr-only">{label}: </span>}
            {streaming && thinkingStyle !== 'gemini' ? (
              <>
                <span className="shrink-0">
                  <NativeChatThinkingMotion label={headline} />
                </span>
                {livePreview ? (
                  <span
                    data-native-chat-reasoning-preview="live"
                    className="min-w-0 flex-1 truncate text-xs text-chat-foreground-faint/80"
                  >
                    {livePreview}
                  </span>
                ) : null}
              </>
            ) : (
              <>
                {history || thinkingStyle === 'gemini' ? (
                  <span
                    className={
                      thinkingStyle === 'gemini'
                        ? 'flex size-4 shrink-0 items-center justify-center text-[var(--ag-thought)]'
                        : 'shrink-0'
                    }
                  >
                    <NativeChatThinkingGlyph
                      style={thinkingStyle}
                      live={streaming}
                      sparkleClassName="size-3.5"
                    />
                  </span>
                ) : null}
                <span
                  className={cn(
                    'text-chat-foreground-faint transition-colors group-hover/reasoning:text-chat-foreground',
                    history ? 'text-chat-preview' : 'text-sm leading-relaxed',
                    livePreview || history ? 'shrink-0' : 'min-w-0 truncate'
                  )}
                >
                  {headline}
                </span>
                {livePreview ? (
                  <span
                    data-native-chat-reasoning-preview="live"
                    className="min-w-0 flex-1 truncate text-xs text-chat-foreground-faint/80"
                  >
                    {livePreview}
                  </span>
                ) : null}
                {history && history.length > 1 ? (
                  <span className="shrink-0 rounded-full bg-muted px-1.5 text-xs tabular-nums text-chat-foreground-faint">
                    {t('components.native-chat.thoughtCount', '{{count}} thoughts', {
                      count: history.length
                    })}
                  </span>
                ) : null}
                {history ? (
                  <span className="min-w-0 flex-1 truncate text-chat-preview text-chat-foreground-faint">
                    {summary}
                  </span>
                ) : null}
              </>
            )}
            <NativeChatReasoningChevron />
          </button>
        </CollapsibleTrigger>
        <CollapsibleContent animation="height">{body}</CollapsibleContent>
      </Collapsible>
    </div>
  )
}
