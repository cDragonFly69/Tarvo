import { ThinkingIcon } from './NativeChatThinkingGlyph'
import { GrokBuildLiveActivity } from '../../grok/GrokBuildLiveActivity'
import { resolveNativeChatLiveLinePhase } from './native-chat-activity-phase'
import { DeepSeekActivity } from './DeepSeekActivity'
import {
  NativeChatHeldTextSessionContext,
  NativeChatReplyRevealsContext,
  NativeChatSaveFallbackContext,
  useNativeChatHeldReveals
} from '../../markdown/native-chat-reply-reveals'
import type { NativeChatTranscriptRowContext } from '../rows/NativeChatTranscriptRow'
import { useId, useMemo } from 'react'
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
import {
  hasPhasedThinkingIcon,
  nativeChatThinkingLabel,
  useNativeChatThinkingStyle
} from './native-chat-thinking-style'
import { useNativeChatElapsedSeconds } from '../../conversation/turns/use-native-chat-elapsed-seconds'
import { ActivityShimmerOverlay } from '../../tools/runs/WorkLog'
import {
  NativeChatActivityPreview,
  nativeChatActivityFirstSentence,
  nativeChatActivityTailLines,
  nativeChatActivityThoughtLines,
  nativeChatToolPreviewEntries,
  type NativeChatActivityPreviewEntry
} from '../../tools/runs/NativeChatActivityPreview'
import { formatNativeChatDuration } from '../../../../../../shared/native-chat/transcript/turns/native-chat-turn-status'

// Literal keys with literal fallbacks: a dynamic key registers no catalog reference.
function statusLabel(key: 'stopping' | 'working', t: Translate = translate): string {
  switch (key) {
    case 'stopping':
      return t('components.native-chat.status.stopping', 'Stopping…')
    case 'working':
      return t('components.native-chat.status.working', 'Thinking…')
  }
}

const WAITING_FOR_PREFIX = 'Waiting for '

function providerActivityLabel(text: string, t: Translate = translate): string {
  switch (text) {
    case 'Drafting a response':
      return t('components.native-chat.status.activity.draftingResponse', 'Responding…')
    case 'Updating the plan':
      return t('components.native-chat.status.activity.updatingPlan', 'Updating the plan')
    case 'Thinking through the request':
      return t('components.native-chat.status.activity.thinkingRequest', 'Thinking…')
    case 'Running a command':
      return t('components.native-chat.status.activity.runningCommand', 'Running a command')
    case 'Editing files':
      return t('components.native-chat.status.activity.editingFiles', 'Editing files')
    case 'Using an external tool':
      return t('components.native-chat.status.activity.usingExternalTool', 'Running tool…')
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
      return t('components.native-chat.status.activity.waiting', 'Thinking…')
    default:
      if (text.startsWith(WAITING_FOR_PREFIX)) {
        return t('components.native-chat.status.activity.waitingFor', 'Waiting for {{value0}}', {
          value0: text.slice(WAITING_FOR_PREFIX.length)
        })
      }
      return text
  }
}

function antigravityActiveLabel(
  resolved: NativeChatActiveTurnLabel,
  hasReasoning: boolean,
  hasActiveTool: boolean,
  t: Translate = translate
): string {
  if (resolved.source === 'status' && resolved.key === 'stopping') {
    return statusLabel('stopping', t)
  }
  if (hasReasoning) {
    return t('components.native-chat.status.antigravityDeepThinking', 'Thinking deeply…')
  }
  if (resolved.source === 'status' && resolved.key === 'thinking') {
    return t('components.native-chat.status.antigravityThinking', 'Thinking…')
  }
  if (resolved.source === 'activity') {
    return providerActivityLabel(resolved.text, t)
  }
  return hasActiveTool
    ? t('components.native-chat.status.antigravityRunningTool', 'Running tool…')
    : t('components.native-chat.status.antigravityWaiting', 'Thinking…')
}

