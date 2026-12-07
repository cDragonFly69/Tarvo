import { MessageCircleQuestionMark, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/class-names'
import { useTranslate } from '@/i18n/use-translate'
import type { AskPrompt } from '../../../../../shared/native-chat/input/questions/native-chat-ask-types'
import { NativeChatCopyButton } from '../messages/actions/NativeChatCopyButton'
import { usePromptCardColumn } from './NativeChatPromptCollapse'

/** Async free-text questions need no second input: the composer's next send is the answer. */
export function nativeChatAsyncQuestionAnswersInComposer(prompt: AskPrompt): boolean {
  return prompt.replyAsMessage === true && prompt.questions.every((q) => q.options.length === 0)
}

/** A strip above the composer showing the full agent question; text is selectable and copyable. */
export function NativeChatAsyncQuestionStrip({
  prompt,
  isSubmitting,
  onSkip,
  onFocusComposer
}: {
  prompt: AskPrompt
  isSubmitting: boolean
  onSkip: () => void
  onFocusComposer?: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const column = usePromptCardColumn('px-3 sm:px-4')
  const many = prompt.questions.length > 1
  const copyText = many
    ? prompt.questions.map((q, i) => `${i + 1}. ${q.question}`).join('\n')
    : (prompt.questions[0]?.question ?? '')
  return (
    <div data-native-chat-async-question-strip className={cn(column, 'shrink-0 bg-chat-pane')}>
      <div
        role="group"
        aria-label={t(
          'components.native-chat.question.awaitingReply',
          'Agent is waiting for your reply'
        )}
        aria-busy={isSubmitting}
        className={cn(
          'flex items-start gap-2 rounded-lg border border-primary/28 bg-primary/9 py-1.5 pr-1.5 pl-3',
          isSubmitting && 'opacity-60'
        )}
      >
        <MessageCircleQuestionMark aria-hidden className="mt-0.5 size-3.5 shrink-0 text-primary" />
        <div className="min-w-0 flex-1 select-text">
          <ol className="scrollbar-sleek flex max-h-48 flex-col gap-0.5 overflow-y-auto text-sm leading-snug text-foreground">
            {prompt.questions.map((q, i) => (
              <li key={`${i}:${q.question}`} className="break-words whitespace-pre-line">
                {many ? (
                  <span className="mr-1 font-medium tabular-nums text-muted-foreground">
                    {i + 1}.
                  </span>
                ) : null}
                {q.question}
              </li>
            ))}
          </ol>
          <button
            type="button"
            onClick={() => onFocusComposer?.()}
            className="mt-0.5 block text-left text-xs text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground/45"
          >
            {isSubmitting
              ? t('components.native-chat.question.sending', 'Sending…')
              : t('components.native-chat.question.replyBelow', 'Reply in the box below')}
          </button>
        </div>
        <div className="flex shrink-0 items-center gap-0.5">
          {copyText ? <NativeChatCopyButton text={copyText} /> : null}
          <Button
            type="button"
            variant="muted-field-icon"
            size="icon-xs"
            onClick={onSkip}
            disabled={isSubmitting}
            aria-label={t('components.native-chat.question.skip', 'Skip')}
            title={t('components.native-chat.question.skip', 'Skip')}
          >
            <X />
          </Button>
        </div>
      </div>
    </div>
  )
}
