import { useState } from 'react'
import { useTranslate } from '@/i18n/use-translate'
import {
  nativeChatTranslationError,
  observeNativeChatTranslationState,
  useNativeChatTranslationState
} from '@/components/native-chat/translation/native-chat-translation-state'
import type {
  TranslationFlags,
  TranslationMode,
  TranslationState
} from '../../../../../shared/tavro-tools/chat-translation-contract'
import { LocalTranslationSetting } from './LocalTranslationSetting'
import { TranslationSourcePicker } from './TranslationSourcePicker'
import {
  SettingsRow,
  SettingsSegmentedControl,
  SettingsSwitchRow
} from '../form-controls/SettingsFormControls'
import { SettingsGroup } from '../section-layout/SettingsGroup'

export function ChatTranslationSetting() {
  const t = useTranslate()
  const state = useNativeChatTranslationState()
  const api = window.api?.nativeChatTranslation
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  if (!api) {
    return null
  }

  const change = (operation: () => Promise<TranslationState>): Promise<boolean> => {
    setPending(true)
    setError(null)
    return Promise.resolve()
      .then(operation)
      .then((next) => {
        observeNativeChatTranslationState(next)
        return true
      })
      .catch((cause: unknown) => {
        setError(nativeChatTranslationError(cause))
        return false
      })
      .finally(() => setPending(false))
  }
  const flip = (id: keyof TranslationFlags): void => {
    if (state) {
      void change(() => api.setFlag(id, !state[id]))
    }
  }
  const modeOptions: readonly { value: TranslationMode; label: string }[] = [
    { value: 'local', label: t('chatTranslation.modeLocal', 'Free, on this computer') },
    { value: 'api', label: t('chatTranslation.modeApi', 'Use an API') }
  ]
  const visibleError =
    error ??
    (state?.localStatus.installState.status === 'error'
      ? state.localStatus.installState.message
      : null)

  return (
    <div id="chat-translation" className="space-y-4">
      <SettingsGroup title={t('chatTranslation.title', 'Chat translation')}>
        <SettingsSwitchRow
          label={t('chatTranslation.outgoing', 'Translate before sending')}
          description={t(
            'chatTranslation.outgoingDescription',
            'Translate Chinese input into English and retain the original after sending.'
          )}
          checked={state?.outgoing ?? false}
          disabled={!state || pending}
          onChange={() => flip('outgoing')}
        />
        <SettingsSwitchRow
          label={t('chatTranslation.incoming', 'Translate completed replies')}
          description={t(
            'chatTranslation.incomingDescription',
            'Show a collapsible Chinese translation below each completed English reply.'
          )}
          checked={state?.incoming ?? false}
          disabled={!state || pending}
          onChange={() => flip('incoming')}
        />
        {state && (
          <>
            <SettingsRow
              label={t('chatTranslation.mode', 'Translation method')}
              control={
                <SettingsSegmentedControl
                  size="sm"
                  ariaLabel={t('chatTranslation.mode', 'Translation method')}
                  value={state.mode}
                  options={modeOptions}
                  onChange={(nextMode) => {
                    if (nextMode !== state.mode && !pending) {
                      void change(() => api.setMode(nextMode))
                    }
                  }}
                />
              }
            />
            {state.mode === 'local' ? (
              <LocalTranslationSetting
                state={state}
                pending={pending}
                onUpdateSettings={(patch) => change(() => api.setLocalSettings(patch))}
                onInstall={(modelId) => change(() => api.installLocalModel(modelId))}
                onCancelInstall={() => change(() => api.cancelLocalInstall())}
                onRemove={(modelId) => change(() => api.removeLocalModel(modelId))}
              />
            ) : (
              <TranslationSourcePicker
                state={state}
                api={api}
                pending={pending}
                onSelect={(source) => change(() => api.selectSource(source))}
                onSave={(input) => change(() => api.saveProfile({ ...input, activate: true }))}
                onClearError={() => setError(null)}
              />
            )}
          </>
        )}
      </SettingsGroup>
      {visibleError ? (
        <p role="alert" className="text-sm text-destructive">
          {visibleError}
        </p>
      ) : null}
    </div>
  )
}
