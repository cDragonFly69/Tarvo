import { ChevronRight, RefreshCw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { SecuritySurface } from '@/components/ui/security-surface'
import { useIntlLocale, useTranslate, type Translate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import type {
  AgentEnvironmentAgent,
  AgentEnvironmentSettingsSection,
  AgentEnvironmentStatus
} from '../../../../shared/agent-environment/agent-environment-types'
import type { EnvironmentOperation } from './use-agent-environment'
import { CheckRow, CheckStatusIcon } from './AgentEnvironmentCheckRow'
import { AgentEnvironmentSystemChanges } from './AgentEnvironmentSystemChanges'

function operationName(operation: EnvironmentOperation, host: string, t: Translate): string {
  switch (operation) {
    case 'loading':
      return t('agentEnvironment.loading', 'Reading saved results…')
    case 'checking':
      return t('agentEnvironment.checking', 'Checking environment…')
    case 'applying':
      return t(
        'agentEnvironment.applying',
        'Applying settings; confirm system authorization on {{host}} if prompted…',
        { host }
      )
    case 'restoring':
      return t(
        'agentEnvironment.restoring',
        'Restoring settings; confirm system authorization on {{host}} if prompted…',
        { host }
      )
  }
}

export type AgentEnvironmentPanelProps = {
  agent: AgentEnvironmentAgent
  hostName: string
  status: AgentEnvironmentStatus
  pending: EnvironmentOperation | null
  error: string | null
  onCheck: () => void
  onReload: () => void
  onApply: () => void
  onRestore: () => void
  onOpenSettings?: (section: AgentEnvironmentSettingsSection) => void
}

export function AgentEnvironmentPanel({
  agent,
  hostName,
  status,
  pending,
  error,
  onCheck,
  onReload,
  onApply,
  onRestore,
  onOpenSettings
}: AgentEnvironmentPanelProps): React.JSX.Element {
  const t = useTranslate()
  const locale = useIntlLocale()
  const report = status.report
  const mainland = report?.checks.some((check) => check.mainland)
  const allOk = Boolean(
    report?.checks.length &&
    report.checks.every(
      (check) => check.status === 'ok' && !check.mainland && !check.regionRestricted
    )
  )
  const hasWarning = report?.checks.some(
    (check) => check.status === 'warning' || check.mainland || check.regionRestricted
  )
  const summary = mainland
    ? t('agentEnvironment.summaryMainland', 'Mainland China information detected')
    : allOk
      ? t('agentEnvironment.summaryOk', 'All detected items are normal')
      : hasWarning
        ? t('agentEnvironment.summaryReview', 'Some settings need review')
        : t('agentEnvironment.summaryUnavailable', 'Environment status is incomplete')
  const route =
    report?.route.kind === 'proxy'
      ? t('agentEnvironment.routeProxy', 'Proxy: {{endpoint}}', {
          endpoint: report.route.endpoint ?? t('agentEnvironment.unavailableValue', 'Unavailable')
        })
      : report?.route.kind === 'direct'
        ? t('agentEnvironment.routeDirect', 'Network route: direct connection')
        : t('agentEnvironment.routeUnresolved', 'Network route could not be determined')
  const busy = pending !== null
  return (
    <SecuritySurface>
      <div className="@container space-y-3 text-foreground">
        <div
          className={cn(
            'rounded-xl border p-3.5',
            mainland
              ? 'border-destructive/50 bg-destructive/5'
              : hasWarning
                ? 'border-status-warning-border bg-status-warning-background'
                : 'border-border'
          )}
        >
          <div className="flex flex-wrap items-start gap-2.5">
            <span className={mainland ? '[&_svg]:text-destructive' : undefined}>
              <CheckStatusIcon status={allOk ? 'ok' : hasWarning ? 'warning' : 'unavailable'} />
            </span>
            <div className="min-w-0 flex-1 basis-40 space-y-1">
              <p className={cn('text-sm font-semibold', mainland && 'text-destructive')}>
                {summary}
              </p>
              {mainland ? (
                <p className="text-xs leading-4 text-muted-foreground">
                  {t(
                    'agentEnvironment.summaryMainlandDetail',
                    'Network or system settings contain mainland China information. Review the highlighted items for possible AI service restrictions.'
                  )}
                </p>
              ) : null}
              <p className="text-xs text-muted-foreground">
                {report
                  ? t('agentEnvironment.checkedAt', 'Last checked: {{time}}', {
                      time: new Intl.DateTimeFormat(locale, {
                        dateStyle: 'medium',
                        timeStyle: 'short'
                      }).format(report.checkedAt)
                    })
                  : t('agentEnvironment.noReport', 'No saved result on this host.')}
              </p>
            </div>
            <Button type="button" variant="outline" size="sm" disabled={busy} onClick={onCheck}>
              <RefreshCw />
              {t('agentEnvironment.recheck', 'Check again')}
            </Button>
          </div>
        </div>
        {pending ? (
          <p role="status" className="text-xs text-muted-foreground">
            {operationName(pending, hostName, t)}
          </p>
        ) : null}
        {error || status.reportError ? (
          <div
            role="alert"
            className="space-y-3 rounded-lg border border-status-warning-border bg-status-warning-background p-4"
          >
            {error ? (
              <p className="text-sm text-status-warning-text wrap-anywhere">
                {error.includes('authorization was cancelled')
                  ? t(
                      'muyu.environmentCheck.fixCancelled',
                      'Administrator approval was cancelled. Check saved settings before retrying.'
                    )
                  : error}
              </p>
            ) : null}
            {status.reportError ? (
              <p className="text-sm text-status-warning-text wrap-anywhere">{status.reportError}</p>
            ) : null}
            <Button type="button" variant="outline" size="sm" disabled={busy} onClick={onReload}>
              {t('agentEnvironment.reload', 'Reload saved state')}
            </Button>
          </div>
        ) : null}
        {report ? (
          <div className="divide-y divide-border overflow-hidden rounded-xl border border-border">
            {report.checks.map((check) => (
              <CheckRow
                key={check.id}
                check={check}
                route={route}
                platform={report.platform}
                onOpenSettings={busy ? undefined : onOpenSettings}
              />
            ))}
          </div>
        ) : null}
        <details
          className="group rounded-lg border border-border p-3.5"
          open={Boolean(status.restore)}
        >
          <summary className="flex cursor-pointer list-none items-center gap-2 text-sm font-medium [&::-webkit-details-marker]:hidden">
            <ChevronRight className="size-4 shrink-0 group-open:rotate-90" aria-hidden />
            {t('agentEnvironment.systemConfiguration', 'System configuration and restore')}
          </summary>
          <div className="mt-3">
            <AgentEnvironmentSystemChanges
              agent={agent}
              hostName={hostName}
              status={status}
              disabled={busy}
              applying={pending === 'applying'}
              onApply={onApply}
              onRestore={onRestore}
            />
          </div>
        </details>
        <details className="group rounded-lg border border-border p-4">
          <summary className="flex cursor-pointer list-none items-center gap-2 text-sm font-medium [&::-webkit-details-marker]:hidden">
            <ChevronRight className="size-4 shrink-0 group-open:rotate-90" aria-hidden />
            {t('agentEnvironment.manual', 'Manual system settings')}
          </summary>
          <div className="mt-3 space-y-2 text-xs text-muted-foreground">
            <p>
              {t('agentEnvironment.manualHost', 'Make these changes on {{host}}.', {
                host: hostName
              })}
            </p>
            {report?.platform === 'darwin' ? (
              <>
                <p>
                  {t(
                    'agentEnvironment.locationPath',
                    'Location: System Settings > Privacy & Security > Location Services. Location services are never changed automatically.'
                  )}
                </p>
                <p>
                  {t(
                    'agentEnvironment.preferencesPath',
                    'Time zone: System Settings > General > Date & Time. Region and languages: System Settings > General > Language & Region.'
                  )}
                </p>
                {onOpenSettings ? (
                  <div className="flex flex-wrap gap-2 pt-1">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={busy}
                      onClick={() => onOpenSettings('location')}
                    >
                      {t('agentEnvironment.check.location', 'Location services')}
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={busy}
                      onClick={() => onOpenSettings('timezone')}
                    >
                      {t('agentEnvironment.openDateTime', 'Open date and time')}
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={busy}
                      onClick={() => onOpenSettings('region')}
                    >
                      {t('agentEnvironment.openLanguageRegion', 'Open language and region')}
                    </Button>
                  </div>
                ) : null}
              </>
            ) : (
              <p>
                {t(
                  'agentEnvironment.manualOtherPlatform',
                  'Use this host’s system settings to review location access, time zone, region, and preferred languages. Location services are never changed automatically.'
                )}
              </p>
            )}
          </div>
        </details>
        <p className="text-xs text-muted-foreground">
          {t(
            'agentEnvironment.privacy',
            'Checks anonymously contact ipapi.co for the network exit location and the agent’s official API. No account, key, or chat content is sent. An API response confirms connectivity only, not sign-in status or model availability.'
          )}
        </p>
      </div>
    </SecuritySurface>
  )
}
