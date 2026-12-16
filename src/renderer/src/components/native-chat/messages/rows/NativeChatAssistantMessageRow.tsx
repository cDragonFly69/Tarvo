import { useContext } from 'react'
import { NativeChatInSubagentSheet } from '../../subagents/native-chat-subagent-sheet-context'
import { cn } from '@/lib/class-names'
import { quietBotAnswer } from '../../../../../../shared/bot-quiet-result'
import { NativeChatBotAnswerContext } from './native-chat-bot-answer-context'
import { nativeChatAgentRowWords } from './native-chat-message-row-words'
import type { NativeChatMessage } from '../../../../../../shared/native-chat/native-chat-types'
import type { deriveNativeChatRowContent } from '../../../../../../shared/native-chat/transcript/row-content/native-chat-row-content'
import type { MessageRowProps } from './NativeChatMessageRow'
import { withLegacyNativeChatIdeasAsList } from '../../../../../../shared/native-chat/visuals/native-chat-visual-directive'
import { NativeChatPacedMarkdown } from '../../markdown/NativeChatPacedMarkdown'
import { NATIVE_CHAT_QUOTE_SOURCE_PROPS } from '../../../../../../shared/native-chat/input/quotes/native-chat-quote-selection'
import { NativeChatToolRun } from '../../tools/runs/NativeChatToolRun'
import { useBotForWorkspace } from '../../../bots/bot-workspace'
import { useNativeChatVisualOwner } from '../../media/visuals/native-chat-visual-owner'
import {
  NativeChatCodeBlock,
  NativeChatPlainCodeBlock
} from '../../markdown/code/NativeChatCodeBlock'
import { NativeChatAgentControls } from '../actions/NativeChatAgentControls'
import { NativeChatImageAttachments } from '../../media/images/NativeChatImageAttachments'
import { NativeChatForkAction } from '../actions/NativeChatForkAction'
import type { useNativeChatWorkRun } from '../../tools/runs/use-native-chat-work-run'
import { useTranslate } from '@/i18n/use-translate'
import { NativeChatGalleryMessageContext } from '../../media/images/gallery/native-chat-image-gallery-context'
import { useNativeChatReplyTranslation } from '../../translation/NativeChatReplyTranslation'
import { NativeChatTranslationWipe } from '../../translation/NativeChatTranslationWipe'
import {
  NativeChatThinkingStyleContext,
  useNativeChatThinkingStyle
} from '../reasoning/native-chat-thinking-style'

function messageIsStreaming(
  message: NativeChatMessage,
  working: boolean | undefined,
  trailing: boolean | undefined
): boolean {
  return (
    message.role === 'assistant' &&
    working === true &&
    trailing === true &&
    message.blocks.at(-1)?.type === 'text'
  )
}

