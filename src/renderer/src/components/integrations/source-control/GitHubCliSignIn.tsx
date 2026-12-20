import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { useClipboardTextCopyFeedback } from '@/hooks/clipboard/use-clipboard-text-copy-feedback'
import { useMountedRef } from '@/hooks/useMountedRef'
import { useTranslate } from '@/i18n/use-translate'
import { openAppHttpLink } from '@/lib/browser/navigation/app-http-link-open'
import { getLocalPreflightContext } from '@/runtime/hosts/preflight/local-preflight-context'
import { useAppStore } from '@/store/index'

const openGitHubDevicePage = (): void => {
  openAppHttpLink('https://github.com/login/device', { destination: 'system' })
}

export function GitHubCliSignIn({
  onConnected
}: {
  onConnected: () => void
}): React.JSX.Element | null {
  const context = useAppStore(getLocalPreflightContext)
  const t = useTranslate()
  const mounted = useMountedRef()
  const [busy, setBusy] = useState(false)
  const [code, setCode] = useState<string>()
  const [failed, setFailed] = useState(false)
  const copy = useClipboardTextCopyFeedback(code ?? '')
  const { signInGitHub, onGitHubLoginCode, cancelGitHubLogin } = window.api.preflight
  if (
    !signInGitHub ||
    !onGitHubLoginCode ||
    !cancelGitHubLogin ||
    context?.runtimeContextKey ||
    context?.wslDistro ||
    context?.wslDefault ||
    context?.projectRuntime?.status === 'repair-required' ||
    context?.projectRuntime?.runtime?.kind === 'wsl'
  ) {
    return null
  }

  const start = async (): Promise<void> => {
    setBusy(true)
    setFailed(false)
    const stopListening = onGitHubLoginCode((nextCode) => {
      if (mounted.current) {
        setCode(nextCode)
        openGitHubDevicePage()
      }
    })
    await (async () => {
      try {
        const outcome = await signInGitHub()
        if (mounted.current) {
          if (outcome === 'connected') {
            onConnected()
          } else {
            setFailed(outcome === 'failed')
          }
        }
      } catch {
        if (mounted.current) {
          setFailed(true)
        }
      }
    })().finally(() => {
      stopListening()
      if (mounted.current) {
        setCode(undefined)
        setBusy(false)
      }
    })
  }

  return (
    <div className="space-y-2">
      {busy ? (
        <>
          <p className="text-xs text-muted-foreground" role="status">
            {code
              ? t('githubCliLogin.enterCode', 'Enter this device code on GitHub:')
              : t('githubCliLogin.waiting', 'Requesting a GitHub device code…')}
            {code ? <code className="ml-1 font-mono text-foreground">{code}</code> : null}
          </p>
          <div className="flex flex-wrap items-center gap-2">
            {code ? (
              <>
                <Button variant="outline" size="sm" onClick={() => void copy.copyText()}>
                  {copy.status === 'copied'
                    ? t('githubCliLogin.copied', 'Copied')
                    : copy.status === 'failed'
                      ? t('githubCliLogin.copyFailed', 'Copy failed')
                      : t('githubCliLogin.copy', 'Copy code')}
                </Button>
                <Button variant="outline" size="sm" onClick={openGitHubDevicePage}>
                  {t('githubCliLogin.open', 'Open GitHub')}
                </Button>
              </>
            ) : null}
            <Button variant="ghost" size="sm" onClick={() => void cancelGitHubLogin()}>
              {t('githubCliLogin.cancel', 'Cancel')}
            </Button>
          </div>
        </>
      ) : (
        <Button size="sm" onClick={() => void start()}>
          {t('githubCliLogin.signIn', 'Sign in to GitHub')}
        </Button>
      )}
      {failed ? (
        <p className="text-xs text-destructive" role="alert">
          {t(
            'githubCliLogin.failed',
            'GitHub CLI sign-in could not finish. Try again or run the terminal command below.'
          )}
        </p>
      ) : null}
    </div>
  )
}
