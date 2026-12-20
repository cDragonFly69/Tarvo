import { useTranslate } from '@/i18n/use-translate'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { readRuntimeFileBytes } from '@/runtime/files/reads/runtime-paged-file-read'
import { isClientLocalRuntimeFile } from '@/runtime/files/reads/runtime-file-default-app-open'
import type { RuntimeFileReadArgs } from '@/runtime/files/runtime-file-client-types'
import { BinaryFileDefaultAppButton } from '../document-media/BinaryFileDefaultAppButton'
import PdfViewer from '../pdf/PdfViewer'
import { PptxSlideCanvas } from './PptxSlideCanvas'
import { PptxToolbar } from './PptxToolbar'
import { parsePptxDeck } from './pptx-xml-parser'
import type { PptxDeck } from './pptx-types'

const PPTX_PREVIEW_MAX_BYTES = 64 * 1024 * 1024
const MIN_ZOOM = 0.5
const MAX_ZOOM = 2
const ZOOM_STEP = 0.15

type DeckState =
  | { status: 'loading' }
  | { status: 'ready'; deck: PptxDeck }
  | { status: 'legacy-ppt' }
  | { status: 'too-large'; size: number }
  | { status: 'error'; message: string }

type PdfModeState =
  | { status: 'idle' }
  | { status: 'converting' }
  | { status: 'ready'; base64: string }
  | { status: 'error'; message: string }

