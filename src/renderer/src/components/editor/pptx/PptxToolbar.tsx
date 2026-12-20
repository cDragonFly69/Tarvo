import { useTranslate } from '@/i18n/use-translate'
import { ChevronLeft, ChevronRight, FileText, Presentation, ZoomIn, ZoomOut } from 'lucide-react'
import { Button } from '@/components/ui/button'
import type { RuntimeFileReadArgs } from '@/runtime/files/runtime-file-client-types'
import { BinaryFileDefaultAppButton } from '../document-media/BinaryFileDefaultAppButton'

export function PptxToolbar({
  mode,
  totalSlides,
  safeIndex,
  zoom,
  minZoom,
  maxZoom,
  hasConverter,
  isLegacyPpt,
  source,
  onPrev,
  onNext,
  onZoomOut,
  onZoomReset,
  onZoomIn,
  onSelectBuiltin,
  onSelectPdf
}: {
  mode: 'builtin' | 'pdf'
  totalSlides: number
  safeIndex: number
  zoom: number
  minZoom: number
  maxZoom: number
  hasConverter: boolean
  isLegacyPpt: boolean
  source: RuntimeFileReadArgs
  onPrev: () => void
  onNext: () => void
  onZoomOut: () => void
  onZoomReset: () => void
  onZoomIn: () => void
  onSelectBuiltin: () => void
  onSelectPdf: () => void
}): React.JSX.Element {
  const t = useTranslate()
  return (
    <div className="flex shrink-0 items-center justify-between gap-2 border-b border-border/70 bg-muted/20 px-3 py-1.5 text-xs">
      <div className="flex items-center gap-1.5">
        {mode === 'builtin' && totalSlides > 0 ? (
          <>
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              disabled={safeIndex <= 0}
              onClick={onPrev}
              aria-label={t('slides.prev', 'Previous slide')}
            >
              <ChevronLeft className="size-3.5" />
            </Button>
            <span className="min-w-12 text-center font-mono text-2xs text-muted-foreground tabular-nums">
              {safeIndex + 1} / {totalSlides}
            </span>
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              disabled={safeIndex >= totalSlides - 1}
              onClick={onNext}
              aria-label={t('slides.next', 'Next slide')}
            >
              <ChevronRight className="size-3.5" />
            </Button>
            <span className="mx-1 h-3.5 w-px bg-border/80" />
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              disabled={zoom <= minZoom}
              onClick={onZoomOut}
              aria-label={t('slides.out', 'Zoom out')}
            >
              <ZoomOut className="size-3.5" />
            </Button>
            <button
              type="button"
              onClick={onZoomReset}
              className="min-w-10 cursor-pointer rounded px-1 py-0.5 text-center font-mono text-2xs text-muted-foreground tabular-nums hover:bg-accent"
              title={t('slides.reset', 'Reset zoom')}
            >
              {Math.round(zoom * 100)}%
            </button>
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              disabled={zoom >= maxZoom}
              onClick={onZoomIn}
              aria-label={t('slides.in', 'Zoom in')}
            >
              <ZoomIn className="size-3.5" />
            </Button>
          </>
        ) : null}
      </div>
      <div className="flex items-center gap-1.5">
        {hasConverter && !isLegacyPpt ? (
          <div className="inline-flex rounded-md border border-border/80 bg-background p-0.5">
            <Button
              type="button"
              variant={mode === 'builtin' ? 'secondary' : 'ghost'}
              size="xs"
              onClick={onSelectBuiltin}
            >
              <Presentation className="size-3" />
              {t('slides.builtin', 'Built-in preview')}
            </Button>
            <Button
              type="button"
              variant={mode === 'pdf' ? 'secondary' : 'ghost'}
              size="xs"
              onClick={onSelectPdf}
            >
              <FileText className="size-3" />
              {t('slides.pdf', 'High-fidelity PDF')}
            </Button>
          </div>
        ) : null}
        <BinaryFileDefaultAppButton source={source} />
      </div>
    </div>
  )
}