export function NativeChatAssistantMessageRow({
  props,
  content,
  run,
  rowRef,
  scrollToTop
}: {
  props: MessageRowProps
  content: ReturnType<typeof deriveNativeChatRowContent>
  run: ReturnType<typeof useNativeChatWorkRun>
  rowRef: React.RefObject<HTMLDivElement | null>
  scrollToTop: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const {
    message,
    activeTurnIsWorking,
    trailingRun,
    continuesTurn = false,
    endsResponse,
    latestResponse = true,
    actionsHang = false,
    runtimeContext,
    fork
  } = props
  const { prose, hasImages } = content
  const toolRun = toolRunProps(props, content, run)
  const thinkingStyle = useNativeChatThinkingStyle(message)
  const isSystem = message.role === 'system'
  // The same words slot construction chooses the turn's action holder by; Copy needs them.
  const words = nativeChatAgentRowWords(message, t)
  const streaming = messageIsStreaming(message, activeTurnIsWorking, trailingRun)
  const visualOwner = useNativeChatVisualOwner()
  const inBotHome = useBotForWorkspace(visualOwner?.worktreeId ?? null) !== null
  const inBotChat = useContext(NativeChatBotAnswerContext) || inBotHome
  const quiet = quietBotAnswer(words, {
    botAnswer: inBotChat && message.role === 'assistant',
    streaming,
    inAutomationTurn: props.inAutomationTurn === true,
    inActingTurn: props.inActingTurn === true
  })
  const shownWords = withLegacyNativeChatIdeasAsList(quiet.words)
  const isIntermediateProcess =
    message.role === 'assistant' &&
    !isSystem &&
    (continuesTurn || (activeTurnIsWorking === true && toolRun !== null))
  // Hide controls on system asides and the still-working frontier, where more content may arrive. In
  // a turn they belong to its holder, which may draw only images when folding hid its words.
  // A subagent's sheet is read-only history: its rows offer no turn actions.
  const inSheet = useContext(NativeChatInSubagentSheet)
  const showControls =
    !isSystem &&
    !inSheet &&
    (endsResponse ?? (words.length > 0 && !continuesTurn)) &&
    (words.length > 0 || hasImages) &&
    activeTurnIsWorking !== true

  const translation = useNativeChatReplyTranslation(
    showControls &&
      message.role === 'assistant' &&
      shownWords &&
      !message.shortened &&
      message.journalRevision !== undefined &&
      visualOwner?.target.kind === 'local'
      ? { sessionId: visualOwner.sessionId, itemId: message.id, revision: message.journalRevision }
      : null,
    latestResponse
  )
  const translated = translation?.text !== undefined
  const body = (
    <>
      <NativeChatImageAttachments
        blocks={prose}
        runtimeContext={runtimeContext}
        enablePreview={runtimeContext !== undefined}
      />
      {shownWords ? (
        <NativeChatTranslationWipe
          translated={translated}
          messageId={message.id}
          thinkingStyle={
            isIntermediateProcess && thinkingStyle !== 'gemini' ? thinkingStyle : undefined
          }
          className={cn(
            !isSystem &&
              (isIntermediateProcess
                ? thinkingStyle === 'gemini'
                  ? 'text-chat-foreground'
                  : 'native-chat-commentary relative ml-1.75 border-l-[1.5px] border-chat-code-border pl-3.25 text-chat-foreground-faint'
                : 'text-chat-foreground-strong')
          )}
        >
          <NativeChatPacedMarkdown
            key={translated ? 'translation' : 'original'}
            rowKey={translated ? `translation:${message.id}` : message.id}
            savedRevision={message.journalRevision}
            content={translation?.text ?? shownWords}
            variant="document"
            className={
              isIntermediateProcess && thinkingStyle !== 'gemini'
                ? 'text-sm leading-relaxed'
                : 'text-sm'
            }
            renderCodeBlock={isSystem ? NativeChatPlainCodeBlock : NativeChatCodeBlock}
            linkifyFilePaths
            {...(isSystem ? {} : NATIVE_CHAT_QUOTE_SOURCE_PROPS)}
            visualMessageId={message.role === 'assistant' && !translated ? message.id : undefined}
            // Only the live turn’s prose frontier can be mid-sentence; structured rows have no per-row streaming flag.
            streaming={streaming}
          />
        </NativeChatTranslationWipe>
      ) : null}
      {quiet.nothingToReport ? (
        <p className="text-xs text-chat-foreground-faint">
          {t('bots.chat.nothingToReport', 'Nothing to report')}
        </p>
      ) : null}
      {/* Tool runs rebuild and reorder their images as reads finish. */}
      {toolRun ? (
        <NativeChatGalleryMessageContext value={null}>
          <NativeChatThinkingStyleContext value={thinkingStyle}>
            <NativeChatToolRun {...toolRun} />
          </NativeChatThinkingStyleContext>
        </NativeChatGalleryMessageContext>
      ) : null}
    </>
  )

  return (
    <div
      ref={rowRef}
      // The context menu offers Copy message only where the row's controls offer Copy.
      data-native-chat-message-id={showControls && words.length > 0 ? message.id : undefined}
      data-native-chat-message-tone={isSystem ? 'faint' : undefined}
      data-native-chat-process-step={isIntermediateProcess ? '' : undefined}
      className={cn(
        'group relative max-w-full select-text text-sm leading-relaxed text-chat-foreground',
        isSystem && 'text-xs text-chat-foreground-faint'
      )}
    >
      {body}
      {translation?.status}
      {showControls ? (
        <NativeChatAgentControls
          message={message}
          markdown={words}
          timestamp={message.timestamp}
          onScrollToTop={scrollToTop}
          action={
            <>
              {translation?.action}
              {fork ? <NativeChatForkAction itemId={message.id} fork={fork} /> : null}
            </>
          }
          className={cn(
            'w-fit select-none',
            !latestResponse &&
              !translation?.pending &&
              fork?.pendingItemId !== message.id &&
              'transition-opacity can-hover:pointer-events-none can-hover:opacity-0 group-hover:pointer-events-auto group-hover:opacity-100 group-focus-within:pointer-events-auto group-focus-within:opacity-100 has-[[data-state=open]]:pointer-events-auto has-[[data-state=open]]:opacity-100',
            // They hang into the gap below only above the next turn's opening row. Never in a
            // section, which keeps them inside its border.
            actionsHang && '-mb-1'
          )}
        />
      ) : null}
    </div>
  )
}

function toolRunProps(
  props: MessageRowProps,
  content: ReturnType<typeof deriveNativeChatRowContent>,
  run: ReturnType<typeof useNativeChatWorkRun>
): React.ComponentProps<typeof NativeChatToolRun> | null {
  if (
    !run &&
    content.tools.length === 0 &&
    content.subagentGroups.length === 0 &&
    content.backgroundTasks.length === 0
  ) {
    return null
  }
  return {
    blocks: run?.blocks ?? content.tools,
    previousTodoWrite: props.previousTodoWrite,
    previousUpdatePlan: props.previousUpdatePlan,
    revealedDiff: run ? run.revealedDiff : props.revealedDiff,
    onRevealDiff: props.onScrollMessageToTop,
    subagentGroups: content.subagentGroups,
    onOpenSubagent: props.onOpenSubagent,
    backgroundTasks: content.backgroundTasks,
    followsProse: content.markdown.length > 0 || content.hasImages,
    expandSignal: props.expandSignal,
    activeTurnIsWorking: props.activeTurnIsWorking,
    trailing: props.trailingRun,
    disclosureId: props.message.id,
    asides: run?.asides,
    runtimeContext: props.runtimeContext
  }
}
