import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { LoadingSpinner } from '@/components/ui/LoadingSpinner'
import { useTranslate } from '@/i18n/use-translate'
import { useBotSessionPrompt } from '@/components/bots/use-bot-session-prompt'
import { NativeChatApprovalCard } from '@/components/native-chat/prompts/NativeChatApprovalCard'
import { NativeChatStructuredQuestionCard } from '@/components/native-chat/prompts/NativeChatStructuredQuestionCard'
import { chatApprovalFromJournal } from '../../../../../shared/native-chat/input/native-chat-interactive-prompt'
import {
  agentSessionPromptQuestions,
  type AgentSessionPromptResponse
} from '../../../../../shared/agent-session/requests/prompts/agent-session-question-answer'
import type { WaitingChat } from './waiting-chats'

/** What one chat waits on, answered here with the same cards the chat itself shows. */
export function WaitingChatRequest({
  chat,
  onOpen,
  onCollapse
}: {
  chat: Pick<WaitingChat, 'hostId' | 'sessionId'>
  onOpen: () => void
  onCollapse: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const { prompt, respond, holds } = useBotSessionPrompt(chat, chat.sessionId)
  const answer = (response: AgentSessionPromptResponse): void => {
    if (prompt) {
      void respond(prompt, response).catch((error: unknown) =>
        toast.error(error instanceof Error ? error.message : String(error))
      )
    }
  }
  if (prompt?.body.kind === 'approval') {
    return (
      <NativeChatApprovalCard
        key={`${prompt.itemId}:${prompt.revision}`}
        approval={chatApprovalFromJournal(prompt.body)}
        onChoose={(optionId) => answer({ kind: 'option', optionId })}
        isSubmitting={holds(prompt)}
        placement="dock"
        wrapOptions
      />
    )
  }
  if (prompt?.body.kind === 'question') {
    return (
      <NativeChatStructuredQuestionCard
        key={`${prompt.itemId}:${prompt.revision}`}
        questions={agentSessionPromptQuestions(prompt.body)}
        onAnswer={answer}
        isSubmitting={holds(prompt)}
        onCancel={onCollapse}
        shouldFocus={false}
      />
    )
  }
  return (
    <div className="flex items-center gap-2 px-4 py-3 text-xs text-muted-foreground">
      <LoadingSpinner className="size-3.5" />
      <span className="min-w-0 flex-1">
        {t('sidebar.approvals.waitingInChat', 'Waiting for your reply in the chat')}
      </span>
      <Button type="button" size="xs" variant="outline" onClick={onOpen}>
        {t('bots.needs.open', 'Open')}
      </Button>
    </div>
  )
}
