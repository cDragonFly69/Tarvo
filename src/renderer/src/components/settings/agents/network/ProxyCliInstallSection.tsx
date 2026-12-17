import type React from 'react'
import { Loader2 } from 'lucide-react'
import type { GlobalSettings } from '../../../../../../shared/settings/global-settings-types'
import {
  proxyCliInstallCommand,
  redactProxyCliInstallUrl,
  validateProxyCliInstallUrl
} from '../../../../../../shared/network/proxy-cli-install'
import { useTranslate } from '@/i18n/use-translate'
import { Button } from '../../../ui/button'
import { Progress } from '../../../ui/progress'
import { agentCliProductName } from '../../../agent-cli-update/agent-cli-product-name'
import {
  cancelProxyCli,
  installProxyCli,
  useProxyCliInstallState
} from '../../../../lib/agent-cli-install/proxy-cli-install-store'
import {
  cliInstallErrorDetail,
  cliInstallErrorText,
  cliInstallInstalledText,
  cliInstallPhaseText,
  cliInstallProxyUrlErrorText,
  isCliInstallActive
} from '../../../agent-cli-install/proxy-cli-install-view'
import { useRefreshDetectionOnCliInstallSuccess } from '../../../agent-cli-install/use-proxy-cli-install-detection-refresh'

/** Lists agent CLIs and downloads them in-app through the configured network proxy. */
export function ProxyCliInstallSection({
  settings
}: {
  settings: GlobalSettings
}): React.JSX.Element | null {
  const t = useTranslate()
  const state = useProxyCliInstallState()
  useRefreshDetectionOnCliInstallSuccess(state.snapshot)
  const proxyValidation = validateProxyCliInstallUrl(settings.httpProxyUrl)
  const proxyLabel =
    proxyValidation.ok && proxyValidation.value
      ? redactProxyCliInstallUrl(proxyValidation.value)
      : null
  if (!state.apiAvailable) {
    return null
  }
  const entries = state.snapshot.entries.filter((entry) => entry.supported)
  return (
    <div data-proxy-cli-install-section="" className="space-y-3 border-t border-border/60 pt-4">
      <div className="space-y-1">
        <h4 className="text-sm font-semibold text-foreground">
          {t('settings.agentProxy.cliInstall.title', 'Download CLI tools')}
        </h4>
        <p className="text-xs text-muted-foreground">
          {t(
            'settings.agentProxy.cliInstall.description',
            'Install agent CLIs inside Tavro. When a manual proxy is set above, the download and installer use it directly — no browser download page.'
          )}
        </p>
      </div>
      {!proxyValidation.ok ? (
        <p role="alert" data-proxy-cli-install-proxy="invalid" className="text-xs text-destructive">
          {t(
            'settings.agentProxy.cliInstall.proxyInvalid',
            'The saved proxy address cannot be used for CLI downloads.'
          )}{' '}
          {cliInstallProxyUrlErrorText(proxyValidation.code, t)}
        </p>
      ) : proxyLabel ? (
        <p data-proxy-cli-install-proxy="configured" className="text-xs text-muted-foreground">
          {t('settings.agentProxy.cliInstall.proxyActive', 'Downloads use {{proxy}}', {
            proxy: proxyLabel
          })}
        </p>
      ) : (
        <p data-proxy-cli-install-proxy="direct" className="text-xs text-muted-foreground">
          {t(
            'settings.agentProxy.cliInstall.proxyDirect',
            'No manual proxy is set. Downloads use your system network.'
          )}
        </p>
      )}
      {!state.loaded ? (
        <p role="status" className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <Loader2 className="size-3 animate-spin" />
          {t('settings.agentProxy.cliInstall.loading', 'Checking installed CLIs…')}
        </p>
      ) : entries.length === 0 ? (
        <p className="text-xs text-muted-foreground">
          {t(
            'settings.agentProxy.cliInstall.empty',
            'No CLI installers are available on this platform.'
          )}
        </p>
      ) : (
        <div className="divide-y divide-border/50">
          {entries.map((entry) => {
            const operation = entry.operation
            const busy = isCliInstallActive(operation)
            const failed = operation?.phase === 'failed'
            const disabled = !proxyValidation.ok && !busy
            const errorDetail = operation ? cliInstallErrorDetail(operation, t) : null
            const status = busy
              ? 'active'
              : failed
                ? 'failed'
                : entry.installed
                  ? 'installed'
                  : 'idle'
            const statusText =
              busy && operation
                ? cliInstallPhaseText(operation, t)
                : failed
                  ? t('settings.agentProxy.cliInstall.phaseFailed', 'Install failed')
                  : entry.installed
                    ? cliInstallInstalledText(entry, operation, t)
                    : t('settings.agentProxy.cliInstall.notInstalled', 'Not installed')
            const productName = agentCliProductName(entry.agent, t)
            return (
              <div
                key={entry.agent}
                data-proxy-cli-install-agent={entry.agent}
                data-proxy-cli-install-status={status}
                className="space-y-1.5 py-2 first:pt-0 last:pb-0"
              >
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-foreground">
                      {productName}
                      <span className="ml-2 font-mono text-2xs font-normal text-muted-foreground">
                        {proxyCliInstallCommand(entry.agent)}
                      </span>
                    </p>
                    <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                      {busy ? <Loader2 className="size-3 shrink-0 animate-spin" /> : null}
                      <span className="min-w-0 truncate">{statusText}</span>
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    {busy ? (
                      <Button
                        type="button"
                        variant="ghost"
                        size="xs"
                        onClick={() => void cancelProxyCli(entry.agent)}
                      >
                        {t('settings.agentProxy.cliInstall.cancel', 'Cancel')}
                      </Button>
                    ) : (
                      <Button
                        type="button"
                        variant={entry.installed && !failed ? 'ghost' : 'outline'}
                        size="xs"
                        disabled={disabled}
                        onClick={() => void installProxyCli(entry.agent)}
                      >
                        {failed
                          ? t('settings.agentProxy.cliInstall.retry', 'Retry')
                          : entry.installed
                            ? t('settings.agentProxy.cliInstall.reinstall', 'Reinstall')
                            : t('settings.agentProxy.cliInstall.install', 'Install')}
                      </Button>
                    )}
                  </div>
                </div>
                {busy && operation?.phase === 'downloading' && operation.totalBytes ? (
                  <Progress
                    value={operation.percent ?? 0}
                    className="h-1 w-full"
                    aria-label={t(
                      'settings.agentProxy.cliInstall.progressLabel',
                      '{{agent}} download',
                      { agent: productName }
                    )}
                  />
                ) : null}
                {failed && operation ? (
                  <div role="alert" className="space-y-0.5 text-xs text-destructive">
                    <p>{cliInstallErrorText(operation.errorCode, t)}</p>
                    {errorDetail ? (
                      <p className="wrap-anywhere text-muted-foreground">{errorDetail}</p>
                    ) : null}
                  </div>
                ) : null}
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
