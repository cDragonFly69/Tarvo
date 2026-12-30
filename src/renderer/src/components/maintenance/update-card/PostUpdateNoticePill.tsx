import type { JSX } from 'react'
import { X } from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'

export function PostUpdateNoticePill({
  version,
  onOpenNotes,
  onDismiss
}: {
  version: string
  onOpenNotes: () => void
  onDismiss: () => void
}): JSX.Element {
  const t = useTranslate()

  return (
    <div
      role="status"
      aria-live="polite"
      data-post-update-notice-pill=""
      className="tavro-rn-pill motion-safe:animate-in motion-safe:fade-in-0 motion-safe:slide-in-from-bottom-2 motion-safe:duration-200"
    >
      <span className="tavro-rn-pill-dot" aria-hidden="true" />
      <span className="tavro-rn-pill-label">
        {t('updates.startupChangelog.updatedPill', 'Updated to v{{version}}', { version })}
      </span>
      <button
        type="button"
        onClick={onOpenNotes}
        data-post-update-open-notes=""
        className="tavro-rn-pill-action focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        {t('updates.startupChangelog.whatsNew', "What's new")}
      </button>
      <button
        type="button"
        onClick={onDismiss}
        data-post-update-dismiss=""
        aria-label={t('updates.startupChangelog.close', 'Close')}
        title={t('updates.startupChangelog.close', 'Close')}
        className="tavro-rn-pill-close focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <X size={13} aria-hidden="true" />
      </button>
    </div>
  )
}
