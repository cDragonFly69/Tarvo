import type React from 'react'
import { Loader2 } from 'lucide-react'
import { cn } from '@/lib/class-names'
import { useTranslate } from '@/i18n/use-translate'
import { Button } from '@/components/ui/button'
import { Progress } from '@/components/ui/progress'
import {
  isProxyCliInstallAgent,
  proxyCliInstallCommand
} from '../../../../shared/network/proxy-cli-install'
import {
  cancelProxyCli,
  installProxyCli,
  useProxyCliInstallState
} from '@/lib/agent-cli-install/proxy-cli-install-store'
import {
  cliInstallErrorDetail,
  cliInstallErrorText,
  cliInstallInstalledText,
  cliInstallPhaseText,
  isCliInstallActive
} from './proxy-cli-install-view'
import { useRefreshDetectionOnCliInstallSuccess } from './use-proxy-cli-install-detection-refresh'

/** In-app CLI download control for agent catalog rows, launch pickers and onboarding. */
export function AgentInAppCliInstallControl({
  agent,
  showInstalled = true,
  className
}: {
  agent: string
  showInstalled?: boolean
  className?: string
}): React.JSX.Element | null {
  const t = useTranslate()
  const state = useProxyCliInstallState()
  useRefreshDetectionOnCliInstallSuccess(state.snapshot)
  if (!isProxyCliInstallAgent(agent) || !state.apiAvailable) {
    return null
  }
  const entry = state.snapshot.entries.find((candidate) => candidate.agent === agent)
  if (entry && !entry.supported) {
    return null
  }
  const operation = entry?.operation ?? null
  const active = isCliInstallActive(operation)
  const failed = operation?.phase === 'failed'
  const installed = entry?.installed === true
  const status = active ? 'active' : failed ? 'failed' : installed ? 'installed' : 'idle'
  const errorDetail = operation ? cliInstallErrorDetail(operation, t) : null

  return (
    <div
      data-in-app-cli-install={agent}
      data-in-app-cli-install-status={status}
      className={cn('flex flex-wrap items-center gap-2', className)}
    >
      {active && operation ? (
        <>
          <span
            role="status"
            aria-live="polite"
            className="inline-flex items-center gap-1.5 text-xs text-muted-foreground"
          >
            <Loader2 className="size-3 shrink-0 animate-spin" />
            {cliInstallPhaseText(operation, t)}
          </span>
          {operation.phase === 'downloading' && operation.totalBytes ? (
            <Progress
              value={operation.percent ?? 0}
              className="h-1 w-24"
              aria-label={t('settings.agentProxy.cliInstall.progressLabel', '{{agent}} download', {
                agent
              })}
            />
          ) : null}
          <Button
            type="button"
            variant="ghost"
            size="xs"
            onClick={() => void cancelProxyCli(agent)}
          >
            {t('settings.agentProxy.cliInstall.cancel', 'Cancel')}
          </Button>
        </>
      ) : failed && operation ? (
        <>
          <span role="alert" title={errorDetail ?? undefined} className="text-xs text-destructive">
            {cliInstallErrorText(operation.errorCode, t)}
          </span>
          <Button
            type="button"
            variant="outline"
            size="xs"
            onClick={() => void installProxyCli(agent)}
          >
            {t('settings.agentProxy.cliInstall.retry', 'Retry')}
          </Button>
        </>
      ) : installed && showInstalled ? (
        <span className="text-xs text-muted-foreground">
          {entry
            ? cliInstallInstalledText(entry, operation, t)
            : t('settings.agentProxy.cliInstall.installed', 'Installed')}
        </span>
      ) : (
        <>
          <span className="font-mono text-2xs text-muted-foreground">
            {proxyCliInstallCommand(agent)}
          </span>
          <Button
            type="button"
            variant="outline"
            size="xs"
            onClick={() => void installProxyCli(agent)}
          >
            {t('settings.agentProxy.cliInstall.install', 'Install')}
          </Button>
        </>
      )}
    </div>
  )
}
