import {
  NativeChatHeldTextSessionContext,
  NativeChatReplyRevealsContext,
  NativeChatSaveFallbackContext,
  useNativeChatHeldReveals
} from '../../markdown/native-chat-reply-reveals'
import type { NativeChatTranscriptRowContext } from '../rows/NativeChatTranscriptRow'
import { useId } from 'react'
import { Sparkles } from 'lucide-react'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { cn } from '@/lib/class-names'
import { translate } from '@/i18n/i18n'
import { useTranslate, type Translate } from '@/i18n/use-translate'
import type { NativeChatLiveLine } from '../../../../../../shared/native-chat/transcript/row-content/native-chat-live-line'
import { nativeChatReasoningDisclosureKey } from '../../../../../../shared/native-chat/transcript/row-content/native-chat-reasoning-row'
import {
  describeNativeChatActiveTurnLabel,
  type NativeChatActiveTurnLabel
} from '../../../../../../shared/native-chat/transcript/turns/native-chat-turn-status'
import {
  NativeChatReasoningBody,
  NativeChatReasoningChevron
} from './NativeChatReasoningDisclosure'
import { useNativeChatDisclosure } from '../disclosure/native-chat-disclosure-store'
import { NativeChatThinkingGlyph } from './NativeChatThinkingGlyph'
import {
  NativeChatThinkingStyleContext,
  nativeChatThinkingLabel,
  useNativeChatThinkingStyle
} from './native-chat-thinking-style'

// Literal keys with literal fallbacks: a dynamic key registers no catalog reference.
function statusLabel(
  key: Extract<NativeChatActiveTurnLabel, { source: 'status' }>['key'],
  t: Translate = translate
): string {
  switch (key) {
    case 'thinking':
      return t('components.native-chat.status.thinking', 'Thinking')
    case 'stopping':
      return t('components.native-chat.status.stopping', 'Stopping…')
    case 'working':
      return t('components.native-chat.status.working', 'Working…')
  }
}

const WAITING_FOR_PREFIX = 'Waiting for '

function providerActivityLabel(text: string, t: Translate = translate): string {
  switch (text) {
    case 'Drafting a response':
      return t('components.native-chat.status.activity.draftingResponse', 'Drafting a response')
    case 'Updating the plan':
      return t('components.native-chat.status.activity.updatingPlan', 'Updating the plan')
    case 'Thinking through the request':
      return t(
        'components.native-chat.status.activity.thinkingRequest',
        'Thinking through the request'
      )
    case 'Running a command':
      return t('components.native-chat.status.activity.runningCommand', 'Running a command')
    case 'Editing files':
      return t('components.native-chat.status.activity.editingFiles', 'Editing files')
    case 'Using an external tool':
      return t('components.native-chat.status.activity.usingExternalTool', 'Using an external tool')
    case 'Reviewing tool results':
      return t(
        'components.native-chat.status.activity.reviewingToolResults',
        'Reviewing tool results'
      )
    case 'Coordinating with another agent':
      return t(
        'components.native-chat.status.activity.coordinatingAgent',
        'Coordinating with another agent'
      )
    case 'Searching the web':
      return t('components.native-chat.status.activity.searchingWeb', 'Searching the web')
    case 'Inspecting an image':
      return t('components.native-chat.status.activity.inspectingImage', 'Inspecting an image')
    case 'Generating an image':
      return t('components.native-chat.status.activity.generatingImage', 'Generating an image')
    case 'Reviewing changes':
      return t('components.native-chat.status.activity.reviewingChanges', 'Reviewing changes')
    case 'Compacting the conversation':
      return t(
        'components.native-chat.status.activity.compactingConversation',
        'Compacting the conversation'
      )
    case 'Processing workspace guidance':
      return t(
        'components.native-chat.status.activity.processingGuidance',
        'Processing workspace guidance'
      )
    case 'Waiting':
      return t('components.native-chat.status.activity.waiting', 'Waiting')
    default:
      if (text.startsWith(WAITING_FOR_PREFIX)) {
        return t('components.native-chat.status.activity.waitingFor', 'Waiting for {{value0}}', {
          value0: text.slice(WAITING_FOR_PREFIX.length)
        })
      }
      return text
  }
}

