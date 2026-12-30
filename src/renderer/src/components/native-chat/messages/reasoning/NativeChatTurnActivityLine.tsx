import { useContext, useId } from 'react'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { useTranslate } from '@/i18n/use-translate'
import type { NativeChatLiveLine } from '../../../../../../shared/native-chat/transcript/row-content/native-chat-live-line'
import { nativeChatReasoningDisclosureKey } from '../../../../../../shared/native-chat/transcript/row-content/native-chat-reasoning-row'
import { formatNativeChatDuration } from '../../../../../../shared/native-chat/transcript/turns/native-chat-turn-status'
import {
  NativeChatHeldTextSessionContext,
  NativeChatReplyRevealsContext,
  NativeChatSaveFallbackContext,
  useNativeChatHeldReveals
} from '../../markdown/native-chat-reply-reveals'
import { useNativeChatElapsedSeconds } from '../../conversation/turns/use-native-chat-elapsed-seconds'
import { NativeChatTurnControlsContext } from '../actions/native-chat-turn-controls-context'
import { useNativeChatDisclosure } from '../disclosure/native-chat-disclosure-store'
import type { NativeChatTranscriptRowContext } from '../rows/NativeChatTranscriptRow'
import { describeNativeChatLiveStatus } from './live-status/native-chat-live-status'
import { NativeChatLiveGlyph } from './live-status/NativeChatLiveGlyph'
import { NativeChatLiveStatusRow } from './live-status/NativeChatLiveStatusRow'
import { useNativeChatSilentSeconds } from './live-status/use-native-chat-silent-seconds'
import { useNativeChatThinkingStyle } from './native-chat-thinking-style'
import {
  NativeChatReasoningBody,
  NativeChatReasoningChevron
} from './NativeChatReasoningDisclosure'

function StageClock({ since }: { since: number | null }): React.JSX.Element | null {
  const seconds = useNativeChatElapsedSeconds(since, true)
  // Most steps end within a second; a "0s" on each would only flicker.
  return seconds < 1 ? null : <>· {formatNativeChatDuration(seconds)}</>
}

/** The running turn's only status line: every agent uses the same words, place and clock. */
export function NativeChatTurnActivityLine({
  line,
  context,
  startedAt
}: {
  line: NativeChatLiveLine
  /** The transcript's, so reasoning held while the window was hidden is drawn at once too. */
  context?: Pick<
    NativeChatTranscriptRowContext,
    'agentName' | 'heldTextSession' | 'savesAsRepliesGrow' | 'turnStatuses'
  >
  /** The live turn's start, for a stage that names no start of its own. */
  startedAt?: number | null
}): React.JSX.Element {
  const t = useTranslate()
  const thinkingStyle = useNativeChatThinkingStyle()
  const { stop } = useContext(NativeChatTurnControlsContext)
  const agentName = context?.agentName ?? t('components.native-chat.status.agent', 'the agent')
  const status = describeNativeChatLiveStatus(line, agentName, t)
  const silentSeconds = useNativeChatSilentSeconds(
    line,
    // A tool already streaming output was not silent since it began.
    line.activeTool && !line.activeTool.result ? (line.activeTool.since ?? null) : null,
    status.silence !== undefined
  )
  const label = ((silentSeconds > 0 && status.quietLabel) || status.label).replace(
    /\s*(?:…|\.{3})\s*$/u,
    ''
  )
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
  const since =
    status.since === undefined
      ? undefined
      : (status.since ?? startedAt ?? context?.turnStatuses?.active?.startedAt ?? null)

  return (
    <Collapsible
      open={open}
      onOpenChange={disclosure.setOpen}
      data-native-chat-thinking={thinkingStyle}
    >
      <div
        className="group/reasoning relative rounded-md"
        data-native-chat-turn-activity="true"
        data-state={open ? 'open' : 'closed'}
      >
        <div id={labelId}>
          <NativeChatLiveStatusRow
            glyph={
              <NativeChatLiveGlyph
                look={
                  silentSeconds > 0 && thinkingStyle === 'gpt'
                    ? { phase: 'idle', variant: 'blink' }
                    : status.look
                }
              />
            }
            label={label}
            aside={
              (status.note ? `· ${status.note}` : null) ??
              (since === undefined ? null : (
                <StageClock key={`${status.label}:${since}`} since={since} />
              ))
            }
            detail={open ? undefined : status.detail}
            code={status.code}
            trailing={reasoning ? <NativeChatReasoningChevron /> : null}
          >
            {silentSeconds > 0 ? (
              <div
                className="relative z-1 text-chat-preview text-chat-foreground-faint"
                data-native-chat-live-silence=""
              >
                {status.silence === 'output'
                  ? t(
                      'components.native-chat.status.noOutputFor',
                      'No new output for {{duration}}',
                      { duration: formatNativeChatDuration(silentSeconds) }
                    )
                  : t(
                      'components.native-chat.status.noContentFor',
                      'Nothing new for {{duration}}',
                      {
                        duration: formatNativeChatDuration(silentSeconds)
                      }
                    )}
                {stop ? (
                  <>
                    {' · '}
                    <button
                      type="button"
                      onClick={stop}
                      className="rounded-sm text-chat-foreground underline underline-offset-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      {t('components.native-chat.status.stop', 'Stop')}
                    </button>
                  </>
                ) : null}
              </div>
            ) : null}
          </NativeChatLiveStatusRow>
        </div>
        {reasoning ? (
          <CollapsibleTrigger asChild>
            <button
              type="button"
              aria-labelledby={labelId}
              className="absolute inset-0 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
            />
          </CollapsibleTrigger>
        ) : null}
      </div>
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
