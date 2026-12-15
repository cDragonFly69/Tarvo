import { createContext, useContext } from 'react'
import { ChevronRight } from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'
import { botErrorSummary } from './bot-error-summary'

export const BotErrorScope = createContext(false)

export function BotErrorDisclosure({
  text,
  notice = false,
  render
}: {
  text: string
  notice?: boolean
  render: (content: string) => React.ReactNode
}): React.JSX.Element {
  const t = useTranslate()
  const page = useContext(BotErrorScope)
  const error = page && botErrorSummary(text, notice)
  if (!error) {
    return <>{render(text)}</>
  }
  return (
    <div className="min-w-0 flex-1">
      {error.prefix && render(error.prefix)}
      <details className="group/error mt-1 text-xs">
        <summary className="flex min-h-8 cursor-pointer list-none items-center gap-2 rounded-md hover:bg-accent/20">
          <ChevronRight className="size-4 shrink-0 group-open/error:rotate-90" />
          <span className="min-w-0 flex-1 truncate font-medium">{error.summary}</span>
          <span className="shrink-0 group-open/error:hidden">
            {t('bots.dispatches.errorOriginal', 'View original')}
          </span>
          <span className="hidden shrink-0 group-open/error:inline">
            {t('bots.dispatches.errorCollapse', 'Hide original')}
          </span>
        </summary>
        <pre className="scrollbar-sleek max-h-64 overflow-y-auto whitespace-pre-wrap rounded-md bg-chat-code-surface p-3 font-mono text-chat-code text-chat-code-foreground [overflow-wrap:anywhere]">
          {error.original}
        </pre>
      </details>
      {error.suffix && render(error.suffix)}
    </div>
  )
}

export function BotNoticeText({
  text,
  tone
}: {
  text: string
  tone: string | null
}): React.JSX.Element {
  const paragraph = (content: string): React.JSX.Element => (
    <p className="min-w-0 flex-1 whitespace-pre-wrap break-words">{content}</p>
  )
  return tone === 'warning' || tone === 'error' ? (
    <BotErrorDisclosure text={text} notice render={paragraph} />
  ) : (
    paragraph(text)
  )
}
