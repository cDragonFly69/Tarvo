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
    try {
      if (skipNextLaunch) {
        await window.api?.environmentCheck.setSkipNextLaunch(true)
      }
      if (action === 'confirm') {
        await window.api?.environmentCheck.confirm()
      }
      await window.api?.environmentCheck.run().catch(() => null)
    } finally {
      onDismiss()
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-6">
      <div className="flex max-h-[85vh] w-full max-w-2xl flex-col gap-3 rounded-lg border border-border bg-popover p-4 shadow-floating">
        <div className="space-y-1">
          <h2 className="text-base font-semibold">
            {t('muyu.environmentCheck.title', '环境检测')}
          </h2>
          <p className="text-xs text-muted-foreground">
            {t(
              'muyu.environmentCheck.modal.startupDescription',
              '启动前置检测（确认进入前不会调用任何后端接口）。建议所有项目不含中国大陆信息且检测通过后再进入应用。'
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
                {t('muyu.environmentCheck.modal.skipNextLaunch', '下次启动不再检测')}
              </label>
            }
          />
        </div>
        <div className="flex items-center justify-end gap-2 border-t border-border pt-2">
          <Button variant="ghost" size="sm" disabled={busy} onClick={() => void finish('continue')}>
            {t('muyu.environmentCheck.modal.continueAnyway', '继续进入')}
          </Button>
          <Button size="sm" disabled={busy} onClick={() => void finish('confirm')}>
            {t('muyu.environmentCheck.modal.enterMuyu', '确认进入')}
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
