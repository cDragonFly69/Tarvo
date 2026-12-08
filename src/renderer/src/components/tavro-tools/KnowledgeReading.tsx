import { useState, type MouseEvent } from 'react'
import { Pencil } from 'lucide-react'
import { toast } from 'sonner'
import type { Components } from 'react-markdown'
import { MarkdownPreviewBody } from '@/components/editor/markdown-preview/render-tree/MarkdownPreviewBody'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { useIntlLocale, useTranslate } from '@/i18n/use-translate'
import { uiDateTimeFormat } from '@/i18n/ui-intl-formatters'
import type { KnowledgeCardDetails } from '../../../../shared/tavro-tools/knowledge-contract'
import { displayToolError } from './tavro-tool-error-message'
import { knowledgeTypeLabel } from './tavro-tool-labels'

const DATE_TIME_FORMAT: Intl.DateTimeFormatOptions = { dateStyle: 'medium', timeStyle: 'short' }

function openKnowledgeLink(event: MouseEvent<HTMLAnchorElement>): void {
  event.preventDefault()
  void window.api.shell
    .openUrl(event.currentTarget.href)
    .catch((error: unknown) => toast.error(displayToolError(error)))
}

const markdownComponents: Components = {
  a: ({ href, children }) =>
    href && /^https?:\/\//i.test(href) ? (
      <a href={href} onClick={openKnowledgeLink}>
        {children}
      </a>
    ) : (
      <span>{children}</span>
    ),
  img: ({ alt }) => <span>{alt}</span>
}

export function KnowledgeReading({
  card,
  onEdit
}: {
  card: KnowledgeCardDetails
  onEdit: () => void
}) {
  const t = useTranslate()
  const locale = useIntlLocale()
  const clock = uiDateTimeFormat(DATE_TIME_FORMAT, locale)
  const [entry, setEntry] = useState<{ id: string; text: string } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)
  const open = async (id: string, kind: 'source' | 'revision'): Promise<void> => {
    if (entry?.id === id) {
      setEntry(null)
      return
    }
    setError(null)
    setPending(true)
    return (async () => {
      const api = window.api.tavroTools
      if (!api) {
        throw new Error(
          t('tavroTools.notes.desktopOnly', 'Knowledge runs locally in the Tavro desktop app.')
        )
      }
      const text =
        kind === 'source'
          ? await api.knowledgeSource(card.id, id)
          : await api.knowledgeRevision(card.id, id)
      setEntry({ id, text: typeof text === 'string' ? text : (text.after ?? text.before ?? '') })
    })()
      .catch((cause: unknown) => {
        setError(displayToolError(cause))
      })
      .finally(() => {
        setPending(false)
      })
  }
  return (
    <article className="mx-auto w-full max-w-3xl space-y-6 px-5 py-6 @2xl:px-8">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 space-y-2">
          <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            <Badge variant="secondary">{knowledgeTypeLabel(t, card.type)}</Badge>
            <span>
              {t('tavroTools.notes.revision', 'Revision {{revision}}', {
                revision: card.revision
              })}
            </span>
            <time dateTime={card.updatedAt}>{clock.format(new Date(card.updatedAt))}</time>
          </div>
          <h2 className="break-words text-xl font-semibold">{card.title}</h2>
          {card.tags.length || card.project ? (
            <p className="break-words text-sm text-muted-foreground">
              {[card.project, ...card.tags].filter(Boolean).join(' · ')}
            </p>
          ) : null}
        </div>
        <Button variant="outline" className="min-h-9 text-sm [&_svg]:size-5" onClick={onEdit}>
          <Pencil /> {t('tavroTools.notes.edit', 'Edit')}
        </Button>
      </header>
      <div className="markdown-body min-w-0 break-words">
        <MarkdownPreviewBody content={card.body} components={markdownComponents} />
      </div>
      {card.sources.length || card.history.length ? (
        <div className="space-y-5 border-t border-border pt-4">
          {card.sources.length ? (
            <section aria-label={t('tavroTools.notes.sources', 'Sources')} className="space-y-2">
              <h3 className="text-sm font-medium">{t('tavroTools.notes.sources', 'Sources')}</h3>
              {card.sources.map((source) => (
                <div key={source.id}>
                  <Button
                    variant="ghost-inset"
                    className="h-auto min-h-9 max-w-full justify-start text-left text-sm"
                    disabled={pending}
                    aria-expanded={entry?.id === source.id}
                    onClick={() => void open(source.id, 'source')}
                  >
                    <span className="min-w-0 truncate">{source.origin || source.kind}</span>
                  </Button>
                  {entry?.id === source.id ? (
                    <pre className="scrollbar-sleek max-h-80 overflow-auto whitespace-pre-wrap break-words rounded-md border border-border p-3 font-mono text-xs">
                      {entry.text}
                    </pre>
                  ) : null}
                </div>
              ))}
            </section>
          ) : null}
          {card.history.length ? (
            <section
              aria-label={t('tavroTools.notes.history', 'Revision history')}
              className="space-y-2"
            >
              <h3 className="text-sm font-medium">
                {t('tavroTools.notes.history', 'Revision history')}
              </h3>
              {card.history.map((revision) => (
                <div key={revision.id}>
                  <Button
                    variant="ghost-inset"
                    className="h-auto min-h-9 max-w-full flex-wrap justify-start text-sm"
                    disabled={pending}
                    aria-expanded={entry?.id === revision.id}
                    onClick={() => void open(revision.id, 'revision')}
                  >
                    {t('tavroTools.notes.revision', 'Revision {{revision}}', {
                      revision: revision.revision
                    })}
                    <span className="text-muted-foreground">
                      {clock.format(new Date(revision.createdAt))} · {revision.actor}
                    </span>
                  </Button>
                  {entry?.id === revision.id ? (
                    <pre className="scrollbar-sleek max-h-80 overflow-auto whitespace-pre-wrap break-words rounded-md border border-border p-3 font-mono text-xs">
                      {entry.text}
                    </pre>
                  ) : null}
                </div>
              ))}
            </section>
          ) : null}
          {error ? (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          ) : null}
        </div>
      ) : null}
    </article>
  )
}
