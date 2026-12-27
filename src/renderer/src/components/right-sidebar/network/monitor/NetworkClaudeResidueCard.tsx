import { CheckCircle2, RefreshCw, ShieldCheck, Sparkles, X } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import type {
  ClaudeGuardApi,
  ClaudeResidueCleanResult,
  ClaudeResidueInspectionResult,
  ClaudeResidueItemCategory
} from '../../../../../../shared/security/claude-guard-types'
import { useTranslate } from '@/i18n/use-translate'

function formatSize(bytes: number): string {
  if (bytes <= 0) {
    return '0 B'
  }
  if (bytes < 1024) {
    return `${bytes} B`
  }
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} KB`
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

function categoryLabel(
  category: ClaudeResidueItemCategory,
  fallback: string,
  t: ReturnType<typeof useTranslate>
): string {
  switch (category) {
    case 'usage-cache-dir':
      return t(
        'components.rightSidebar.network.claudeResidueItemUsageCache',
        'Historical usage cache folder'
      )
    case 'feature-cache-dir':
      return t(
        'components.rightSidebar.network.claudeResidueItemFeatureCacheDir',
        'Feature experiment cache folder'
      )
    case 'account-link-field':
      return t(
        'components.rightSidebar.network.claudeResidueItemAccountLink',
        'Previous account sign-in link'
      )
    case 'device-id-field':
      return t(
        'components.rightSidebar.network.claudeResidueItemDeviceId',
        'Previous device user ID'
      )
    case 'anonymous-id-field':
      return t(
        'components.rightSidebar.network.claudeResidueItemAnonymousId',
        'Previous anonymous device ID'
      )
    case 'feature-cache-field':
      return t(
        'components.rightSidebar.network.claudeResidueItemFeatureCacheField',
        'Previous account feature cache'
      )
    default:
      return fallback
  }
}

export function NetworkClaudeResidueCard({
  api
}: {
  api?: ClaudeGuardApi
}): React.JSX.Element | null {
  const t = useTranslate()
  const [inspection, setInspection] = useState<ClaudeResidueInspectionResult | null>(null)
  const [inspecting, setInspecting] = useState(false)
  const [cleaning, setCleaning] = useState(false)
  const [cleanResult, setCleanResult] = useState<ClaudeResidueCleanResult | null>(null)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const feedbackRef = useRef<HTMLDivElement | null>(null)

  const runInspect = useCallback(() => {
    if (!api) {
      return
    }
    setInspecting(true)
    setErrorMessage(null)
    void api
      .inspectResidue()
      .then((result) => {
        setInspection(result)
      })
      .catch(() => {
        setErrorMessage(
          t(
            'components.rightSidebar.network.claudeResidueInspectError',
            'Could not check local residue. Please try again.'
          )
        )
      })
      .finally(() => {
        setInspecting(false)
      })
  }, [api, t])

  useEffect(() => {
    runInspect()
  }, [runInspect])

  const dismissFeedback = useCallback(() => {
    setCleanResult(null)
    setErrorMessage(null)
  }, [])

  useEffect(() => {
    if (!cleanResult && !errorMessage) {
      return
    }
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.stopPropagation()
        dismissFeedback()
      }
    }
    const onPointerDown = (event: MouseEvent): void => {
      if (feedbackRef.current && !feedbackRef.current.contains(event.target as Node)) {
        dismissFeedback()
      }
    }
    window.addEventListener('keydown', onKeyDown, true)
    document.addEventListener('mousedown', onPointerDown)
    return () => {
      window.removeEventListener('keydown', onKeyDown, true)
      document.removeEventListener('mousedown', onPointerDown)
    }
  }, [cleanResult, errorMessage, dismissFeedback])

  const handleClean = useCallback(() => {
    if (!api || cleaning) {
      return
    }
    setCleaning(true)
    setErrorMessage(null)
    setCleanResult(null)
    void api
      .cleanResidue()
      .then((result) => {
        setCleanResult(result)
        return api.inspectResidue().then((next) => setInspection(next))
      })
      .catch(() => {
        setErrorMessage(
          t(
            'components.rightSidebar.network.claudeResidueCleanError',
            'Could not clean local residue. Please try again.'
          )
        )
      })
      .finally(() => {
        setCleaning(false)
      })
  }, [api, cleaning, t])

  if (!api) {
    return null
  }

  const itemCount = inspection?.itemCount ?? 0
  const hasResidue = itemCount > 0
  const backupFolderName = cleanResult?.backupPath
    ? (cleanResult.backupPath.split(/[/\\]/).pop() ?? cleanResult.backupPath)
    : null

  return (
    <div
      data-claude-residue-card=""
      className="flex flex-col gap-2 rounded-lg border border-border/70 bg-muted/25 p-2.5"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-1.5">
          {hasResidue ? (
            <Sparkles size={13} className="shrink-0 text-amber-500" aria-hidden />
          ) : (
            <ShieldCheck size={13} className="shrink-0 text-emerald-500" aria-hidden />
          )}
          <span className="truncate text-xs font-medium text-foreground">
            {t('components.rightSidebar.network.claudeResidueTitle', 'Clean local Claude residue')}
          </span>
        </div>
        <button
          type="button"
          onClick={runInspect}
          disabled={inspecting || cleaning}
          data-claude-residue-recheck=""
          title={t('components.rightSidebar.network.claudeResidueRecheck', 'Recheck')}
          className="inline-flex shrink-0 items-center gap-1 rounded px-1.5 py-0.5 text-[10px] text-muted-foreground transition-colors hover:bg-accent hover:text-foreground disabled:opacity-60"
        >
          <RefreshCw size={11} className={inspecting ? 'animate-spin' : undefined} aria-hidden />
          <span>{t('components.rightSidebar.network.claudeResidueRecheck', 'Recheck')}</span>
        </button>
      </div>

      <div className="text-[11px] leading-4 text-muted-foreground" data-claude-residue-status="">
        {inspecting && !inspection
          ? t('components.rightSidebar.network.claudeResidueChecking', 'Checking local residue…')
          : hasResidue
            ? t(
                'components.rightSidebar.network.claudeResidueFound',
                'Found {{count}} historical residue items ({{size}}). Backed up automatically before cleaning.',
                {
                  count: itemCount,
                  size: formatSize(inspection?.totalSizeBytes ?? 0)
                }
              )
            : t(
                'components.rightSidebar.network.claudeResidueClean',
                'This computer is clean, no residue found.'
              )}
      </div>

      {hasResidue && inspection && (
        <ul
          className="space-y-0.5 text-[10px] leading-4 text-muted-foreground/90"
          data-claude-residue-items=""
        >
          {inspection.items.map((item) => (
            <li key={item.id} className="flex items-center justify-between gap-2">
              <span className="truncate">
                · {categoryLabel(item.category, item.description, t)}
              </span>
              <span className="shrink-0 font-mono tabular-nums text-muted-foreground/75">
                {formatSize(item.sizeBytes)}
              </span>
            </li>
          ))}
        </ul>
      )}

      {hasResidue && (
        <button
          type="button"
          onClick={handleClean}
          disabled={cleaning || inspecting}
          data-claude-residue-clean-btn=""
          className="w-full rounded-md bg-primary px-2.5 py-1.5 text-[11px] font-medium text-primary-foreground transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {cleaning
            ? t('components.rightSidebar.network.claudeResidueCleaning', 'Backing up & cleaning…')
            : t('components.rightSidebar.network.claudeResidueCleanButton', 'Back up & clean now')}
        </button>
      )}

      {cleanResult && (
        <div
          ref={feedbackRef}
          role="status"
          data-claude-residue-feedback=""
          className="flex items-start gap-1.5 rounded-md border border-emerald-500/30 bg-emerald-500/10 px-2 py-1.5 text-[11px] leading-4 text-emerald-800 dark:text-emerald-200"
        >
          <CheckCircle2 size={13} className="mt-0.5 shrink-0 text-emerald-600" aria-hidden />
          <div className="min-w-0 flex-1">
            <div>
              {t(
                'components.rightSidebar.network.claudeResidueCleanedSummary',
                'Backed up and cleaned {{count}} residue items.',
                { count: cleanResult.cleanedCount }
              )}
            </div>
            {backupFolderName && (
              <div className="mt-0.5 truncate font-mono text-[10px] opacity-80">
                {t(
                  'components.rightSidebar.network.claudeResidueBackupFolder',
                  'Backup folder: {{folder}}',
                  { folder: backupFolderName }
                )}
              </div>
            )}
          </div>
          <button
            type="button"
            onClick={dismissFeedback}
            data-claude-residue-feedback-close=""
            aria-label={t('components.rightSidebar.network.claudeResidueDismiss', 'Close notice')}
            className="shrink-0 rounded p-0.5 opacity-75 transition-opacity hover:opacity-100"
          >
            <X size={12} aria-hidden />
          </button>
        </div>
      )}

      {errorMessage && (
        <div
          ref={feedbackRef}
          role="alert"
          data-claude-residue-error=""
          className="flex items-start gap-1.5 rounded-md border border-destructive/30 bg-destructive/10 px-2 py-1.5 text-[11px] leading-4 text-destructive"
        >
          <span className="min-w-0 flex-1">{errorMessage}</span>
          <button
            type="button"
            onClick={dismissFeedback}
            aria-label={t('components.rightSidebar.network.claudeResidueDismiss', 'Close notice')}
            className="shrink-0 rounded p-0.5 opacity-75 transition-opacity hover:opacity-100"
          >
            <X size={12} aria-hidden />
          </button>
        </div>
      )}
    </div>
  )
}
