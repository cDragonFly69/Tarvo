import { useState } from 'react'
import { ArrowUp } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useTranslate } from '@/i18n/use-translate'
import type { BotRef } from '@/lib/bot-hosts'
import { botErrorMessage } from '../bot-presentation'
import { rereadBotItemView } from './use-bot-item-view'
import { commentOnBotItem } from './use-bot-items'

/** One line said about an item without leaving the conversation. */
export function BotItemQuickComment({
  bot,
  uid,
  onSent
}: {
  bot: BotRef
  uid: string
  onSent: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const [text, setText] = useState('')
  const [sending, setSending] = useState(false)
  const send = async (): Promise<void> => {
    const comment = text.trim()
    if (!comment || sending) {
      return
    }
    setSending(true)
    try {
      await commentOnBotItem(bot, uid, comment)
      rereadBotItemView(bot, uid)
      onSent()
    } catch (error) {
      // The words stay in the box, so a refused comment is never lost.
      toast.error(botErrorMessage(error))
      setSending(false)
    }
  }
  return (
    <form
      data-bot-item-quick-comment=""
      className="flex items-center gap-1.5 pb-2"
      onSubmit={(event) => {
        event.preventDefault()
        void send()
      }}
    >
      <Input
        autoFocus
        value={text}
        disabled={sending}
        aria-label={t('bots.items.comment.label', 'Comment')}
        placeholder={t('bots.items.comment.add', 'Add a comment…')}
        density="compact"
        className="min-w-0 flex-1"
        onChange={(event) => setText(event.target.value)}
      />
      <Button
        type="submit"
        size="icon-sm"
        disabled={!text.trim() || sending}
        aria-label={t('bots.items.comment.submit', 'Comment')}
      >
        <ArrowUp aria-hidden />
      </Button>
    </form>
  )
}