/** Live tail: the merged thinking summary, or the classic Antigravity starry line. */
export function NativeChatTurnActivityLine({
  line,
  context,
  startedAt
}: {
  line: NativeChatLiveLine
  /** The transcript's, so reasoning held while the window was hidden is drawn at once too. */
  context?: Pick<
    NativeChatTranscriptRowContext,
    'heldTextSession' | 'savesAsRepliesGrow' | 'turnStatuses'
  >
  /** The live turn's start, for the merged summary row's elapsed clock. */
  startedAt?: number | null
}): React.JSX.Element {
  const t = useTranslate()
  const resolved = describeNativeChatActiveTurnLabel(line)
  const thinkingStyle = useNativeChatThinkingStyle()
  const phasedThought = hasPhasedThinkingIcon(thinkingStyle)
  const deepSeek = thinkingStyle === 'deepseek'
  const plainThought = phasedThought || deepSeek
  const isGemini = thinkingStyle === 'gemini'
  const activityPhase = resolveNativeChatLiveLinePhase(resolved, { thinking: line.thinking })
  const { reasoning } = line
  const label = isGemini
    ? antigravityActiveLabel(resolved, reasoning !== null, line.activeTool != null, t)
    : resolved.source === 'activity'
      ? providerActivityLabel(resolved.text, t)
      : resolved.key !== 'thinking'
        ? statusLabel(resolved.key, t)
        : nativeChatThinkingLabel(thinkingStyle, true, t)
  // The finished row reads this key too, so a block opened here lands open once it ends.
  const disclosureKey = reasoning
    ? nativeChatReasoningDisclosureKey(reasoning.message.id)
    : undefined
  const disclosure = useNativeChatDisclosure(disclosureKey, false)
  const open = reasoning !== null && disclosure.open
  const labelId = useId()
  // The body unmounts when collapsed; this line outlives it, so its reveal resumes on reopening.
  const heldReveals = useNativeChatHeldReveals(disclosureKey)
  const clockStartedAt =
    startedAt !== undefined ? startedAt : context?.turnStatuses?.active?.startedAt
  const elapsedSeconds = useNativeChatElapsedSeconds(clockStartedAt ?? null, !line.stopping)
  const durationLabel = !line.stopping ? formatNativeChatDuration(elapsedSeconds) : null
  const reasoningSummary = reasoning ? nativeChatActivityFirstSentence(reasoning.markdown) : ''
  const displayLabel =
    resolved.source === 'status' && resolved.key === 'thinking'
      ? reasoningSummary || label.replace(/\s*…\s*$/u, '')
      : label
  const thinkingPreviewEntries = useMemo<NativeChatActivityPreviewEntry[]>(() => {
    if (!reasoning) {
      return []
    }
    if (isGemini) {
      return nativeChatActivityTailLines(reasoning.markdown, 3).map((text, index) => ({
        kind: 'thought',
        key: `thinking:${index}`,
        text
      }))
    }
    const lines = nativeChatActivityThoughtLines(reasoning.markdown)
    // DeepSeek's live title stays "Deep thinking", so its first thought line is not a duplicate.
    const start = phasedThought && lines[0] === displayLabel ? 1 : 0
    return lines.slice(start).map((text, index) => ({
      kind: 'thought',
      key: `thinking:${index}`,
      text
    }))
  }, [displayLabel, isGemini, phasedThought, reasoning])
  const toolPreviewEntries = useMemo<NativeChatActivityPreviewEntry[]>(() => {
    if (!isGemini || line.thinking || !line.activeTool) {
      return []
    }
    return nativeChatToolPreviewEntries(line.activeTool, t)
  }, [isGemini, line.activeTool, line.thinking, t])
  const previewEntries =
    thinkingPreviewEntries.length > 0 ? thinkingPreviewEntries : toolPreviewEntries

  if (isGemini) {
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
          <span className="flex size-4 shrink-0 items-center justify-center text-[var(--ag-accent)]">
            <Sparkles
              aria-hidden
              className="native-chat-thinking-pulse size-3.5 motion-reduce:animate-none"
            />
          </span>
          <span
            id={labelId}
            data-task-working-shimmer=""
            className="min-w-0 truncate text-sm font-medium text-[var(--ag-accent)]"
          >
            {label}
            {durationLabel ? (
              <span className="ml-1 font-normal text-chat-time tabular-nums">
                · {durationLabel}
              </span>
            ) : null}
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
        <NativeChatActivityPreview
          entries={previewEntries}
          open={!open}
          plainThought
          className="ps-7"
        />
        {reasoning ? (
          <CollapsibleContent>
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
          </CollapsibleContent>
        ) : null}
      </Collapsible>
    )
  }

  if (thinkingStyle === 'grok') {
    return (
      <GrokBuildLiveActivity
        label={displayLabel}
        labelId={labelId}
        live={!line.stopping}
        seconds={line.stopping ? null : elapsedSeconds}
        open={open}
        onOpenChange={disclosure.setOpen}
        reasoning={reasoning}
        disclosureKey={disclosureKey}
        heldReveals={heldReveals}
        context={context}
      />
    )
  }

  return (
    <Collapsible
      open={open}
      onOpenChange={disclosure.setOpen}
      data-native-chat-thinking={thinkingStyle}
    >
      {/* Keep one live region so label changes announce; overlay its trigger and place reasoning outside it. */}
      <div
        className={cn(
          'group/reasoning relative flex min-h-6 min-w-0 items-center gap-2 rounded-md px-1 text-chat-summary text-chat-foreground-faint transition-colors',
          deepSeek && 'px-0',
          reasoning && 'hover:bg-accent/20'
        )}
        data-native-chat-turn-activity="true"
        data-native-chat-activity-summary="thinking"
        data-state={open ? 'open' : 'closed'}
        aria-live="polite"
        aria-atomic="true"
      >
        {deepSeek ? (
          <span id={labelId} className="min-w-0 truncate">
            {line.stopping ? (
              displayLabel
            ) : (
              <DeepSeekActivity
                live
                seconds={elapsedSeconds}
                activity={
                  resolved.source === 'status' && resolved.key === 'thinking' ? undefined : label
                }
              />
            )}
          </span>
        ) : (
          <>
            <span className="flex size-4.5 shrink-0 items-center justify-center text-chat-foreground-faint">
              <ThinkingIcon
                agentStyle={thinkingStyle}
                live={!line.stopping && activityPhase !== null}
                phase={activityPhase ?? 'reasoning'}
              />
            </span>
            <span id={labelId} className="min-w-0 truncate">
              {line.stopping ? (
                displayLabel
              ) : (
                <span className="relative inline-block overflow-hidden align-bottom">
                  {displayLabel}
                  <ActivityShimmerOverlay>{displayLabel}</ActivityShimmerOverlay>
                </span>
              )}
              {durationLabel ? (
                <span className="ml-1 font-normal text-chat-time tabular-nums">
                  · {durationLabel}
                </span>
              ) : null}
            </span>
          </>
        )}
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
      <NativeChatActivityPreview
        entries={thinkingPreviewEntries}
        open={!open}
        plainThought={plainThought}
        className={deepSeek ? 'ps-6' : plainThought ? 'ps-7.5' : 'ps-7'}
      />
      {reasoning ? (
        <CollapsibleContent>
          <NativeChatReplyRevealsContext.Provider value={heldReveals}>
            <NativeChatHeldTextSessionContext.Provider value={context?.heldTextSession}>
              <NativeChatSaveFallbackContext.Provider value={context?.savesAsRepliesGrow ?? false}>
                <NativeChatReasoningBody
                  rowKey={disclosureKey}
                  markdown={reasoning.markdown}
                  streaming
                  savedRevision={reasoning.message.journalRevision}
                />
              </NativeChatSaveFallbackContext.Provider>
            </NativeChatHeldTextSessionContext.Provider>
          </NativeChatReplyRevealsContext.Provider>
        </CollapsibleContent>
      ) : null}
    </Collapsible>
  )
}