export default function PptxViewer({
  filePath,
  source,
  pdfViewStateKey,
  pdfPreferenceKey
}: {
  filePath: string
  source: RuntimeFileReadArgs
  pdfViewStateKey?: string | null
  pdfPreferenceKey?: string | null
}): React.JSX.Element {
  const t = useTranslate()
  const isLegacyPpt = filePath.toLowerCase().endsWith('.ppt')
  const isLocal = isClientLocalRuntimeFile(source)
  const [deckState, setDeckState] = useState<DeckState>(
    isLegacyPpt ? { status: 'legacy-ppt' } : { status: 'loading' }
  )
  const [slideIndex, setSlideIndex] = useState(0)
  const [zoom, setZoom] = useState(1)
  const [hasConverter, setHasConverter] = useState(false)
  const [mode, setMode] = useState<'builtin' | 'pdf'>('builtin')
  const [pdfState, setPdfState] = useState<PdfModeState>({ status: 'idle' })
  const stageRef = useRef<HTMLDivElement | null>(null)
  const [stageWidth, setStageWidth] = useState(820)

  useEffect(() => {
    const el = stageRef.current
    if (!el || typeof ResizeObserver === 'undefined') {
      return
    }
    const update = (): void => {
      const next = Math.max(320, el.clientWidth - 48)
      setStageWidth(next)
    }
    update()
    const observer = new ResizeObserver(update)
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    if (
      !isLocal ||
      typeof window === 'undefined' ||
      !window.api?.docPreview?.hasOfficePdfConverter
    ) {
      setHasConverter(false)
      return
    }
    let cancelled = false
    void window.api.docPreview
      .hasOfficePdfConverter()
      .then((available) => {
        if (!cancelled) {
          setHasConverter(available)
        }
      })
      .catch(() => {
        if (!cancelled) {
          setHasConverter(false)
        }
      })
    return () => {
      cancelled = true
    }
  }, [isLocal])

  const convertToPdf = useCallback(async () => {
    if (!isLocal || !window.api?.docPreview?.convertOfficeToPdf) {
      return
    }
    setPdfState({ status: 'converting' })
    try {
      const result = await window.api.docPreview.convertOfficeToPdf(source.filePath)
      if (result.ok) {
        setPdfState({ status: 'ready', base64: result.base64 })
      } else {
        setPdfState({ status: 'error', message: result.message })
      }
    } catch (error) {
      setPdfState({
        status: 'error',
        message: error instanceof Error ? error.message : String(error)
      })
    }
  }, [isLocal, source.filePath])

  useEffect(() => {
    if (isLegacyPpt) {
      setDeckState({ status: 'legacy-ppt' })
      if (hasConverter) {
        setMode('pdf')
        void convertToPdf()
      }
      return
    }
    let cancelled = false
    let urlsToRevoke: string[] = []
    setDeckState({ status: 'loading' })
    setSlideIndex(0)
    setMode('builtin')
    setPdfState({ status: 'idle' })

    readRuntimeFileBytes(source, PPTX_PREVIEW_MAX_BYTES)
      .then((read) => {
        if (cancelled) {
          return
        }
        if (read.kind === 'too_large') {
          setDeckState({ status: 'too-large', size: read.size })
          return
        }
        if (read.kind !== 'ok') {
          setDeckState({
            status: 'error',
            message: t('slides.read', 'Cannot read the presentation.')
          })
          return
        }
        const deck = parsePptxDeck(read.bytes)
        urlsToRevoke = deck.objectUrls
        setDeckState({ status: 'ready', deck })
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          setDeckState({
            status: 'error',
            message: error instanceof Error ? error.message : String(error)
          })
        }
      })

    return () => {
      cancelled = true
      urlsToRevoke.forEach((url) => URL.revokeObjectURL(url))
    }
  }, [isLegacyPpt, hasConverter, source, convertToPdf, t])

  const totalSlides = deckState.status === 'ready' ? deckState.deck.slides.length : 0
  const safeIndex = totalSlides > 0 ? Math.min(slideIndex, totalSlides - 1) : 0

  useEffect(() => {
    if (mode !== 'builtin' || totalSlides <= 1) {
      return
    }
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement) {
        return
      }
      if (event.key === 'ArrowRight' || event.key === 'PageDown') {
        setSlideIndex((i) => Math.min(totalSlides - 1, i + 1))
      } else if (event.key === 'ArrowLeft' || event.key === 'PageUp') {
        setSlideIndex((i) => Math.max(0, i - 1))
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [mode, totalSlides])

  const switchToPdfMode = (): void => {
    setMode('pdf')
    if (pdfState.status === 'idle' || pdfState.status === 'error') {
      void convertToPdf()
    }
  }

  return (
    <div className="flex h-full min-h-0 flex-col bg-background">
      <PptxToolbar
        mode={mode}
        totalSlides={totalSlides}
        safeIndex={safeIndex}
        zoom={zoom}
        minZoom={MIN_ZOOM}
        maxZoom={MAX_ZOOM}
        hasConverter={hasConverter}
        isLegacyPpt={isLegacyPpt}
        source={source}
        onPrev={() => setSlideIndex((i) => Math.max(0, i - 1))}
        onNext={() => setSlideIndex((i) => Math.min(totalSlides - 1, i + 1))}
        onZoomOut={() => setZoom((z) => Math.max(MIN_ZOOM, Number((z - ZOOM_STEP).toFixed(2))))}
        onZoomReset={() => setZoom(1)}
        onZoomIn={() => setZoom((z) => Math.min(MAX_ZOOM, Number((z + ZOOM_STEP).toFixed(2))))}
        onSelectBuiltin={() => setMode('builtin')}
        onSelectPdf={switchToPdfMode}
      />

      {mode === 'pdf' ? (
        pdfState.status === 'ready' ? (
          <div className="min-h-0 flex-1">
            <PdfViewer
              content={pdfState.base64}
              filePath={filePath}
              preferenceKey={pdfPreferenceKey}
              scrollCacheKey={pdfViewStateKey}
            />
          </div>
        ) : pdfState.status === 'converting' ? (
          <div className="flex flex-1 items-center justify-center gap-2 text-xs text-muted-foreground">
            <Loader2 className="size-4 animate-spin" />
            <span>{t('slides.convert', 'Converting to PDF with LibreOffice…')}</span>
          </div>
        ) : (
          <div className="flex flex-1 flex-col items-center justify-center gap-2 px-6 text-center text-xs text-muted-foreground">
            <p>
              {t('slides.failed', 'PDF conversion failed')} ·{' '}
              {pdfState.status === 'error'
                ? pdfState.message
                : t('slides.unknown', 'Unknown error')}
            </p>
            {!isLegacyPpt ? (
              <Button type="button" size="xs" variant="outline" onClick={() => setMode('builtin')}>
                {t('slides.back', 'Back to built-in preview')}
              </Button>
            ) : null}
          </div>
        )
      ) : deckState.status === 'loading' ? (
        <div className="flex flex-1 items-center justify-center gap-2 text-xs text-muted-foreground">
          <Loader2 className="size-4 animate-spin" />
          <span>{t('slides.parse', 'Reading PPTX slides…')}</span>
        </div>
      ) : deckState.status === 'legacy-ppt' ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 px-6 text-center text-xs text-muted-foreground">
          <p>{t('slides.legacy', 'Install LibreOffice or open this .ppt in the default app.')}</p>
          <BinaryFileDefaultAppButton source={source} />
        </div>
      ) : deckState.status === 'too-large' ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 px-6 text-center text-xs text-muted-foreground">
          <p>
            {t('slides.large', 'File exceeds the 64 MB preview limit. Open it in the default app.')}
          </p>
          <BinaryFileDefaultAppButton source={source} />
        </div>
      ) : deckState.status === 'error' ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 px-6 text-center text-xs text-muted-foreground">
          <p>
            {t('slides.parseFailed', 'Cannot parse PPTX')} · {deckState.message}
          </p>
          <BinaryFileDefaultAppButton source={source} />
        </div>
      ) : totalSlides === 0 ? (
        <div className="flex flex-1 items-center justify-center text-xs text-muted-foreground">
          {t('slides.empty', 'No slides to display.')}
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 overflow-hidden">
          {totalSlides > 1 ? (
            <aside className="flex w-40 shrink-0 flex-col gap-2 overflow-y-auto border-r border-border/70 bg-muted/15 p-2.5 scrollbar-sleek">
              {deckState.deck.slides.map((slide, idx) => (
                <button
                  key={slide.index}
                  type="button"
                  onClick={() => setSlideIndex(idx)}
                  className={`flex cursor-pointer flex-col items-center gap-1 rounded-md p-1.5 transition-colors ${
                    idx === safeIndex
                      ? 'bg-primary/10 ring-1 ring-primary/60'
                      : 'hover:bg-accent/60'
                  }`}
                >
                  <PptxSlideCanvas
                    slide={slide}
                    widthPt={deckState.deck.widthPt}
                    heightPt={deckState.deck.heightPt}
                    displayWidthPx={124}
                    interactive={false}
                  />
                  <span className="font-mono text-3xs text-muted-foreground tabular-nums">
                    P{idx + 1}
                  </span>
                </button>
              ))}
            </aside>
          ) : null}
          <div
            ref={stageRef}
            className="flex min-w-0 flex-1 items-start justify-center overflow-auto bg-muted/25 p-6 scrollbar-sleek"
          >
            <PptxSlideCanvas
              slide={deckState.deck.slides[safeIndex]}
              widthPt={deckState.deck.widthPt}
              heightPt={deckState.deck.heightPt}
              displayWidthPx={Math.round(Math.min(1100, stageWidth) * zoom)}
            />
          </div>
        </div>
      )}
    </div>
  )
}
