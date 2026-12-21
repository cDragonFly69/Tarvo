import { NativeChatThinkingMotion } from './NativeChatThinkingMotion'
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

export function NativeChatReasoningRow({
  message,
  markdown,
  turnIsWorking = false
}: {
  message: Pick<
    NativeChatMessage,
    'id' | 'role' | 'state' | 'completedAt' | 'timestamp' | 'journalRevision' | 'model' | 'provider'
  >
  markdown: string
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
  const summary = streaming
    ? ''
    : agentMessagePreviewLine(markdown).line.split(/(?<=[。！？]|[.!?](?=\s))/u, 1)[0]
  const headline =
    thinkingStyle === 'gemini'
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

  const body = (
    <NativeChatReplyRevealsContext.Provider value={heldReveals}>
      <NativeChatReasoningBody
        rowKey={disclosureKey}
        markdown={markdown}
        streaming={streaming}
        savedRevision={message.journalRevision}
      />
    </NativeChatReplyRevealsContext.Provider>
  )
  if (thinkingStyle === 'deepseek') {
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
            className="group flex min-h-6 items-center gap-1 text-chat-summary text-chat-foreground-faint hover:text-chat-foreground"
          >
            <DeepSeekReasoningStatus
              startedAt={message.timestamp}
              completedAt={message.completedAt}
              live={streaming}
            />
            <ChevronDown aria-hidden className="size-3.5 group-data-[state=open]:rotate-180" />
          </button>
        </CollapsibleTrigger>
        <CollapsibleContent animation="height">
          {streaming ? body : <DeepSeekAnalysis thought>{body}</DeepSeekAnalysis>}
        </CollapsibleContent>
      </Collapsible>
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
            className="group/reasoning flex min-h-6 w-full min-w-0 items-center gap-1.5 rounded-md py-0.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
          >
            {headline === label ? null : <span className="sr-only">{label}: </span>}
            {streaming && thinkingStyle !== 'gemini' ? (
              <NativeChatThinkingMotion label={headline} />
            ) : (
              <>
                {thinkingStyle === 'gemini' ? (
                  <span className="flex size-4 shrink-0 items-center justify-center text-[var(--ag-thought)]">
                    <NativeChatThinkingGlyph
                      style={thinkingStyle}
                      live={streaming}
                      sparkleClassName="size-3.5"
                    />
                  </span>
                ) : null}
                <span className="min-w-0 truncate text-sm leading-relaxed text-chat-foreground-faint transition-colors group-hover/reasoning:text-chat-foreground">
                  {headline}
                </span>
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
