import { useState } from 'react'
import { ChevronDown, ChevronRight } from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'
import { BotItemMarkdown } from './BotItemMarkdown'

function firstSummaryLine(text: string): string {
  const line =
    text
      .split(/\r?\n/)
      .map((segment) => segment.replace(/^#+\s*/, '').trim())
      .find(Boolean) ?? ''
  return line
}

/**
 * Default-collapsed acceptance summary for a Bot item's `description` and `doneMeans`.
 * Shows a compact 1-line summary with an expand toggle so the main viewport belongs to
 * the work-group Activity timeline + Add Comment composer.
 */
export function BotItemAcceptanceSummary({
  title,
  description,
  doneMeans,
  onToggle
}: {
  title?: string
  description?: string | null
  doneMeans?: string | null
  onToggle?: () => void
}): React.JSX.Element | null {
  const t = useTranslate()
  const [expanded, setExpanded] = useState(false)

  const trimmedDescription = description?.trim() ?? ''
  const trimmedDoneMeans = doneMeans?.trim() ?? ''
  if (!trimmedDescription && !trimmedDoneMeans) {
    return null
  }

  const summaryPreview = [trimmedDoneMeans, trimmedDescription]
    .map(firstSummaryLine)
    .find((line) => line && line !== title)

  return (
    <div data-bot-item-acceptance-summary="" className="text-[13px]">
      <button
        type="button"
        data-bot-item-acceptance-toggle=""
        aria-expanded={expanded}
        onClick={() => {
          onToggle?.()
          setExpanded((prev) => !prev)
        }}
        className="flex min-h-9 w-full items-center gap-2 rounded-md text-left text-muted-foreground hover:bg-accent"
      >
        {expanded ? (
          <ChevronDown className="size-3.5 shrink-0" aria-hidden="true" />
        ) : (
          <ChevronRight className="size-3.5 shrink-0" aria-hidden="true" />
        )}
        <span className="shrink-0 font-semibold text-foreground">
          {t('bots.items.field.acceptanceSummary', 'Description and acceptance criteria')}
        </span>
      </button>
      {!expanded && summaryPreview && (
        <p
          data-bot-item-acceptance-preview=""
          className="truncate pl-6 leading-6 text-muted-foreground"
        >
          {summaryPreview}
        </p>
      )}

      {expanded ? (
        <div data-bot-item-acceptance-body="" className="mt-1 flex flex-col gap-2 pl-6">
          {trimmedDescription ? <BotItemMarkdown text={trimmedDescription} /> : null}
          {trimmedDoneMeans ? (
            <div className="flex flex-col gap-0.5">
              <span className="text-xs font-medium text-muted-foreground">
                {t('bots.items.field.doneMeans', 'Done means')}
              </span>
              <p className="whitespace-pre-wrap leading-5 text-foreground [overflow-wrap:anywhere]">
                {trimmedDoneMeans}
              </p>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}
