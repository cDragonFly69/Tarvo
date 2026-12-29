import { Download, Loader2, Play, RefreshCw, Wand2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import type {
  ShieldVmRuntimeStatus,
  ShieldVmSetupProgress
} from '../../../../../../shared/security/shield-types'
import { resolveShieldVmSetupAction } from './shield-vm-setup-card-model'

type ShieldVmSetupCalloutProps = {
  runtime: ShieldVmRuntimeStatus | null | undefined
  progress: ShieldVmSetupProgress | null
  actionNotice: string | null
  disabled?: boolean
  onSetup: () => void
  onLaunch: () => void
  onDownload: () => void
  onRedetect: () => void
  testId: string
}

export function ShieldVmSetupCallout({
  runtime,
  progress,
  actionNotice,
  disabled = false,
  onSetup,
  onLaunch,
  onDownload,
  onRedetect,
  testId
}: ShieldVmSetupCalloutProps): React.JSX.Element {
  const t = useTranslate()
  const { action, failureText, busy } = resolveShieldVmSetupAction({
    runtime,
    progress,
    actionNotice
  })
  const locked = disabled || busy
  const hint = busy
    ? progress
      ? `${progress.stepIndex}/${progress.totalSteps} ${progress.message}`
      : null
    : action === 'download'
      ? t(
          'components.native-chat.composer.shield.guideVmMissingBody',
          "This computer doesn't have an isolation app yet. Download OrbStack, then check again."
        )
      : action === 'launch'
        ? t(
            'components.native-chat.composer.shield.guideVmStoppedBody',
            "The isolation app is installed, but it isn't open yet."
          )
        : action === 'retry'
          ? null
          : t(
              'components.native-chat.composer.shield.guideVmImageBody',
              'The isolation environment needs an update before full isolation can run.'
            )
  const label =
    action === 'download'
      ? t('components.native-chat.composer.shield.guideVmDownloadBtn', 'Download OrbStack')
      : action === 'launch'
        ? t('components.native-chat.composer.shield.guideVmLaunchBtn', 'Start and set up')
        : action === 'retry'
          ? t('components.native-chat.composer.shield.guideVmRetryBtn', 'Try setup again')
          : t('components.native-chat.composer.shield.guideVmConfigureBtn', 'Set up isolation')

  const run = (): void => {
    if (action === 'download') {
      onDownload()
      return
    }
    if (action === 'launch') {
      onLaunch()
      return
    }
    onSetup()
  }

  return (
    <div
      data-testid={`${testId}-hint`}
      data-vm-setup-action={action}
      aria-busy={busy}
      className="space-y-1.5 rounded-md bg-status-warning-background px-2.5 py-1.5 text-2xs text-status-warning-text"
    >
      {hint && <p data-testid={busy ? `${testId}-progress` : undefined}>{hint}</p>}
      {busy && progress && (
        <div className="h-1 w-full overflow-hidden rounded-full bg-background/70">
          <div
            className="h-full rounded-full bg-status-warning-text transition-all duration-300"
            style={{
              width: `${Math.round((progress.stepIndex / progress.totalSteps) * 100)}%`
            }}
          />
        </div>
      )}
      {failureText && action === 'retry' && (
        <p data-testid={`${testId}-error`} role="alert">
          {failureText}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-1.5">
        <Button
          type="button"
          size="xs"
          disabled={locked}
          data-testid={`${testId}-setup-btn`}
          onClick={run}
          className="h-7 gap-1 px-2.5 text-2xs"
        >
          {busy ? (
            <Loader2 className="size-3 animate-spin" aria-hidden />
          ) : action === 'download' ? (
            <Download className="size-3" aria-hidden />
          ) : action === 'retry' ? (
            <RefreshCw className="size-3" aria-hidden />
          ) : action === 'launch' ? (
            <Play className="size-3" aria-hidden />
          ) : (
            <Wand2 className="size-3" aria-hidden />
          )}
          {label}
        </Button>
        {action === 'download' && (
          <Button
            type="button"
            variant="outline"
            size="xs"
            disabled={locked}
            data-testid={`${testId}-redetect`}
            onClick={onRedetect}
            className="h-7 px-2.5 text-2xs"
          >
            {t('components.native-chat.composer.shield.guideVmRedetectBtn', 'Check again')}
          </Button>
        )}
      </div>
    </div>
  )
}
