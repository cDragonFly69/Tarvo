import { useState } from 'react'
import { Button } from '@/components/ui/button'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@/components/ui/select'
import { useTranslate } from '@/i18n/use-translate'
import {
  LOCAL_TRANSLATION_MODEL_OPTIONS,
  type LocalTranslationModelId,
  type LocalTranslationSettingsPatch,
  type TranslationState
} from '../../../../../shared/tavro-tools/chat-translation-contract'
import { SettingsRow, SettingsSwitchRow } from '../form-controls/SettingsFormControls'

function formatSpeed(bytesPerSec: number): string {
  if (bytesPerSec <= 0) {
    return ''
  }
  if (bytesPerSec >= 1024 * 1024) {
    return `${(bytesPerSec / (1024 * 1024)).toFixed(1)} MB/s`
  }
  return `${Math.max(1, Math.round(bytesPerSec / 1024))} KB/s`
}

export function LocalTranslationSetting({
  state,
  pending,
  onUpdateSettings,
  onInstall,
  onCancelInstall,
  onRemove
}: {
  state: TranslationState
  pending: boolean
  onUpdateSettings: (patch: LocalTranslationSettingsPatch) => Promise<boolean>
  onInstall: (modelId: LocalTranslationModelId) => Promise<boolean>
  onCancelInstall: () => Promise<boolean>
  onRemove: (modelId: LocalTranslationModelId) => Promise<boolean>
}) {
  const t = useTranslate()
  const [confirmingRemove, setConfirmingRemove] = useState(false)
  const { local, localStatus } = state
  const { installState, installedModels, runtimeState } = localStatus
  const selectedModelId = local.modelId
  const isSelectedInstalled = installedModels.includes(selectedModelId)
  const isInstalling =
    installState.status === 'downloading' ||
    installState.status === 'verifying' ||
    installState.status === 'starting'

  const selectedOption =
    LOCAL_TRANSLATION_MODEL_OPTIONS.find((item) => item.id === selectedModelId) ??
    LOCAL_TRANSLATION_MODEL_OPTIONS[0]

  const modelDescription =
    !isSelectedInstalled && !isInstalling
      ? t(
          'chatTranslation.localModelHint',
          'Turns on after installation. No API key needed; works offline.'
        )
      : undefined

  const renderActionArea = () => {
    if (isInstalling) {
      const percent = installState.status === 'downloading' ? installState.percent : 100
      const speedText =
        installState.status === 'downloading' ? formatSpeed(installState.bytesPerSec) : ''
      const progressLabel =
        installState.status === 'verifying'
          ? t('chatTranslation.localVerifying', 'Verifying…')
          : installState.status === 'starting'
            ? t('chatTranslation.localStarting', 'Starting…')
            : speedText
              ? `${percent}% · ${speedText}`
              : `${percent}%`

      return (
        <div className="flex items-center gap-2">
          <div className="flex items-center gap-2">
            <div
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={percent}
              className="h-1.5 w-20 overflow-hidden rounded-full bg-muted"
            >
              <div
                className="h-full rounded-full bg-blue-600 transition-all duration-150"
                style={{ width: `${percent}%` }}
              />
            </div>
            <span className="min-w-[4.5rem] text-xs tabular-nums text-muted-foreground">
              {progressLabel}
            </span>
          </div>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="h-7 px-2 text-xs text-muted-foreground"
            onClick={() => void onCancelInstall()}
          >
            {t('chatTranslation.cancel', 'Cancel')}
          </Button>
        </div>
      )
    }

    if (isSelectedInstalled) {
      const statusText =
        runtimeState === 'sleeping'
          ? t('chatTranslation.localSleeping', 'Ready · Sleeping')
          : t('chatTranslation.localEnabled', 'Enabled')

      return (
        <div className="flex items-center gap-2">
          <span className="inline-flex items-center gap-1.5 text-xs text-foreground">
            <span aria-hidden="true" className="size-1.5 rounded-full bg-emerald-500" />
            <span>{statusText}</span>
          </span>
          {confirmingRemove ? (
            <div className="flex items-center gap-1">
              <Button
                type="button"
                size="sm"
                variant="ghost"
                disabled={pending}
                className="h-7 px-2 text-xs text-destructive hover:text-destructive"
                onClick={() => {
                  setConfirmingRemove(false)
                  void onRemove(selectedModelId)
                }}
              >
                {t('chatTranslation.confirmRemove', 'Confirm removal')}
              </Button>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                disabled={pending}
                className="h-7 px-2 text-xs text-muted-foreground"
                onClick={() => setConfirmingRemove(false)}
              >
                {t('chatTranslation.cancel', 'Cancel')}
              </Button>
            </div>
          ) : (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              disabled={pending}
              className="h-7 px-2 text-xs text-muted-foreground"
              onClick={() => setConfirmingRemove(true)}
            >
              {t('chatTranslation.removeModel', 'Remove')}
            </Button>
          )}
        </div>
      )
    }

    return (
      <Button
        type="button"
        size="sm"
        disabled={pending}
        className="h-7 bg-blue-600 px-3 text-xs text-white hover:bg-blue-700"
        onClick={() => {
          setConfirmingRemove(false)
          void onInstall(selectedModelId)
        }}
      >
        {t('chatTranslation.oneClickInstall', 'Install')}
      </Button>
    )
  }

  return (
    <>
      <SettingsRow
        label={t('chatTranslation.localModel', 'Local model')}
        description={modelDescription}
        control={
          <div className="flex flex-wrap items-center justify-end gap-2">
            <Select
              disabled={pending || isInstalling}
              value={selectedModelId}
              onValueChange={(value) => {
                setConfirmingRemove(false)
                void onUpdateSettings({ modelId: value as LocalTranslationModelId })
              }}
            >
              <SelectTrigger
                size="sm"
                aria-label={t('chatTranslation.localModel', 'Local model')}
                className="max-w-full min-w-0"
              >
                <SelectValue>
                  <span className="truncate">{selectedOption.label}</span>
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                {LOCAL_TRANSLATION_MODEL_OPTIONS.map((option) => (
                  <SelectItem key={option.id} value={option.id}>
                    {option.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {renderActionArea()}
          </div>
        }
      />
      <SettingsSwitchRow
        label={t('chatTranslation.idleSleep', 'Sleep when idle')}
        description={t(
          'chatTranslation.idleSleepDescription',
          'Frees memory after 10 minutes without use'
        )}
        checked={local.idleSleepEnabled}
        disabled={pending}
        onChange={() => void onUpdateSettings({ idleSleepEnabled: !local.idleSleepEnabled })}
      />
    </>
  )
}
