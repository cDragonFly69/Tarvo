import { AgentCompactingGlyph } from './AgentCompactingGlyph'
import { ThinkingIcon, ThinkingVisibleContext } from './NativeChatThinkingGlyph'
import { GrokBuildLiveActivity } from '../../grok/GrokBuildLiveActivity'
import {
  resolveNativeChatLiveLineLook,
  resolveNativeChatToolRunLook
} from './native-chat-activity-phase'
import { DeepSeekActivity } from './DeepSeekActivity'
import {
  NativeChatHeldTextSessionContext,
  NativeChatReplyRevealsContext,
  NativeChatSaveFallbackContext,
  useNativeChatHeldReveals
} from '../../markdown/native-chat-reply-reveals'
import type { NativeChatTranscriptRowContext } from '../rows/NativeChatTranscriptRow'
import { useContext, useId, useMemo } from 'react'
import { Sparkles } from 'lucide-react'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { cn } from '@/lib/class-names'
import { useTranslate } from '@/i18n/use-translate'
import type { NativeChatLiveLine } from '../../../../../../shared/native-chat/transcript/row-content/native-chat-live-line'
import { nativeChatReasoningDisclosureKey } from '../../../../../../shared/native-chat/transcript/row-content/native-chat-reasoning-row'
import {
  describeNativeChatActiveTurnLabel,
  formatNativeChatDuration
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

import {
  antigravityActiveLabel,
  nativeChatProviderActivityLabel,
  nativeChatTurnStatusLabel
} from './native-chat-activity-labels'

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
  const visible = useContext(ThinkingVisibleContext)
  const resolved = describeNativeChatActiveTurnLabel(line)
  const thinkingStyle = useNativeChatThinkingStyle()
  const phasedThought = hasPhasedThinkingIcon(thinkingStyle)
  const deepSeek = thinkingStyle === 'deepseek'
  const plainThought = phasedThought || deepSeek
  const isGemini = thinkingStyle === 'gemini'
  const activityLook =
    phasedThought && line.activeTool && resolved.source === 'status' && resolved.key === 'working'
      ? resolveNativeChatToolRunLook([line.activeTool.block], { activeTurnIsWorking: true })
      : resolveNativeChatLiveLineLook(resolved, { thinking: line.thinking })
  const activityPhase = activityLook?.phase ?? null
  const { reasoning } = line
  const label = isGemini
    ? antigravityActiveLabel(
        resolved,
        activityPhase,
        reasoning !== null,
        line.activeTool != null,
        t
      )
    : resolved.source === 'activity'
      ? nativeChatProviderActivityLabel(resolved.text, t)
      : resolved.key !== 'thinking'
        ? nativeChatTurnStatusLabel(resolved.key, t)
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
          <span className="flex size-4.5 shrink-0 items-center justify-center text-[var(--ag-accent)]">
            {activityPhase === 'compacting' && !line.stopping ? (
              <AgentCompactingGlyph agentStyle="gemini" visible={visible} />
            ) : (
              <Sparkles
                aria-hidden
                className="native-chat-thinking-pulse size-3.5 motion-reduce:animate-none"
              />
            )}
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
        compacting={activityPhase === 'compacting'}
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
                compacting={activityPhase === 'compacting'}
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
                variant={activityLook?.variant}
                actionHint={activityLook?.actionHint}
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
