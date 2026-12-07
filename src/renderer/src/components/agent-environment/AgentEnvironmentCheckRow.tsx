import { CircleCheck, CircleHelp, TriangleAlert, ExternalLink } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { useTranslate, type Translate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import type {
  AgentEnvironmentCheck,
  AgentEnvironmentSettingsSection
} from '../../../../shared/agent-environment/agent-environment-types'

function checkName(id: AgentEnvironmentCheck['id'], t: Translate): string {
  switch (id) {
    case 'egress':
      return t('agentEnvironment.check.egress', 'Network exit location')
    case 'location':
      return t('agentEnvironment.check.location', 'Location services')
    case 'timezone':
      return t('agentEnvironment.check.timezone', 'Time zone matches network location')
    case 'region':
      return t('agentEnvironment.check.region', 'Region matches network location')
    case 'language':
      return t('agentEnvironment.check.language', 'Language matches network location')
    case 'connectivity':
      return t('agentEnvironment.check.connectivity', 'Official API connectivity')
  }
}

function checkDetail(detail: string, t: Translate): string {
  switch (detail) {
    case 'anonymousOnly':
      return t(
        'agentEnvironment.detail.anonymousOnly',
        'This anonymous request checks connectivity, not sign-in status or model access.'
      )
    case 'routeUnconfirmed':
      return t(
        'agentEnvironment.detail.routeUnconfirmed',
        'The check could not confirm that it uses the same network route as this agent. Review the route before changing system settings.'
      )
    case 'routeUnavailable':
      return t(
        'agentEnvironment.detail.routeUnavailable',
        'This agent’s network route is unavailable, so its network location could not be checked.'
      )
    default:
      return detail
  }
}

function checkFailure(check: AgentEnvironmentCheck, t: Translate): string | null {
  const failure = check.failure
  if (!failure) {
    return null
  }
  const service =
    check.id === 'egress'
      ? t('agentEnvironment.failure.geoService', 'IP location service (ipapi.co)')
      : t('agentEnvironment.failure.apiService', 'Official AI API')
  switch (failure.kind) {
    case 'http':
      return failure.status === 429
        ? t(
            'agentEnvironment.failure.rateLimited',
            '{{service}} rate-limited this request (HTTP 429). Try again later. This does not mean the proxy connection failed.',
            { service }
          )
        : t('agentEnvironment.failure.http', '{{service}} returned HTTP {{status}}.', {
            service,
            status: failure.status
          })
    case 'timeout':
      return t('agentEnvironment.failure.timeout', '{{service}} timed out. Try again later.', {
        service
      })
    case 'network':
      return t(
        'agentEnvironment.failure.network',
        'Could not connect to {{service}}. Check the proxy, DNS, and network connection.',
        { service }
      )
    case 'invalidResponse':
      return t(
        'agentEnvironment.failure.invalidResponse',
        '{{service}} did not return valid location data. System changes cannot be prepared.',
        { service }
      )
  }
}

export function CheckStatusIcon({
  status
}: {
  status: AgentEnvironmentCheck['status']
}): React.JSX.Element {
  const Icon = status === 'ok' ? CircleCheck : status === 'warning' ? TriangleAlert : CircleHelp
  return (
    <Icon
      aria-hidden
      className={cn(
        'size-4 shrink-0',
        status === 'ok'
          ? 'text-status-success'
          : status === 'warning'
            ? 'text-status-warning-text'
            : 'text-muted-foreground'
      )}
    />
  )
}

export function CheckRow({
  check,
  route,
  platform,
  onOpenSettings
}: {
  check: AgentEnvironmentCheck
  route: string
  platform: string
  onOpenSettings?: (section: AgentEnvironmentSettingsSection) => void
}): React.JSX.Element {
  const t = useTranslate()
  const warning = check.mainland || check.regionRestricted || check.status === 'warning'
  const failure = checkFailure(check, t)
  const guidance =
    check.id === 'egress'
      ? t(
          'agentEnvironment.networkGuidance',
          'Review the proxy server in your network settings, then check again.'
        )
      : check.id === 'timezone'
        ? t(
            'agentEnvironment.timezoneGuidance',
            'System Settings > General > Date & Time. Match the time zone to your network location.'
          )
        : check.id === 'region' || check.id === 'language'
          ? t(
              'agentEnvironment.regionGuidance',
              'System Settings > General > Language & Region. Review the region and preferred languages.'
            )
          : check.id === 'location'
            ? t(
                'agentEnvironment.locationPath',
                'Location: System Settings > Privacy & Security > Location Services. Location services are never changed automatically.'
              )
            : null
  let actual = check.actual ?? t('agentEnvironment.unavailableValue', 'Unavailable')
  if (check.id === 'location') {
    if (check.actual === 'enabled') {
      actual = t('agentEnvironment.locationEnabled', 'Enabled')
    }
    if (check.actual === 'disabled') {
      actual = t('agentEnvironment.locationDisabled', 'Disabled')
    }
    if (check.actual === 'unavailable') {
      actual = t('agentEnvironment.unavailableValue', 'Unavailable')
    }
  }
  return (
    <div data-settings-row className="flex items-start gap-2.5 px-3.5 py-3.5">
      <div className="pt-0.5">
        <span className={check.mainland ? '[&_svg]:text-destructive' : undefined}>
          <CheckStatusIcon status={warning ? 'warning' : check.status} />
        </span>
      </div>
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm font-medium">{checkName(check.id, t)}</p>
          <Badge
            className="shrink-0"
            variant={
              check.mainland
                ? 'destructive'
                : check.regionRestricted
                  ? 'warning'
                  : check.status === 'ok'
                    ? 'success'
                    : check.status === 'warning'
                      ? 'warning'
                      : 'secondary'
            }
          >
            {check.mainland
              ? t('agentEnvironment.mainlandBadge', 'Mainland China warning')
              : check.regionRestricted
                ? t('agentEnvironment.restrictedBadge', 'Region restricted')
                : check.status === 'ok'
                  ? check.id === 'connectivity'
                    ? t('agentEnvironment.responded', 'Responded')
                    : check.id === 'location' && check.actual === 'enabled'
                      ? t('agentEnvironment.locationEnabled', 'Enabled')
                      : t('agentEnvironment.ok', 'Normal')
                  : check.status === 'warning'
                    ? t('agentEnvironment.review', 'Review')
                    : t('agentEnvironment.unavailableValue', 'Unavailable')}
          </Badge>
        </div>
        <p className="font-mono text-xs text-muted-foreground wrap-anywhere">{actual}</p>
        {check.id === 'egress' ? (
          <p className="font-mono text-xs text-muted-foreground wrap-anywhere">{route}</p>
        ) : null}
        {check.expected ? (
          <p className="text-xs text-muted-foreground wrap-anywhere">
            {t('agentEnvironment.expected', 'Expected: {{value}}', { value: check.expected })}
          </p>
        ) : null}
        {check.detail ? (
          <p className="text-xs text-muted-foreground wrap-anywhere">
            {checkDetail(check.detail, t)}
          </p>
        ) : null}
        {failure ? (
          <p className="text-xs text-status-warning-text wrap-anywhere">{failure}</p>
        ) : null}
        {check.mainland ? (
          <p className="text-xs text-destructive">
            {t(
              'agentEnvironment.mainlandDetail',
              'This item contains mainland China information. Review the setting for your actual location.'
            )}
          </p>
        ) : null}
        {check.regionRestricted ? (
          <p className="text-xs text-status-warning-text">
            {t(
              'agentEnvironment.restrictedDetail',
              'This proxy location is outside Claude’s supported regions.'
            )}
          </p>
        ) : null}
        {(warning || check.status === 'unavailable') && guidance && platform === 'darwin' ? (
          <div className="mt-2 flex flex-wrap items-center gap-2 rounded-lg bg-muted/50 px-2.5 py-2 text-xs leading-4 text-muted-foreground">
            <span className="min-w-0 flex-1 basis-40">{guidance}</span>
            {onOpenSettings && check.id !== 'connectivity' ? (
              <Button
                type="button"
                variant="outline"
                size="xs"
                onClick={() =>
                  onOpenSettings(
                    check.id === 'egress'
                      ? 'network'
                      : check.id === 'connectivity'
                        ? 'network'
                        : check.id
                  )
                }
              >
                <ExternalLink className="size-3" />
                {check.id === 'egress'
                  ? t('agentEnvironment.openNetworkSettings', 'Open network settings')
                  : check.id === 'timezone'
                    ? t('agentEnvironment.openDateTime', 'Open date and time')
                    : t('agentEnvironment.openSystemSettings', 'Open system settings')}
              </Button>
            ) : null}
          </div>
        ) : null}
      </div>
    </div>
  )
}
