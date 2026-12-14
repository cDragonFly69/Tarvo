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
  description,
  doneMeans,
  onToggle
}: {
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

  const summaryPreview = firstSummaryLine(trimmedDoneMeans || trimmedDescription)

  return (
    <div
      data-bot-item-acceptance-summary=""
      className="rounded-lg border border-border/60 bg-muted/25 px-2.5 py-1.5 text-xs"
    >
      <button
        type="button"
        data-bot-item-acceptance-toggle=""
        aria-expanded={expanded}
        onClick={() => {
          onToggle?.()
          setExpanded((prev) => !prev)
        }}
        className="flex w-full items-center gap-1.5 text-left text-muted-foreground transition-colors hover:text-foreground"
      >
        {expanded ? (
          <ChevronDown className="size-3.5 shrink-0" aria-hidden="true" />
        ) : (
          <ChevronRight className="size-3.5 shrink-0" aria-hidden="true" />
        )}
        <span className="shrink-0 font-medium text-foreground/85">
          {t('bots.items.field.acceptanceSummary', '说明与验收')}
        </span>
        {!expanded && summaryPreview ? (
          <span
            data-bot-item-acceptance-preview=""
            className="min-w-0 flex-1 truncate text-muted-foreground"
          >
            · {summaryPreview}
          </span>
        ) : (
          <span className="min-w-0 flex-1" />
        )}
        <span className="shrink-0 text-[11px] font-medium text-primary/90">
          {expanded ? t('bots.items.view.showLess', '收起') : t('bots.items.view.showMore', '展开')}
        </span>
      </button>

      {expanded ? (
        <div
          data-bot-item-acceptance-body=""
          className="mt-2 flex flex-col gap-2 border-t border-border/50 pt-2"
        >
          {trimmedDescription ? <BotItemMarkdown text={trimmedDescription} /> : null}
          {trimmedDoneMeans ? (
            <div className="flex flex-col gap-0.5">
              <span className="text-[11px] font-medium text-muted-foreground">
                {t('bots.items.field.doneMeans', 'Done means')}
              </span>
              <p className="leading-[18px] text-foreground [overflow-wrap:anywhere]">
                {trimmedDoneMeans}
              </p>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}
