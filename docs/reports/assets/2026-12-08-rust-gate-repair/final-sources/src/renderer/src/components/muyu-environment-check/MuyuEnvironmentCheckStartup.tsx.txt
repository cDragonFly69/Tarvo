/**
 * 启动前置检测（对齐 Muyu 的 startup 门禁）：
 * 进入应用前先跑一遍环境检测，用户确认后才继续；可以"下次启动不再检测"。
 */
import { useEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import { isWebClientLocation } from '@/app-shell/platform/web-client-location'
import { useAppStore } from '@/store'
import { MuyuEnvironmentCheckPanel } from './MuyuEnvironmentCheckPanel'

function StartupGate({ onDismiss }: { onDismiss: () => void }): React.JSX.Element {
  const t = useTranslate()
  const [skipNextLaunch, setSkipNextLaunch] = useState(false)
  const [busy, setBusy] = useState(false)

  const finish = async (action: 'confirm' | 'continue'): Promise<void> => {
    setBusy(true)
    return (async () => {
      if (skipNextLaunch) {
        await window.api?.environmentCheck.setSkipNextLaunch(true)
      }
      if (action === 'confirm') {
        await window.api?.environmentCheck.confirm()
      }
      await window.api?.environmentCheck.run().catch(() => null)
    })().finally(() => {
      onDismiss()
    })
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-6">
      <div className="flex max-h-[85vh] w-full max-w-2xl flex-col gap-3 rounded-lg border border-border bg-popover p-4 shadow-floating">
        <div className="space-y-1">
          <h2 className="text-base font-semibold">
            {t('muyu.environmentCheck.title', 'Environment check')}
          </h2>
          <p className="text-xs text-muted-foreground">
            {t(
              'muyu.environmentCheck.modal.startupDescription',
              'Startup pre-check (nothing calls the backend before you confirm). Enter once every item is free of mainland China signals and the checks pass.'
            )}
          </p>
        </div>
        <div className="min-h-0 flex-1 overflow-hidden">
          <MuyuEnvironmentCheckPanel
            extraFooter={
              <label className="flex items-center gap-2 text-xs text-muted-foreground">
                <input
                  type="checkbox"
                  checked={skipNextLaunch}
                  onChange={(event) => setSkipNextLaunch(event.target.checked)}
                />
                {t('muyu.environmentCheck.modal.skipNextLaunch', 'Do not check on next launch')}
              </label>
            }
          />
        </div>
        <div className="flex items-center justify-end gap-2 border-t border-border pt-2">
          <Button variant="ghost" size="sm" disabled={busy} onClick={() => void finish('continue')}>
            {t('muyu.environmentCheck.modal.continueAnyway', 'Continue anyway')}
          </Button>
          <Button size="sm" disabled={busy} onClick={() => void finish('confirm')}>
            {t('muyu.environmentCheck.modal.enterMuyu', 'Enter')}
          </Button>
        </div>
      </div>
    </div>
  )
}

export function MuyuEnvironmentCheckStartup({
  ready
}: {
  ready: boolean
}): React.JSX.Element | null {
  const persistedUIReady = useAppStore((s) => s.persistedUIReady)
  const activeModal = useAppStore((s) => s.activeModal)
  const [visible, setVisible] = useState(false)
  const probedRef = useRef(false)
  const dismiss = (): void => setVisible(false)

  useEffect(() => {
    if (!ready || !persistedUIReady || probedRef.current || isWebClientLocation()) {
      return
    }
    probedRef.current = true
    const api = window.api?.environmentCheck
    if (!api) {
      return
    }
    void api.startupState().then((state) => {
      if (state.skipNextLaunch) {
        void api.setSkipNextLaunch(false)
        return
      }
      setVisible(true)
    })
  }, [persistedUIReady, ready])

  if (!visible || Boolean(activeModal)) {
    return null
  }
  return <StartupGate onDismiss={dismiss} />
}