/** Keep the clock in the turn bar; this tail shows activity or discloses open reasoning. */
export function NativeChatTurnActivityLine({
  line,
  context
}: {
  line: NativeChatLiveLine
  /** The transcript's, so reasoning held while the window was hidden is drawn at once too. */
  context?: Pick<NativeChatTranscriptRowContext, 'heldTextSession' | 'savesAsRepliesGrow'>
}): React.JSX.Element {
  const t = useTranslate()
  const resolved = describeNativeChatActiveTurnLabel(line)
  const thinkingStyle = useNativeChatThinkingStyle(line.reasoning?.message)
  const label =
    resolved.source === 'activity'
      ? providerActivityLabel(resolved.text, t)
      : resolved.key === 'stopping'
        ? statusLabel(resolved.key, t)
        : (nativeChatThinkingLabel(thinkingStyle, true, t) ?? statusLabel(resolved.key, t))
  const { reasoning } = line
  // The finished row reads this key too, so a block opened here lands open once it ends.
  const disclosureKey = reasoning
    ? nativeChatReasoningDisclosureKey(reasoning.message.id)
    : undefined
  const disclosure = useNativeChatDisclosure(disclosureKey, false)
  const open = reasoning !== null && disclosure.open
  const labelId = useId()
  // The body unmounts when collapsed; this line outlives it, so its reveal resumes on reopening.
  const heldReveals = useNativeChatHeldReveals(disclosureKey)

  const isGemini = thinkingStyle === 'gemini'

  return (
    <Collapsible
      open={open}
      onOpenChange={disclosure.setOpen}
      data-native-chat-thinking={thinkingStyle}
    >
      {/* Keep one live region so label changes announce; overlay its trigger and place reasoning outside it. */}
      <div
        className={cn(
          'group/reasoning relative flex min-h-7 items-center gap-2 rounded-md px-1 text-sm leading-relaxed text-chat-foreground-faint transition-colors',
          reasoning && 'hover:bg-accent/20'
        )}
        data-native-chat-turn-activity="true"
        data-state={open ? 'open' : 'closed'}
        aria-live="polite"
        aria-atomic="true"
      >
        {isGemini ? (
          <span className="flex size-4 shrink-0 items-center justify-center text-[var(--ag-accent)]">
            <Sparkles aria-hidden className="size-3.5 animate-pulse motion-reduce:animate-none" />
          </span>
        ) : (
          <span className="flex size-4 shrink-0 items-center justify-center text-[var(--chat-tool-read)]">
            <NativeChatThinkingGlyph
              style={thinkingStyle}
              live
              sparkleClassName="native-chat-tool-run-sparkle size-3.5"
            />
          </span>
        )}
        <span
          id={labelId}
          data-task-working-shimmer={isGemini ? '' : undefined}
          data-native-chat-tool-run-shimmer={isGemini ? undefined : ''}
          className={cn(
            'min-w-0 truncate text-sm font-medium',
            isGemini ? 'text-[var(--ag-accent)]' : 'native-chat-tool-run-shimmer'
          )}
        >
          {label}
        </span>
        {reasoning ? (
          <>
            <NativeChatReasoningChevron />
            <CollapsibleTrigger asChild>
              <button
                type="button"
                aria-labelledby={labelId}
                className="absolute inset-0 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
              />
            </CollapsibleTrigger>
          </>
        ) : null}
      </div>
      {reasoning ? (
        <CollapsibleContent>
          <NativeChatThinkingStyleContext value={thinkingStyle}>
            <NativeChatReplyRevealsContext.Provider value={heldReveals}>
              <NativeChatHeldTextSessionContext.Provider value={context?.heldTextSession}>
                <NativeChatSaveFallbackContext.Provider
                  value={context?.savesAsRepliesGrow ?? false}
                >
                  <NativeChatReasoningBody
                    rowKey={disclosureKey}
                    markdown={reasoning.markdown}
                    streaming
                    savedRevision={reasoning.message.journalRevision}
                  />
                </NativeChatSaveFallbackContext.Provider>
              </NativeChatHeldTextSessionContext.Provider>
            </NativeChatReplyRevealsContext.Provider>
          </NativeChatThinkingStyleContext>
        </CollapsibleContent>
      ) : null}
    </Collapsible>
  )
}
