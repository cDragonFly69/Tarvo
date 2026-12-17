import { RotateCcw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { SettingsGroup } from '@/components/settings/section-layout/SettingsGroup'
import { useTranslate, type Translate } from '@/i18n/use-translate'
import { environmentAgentLabel } from './agent-environment-target'
import type {
  AgentEnvironmentAgent,
  AgentEnvironmentStatus,
  SystemEnvironmentChange,
  SystemPreferenceKey,
  SystemPreferenceValue
} from '../../../../shared/agent-environment/agent-environment-types'

function preferenceName(key: SystemPreferenceKey, t: Translate): string {
  switch (key) {
    case 'timezone':
      return t('agentEnvironment.preference.timezone', 'Time zone')
    case 'locale':
      return t('agentEnvironment.preference.locale', 'Region')
    case 'languages':
      return t('agentEnvironment.preference.languages', 'Preferred languages')
  }
}

function preferenceValue(value: SystemPreferenceValue, t: Translate): string {
  if (value === null) {
    return t('agentEnvironment.unset', 'Not set')
  }
  return Array.isArray(value) ? value.join(', ') : value
}

function ChangePreview({
  changes,
  restoring = false
}: {
  changes: SystemEnvironmentChange[]
  restoring?: boolean
}): React.JSX.Element {
  const t = useTranslate()
  return (
    <div className="divide-y divide-border">
      {changes.map((change) => (
        <div key={change.key} className="space-y-2 py-3">
          <p className="text-sm font-medium">{preferenceName(change.key, t)}</p>
          <dl className="grid gap-2 text-xs @sm:grid-cols-2 @sm:gap-4">
            <div className="min-w-0 space-y-1">
              <dt className="text-muted-foreground">
                {restoring
                  ? t('agentEnvironment.configuredValue', 'Configured value')
                  : t('agentEnvironment.before', 'Current value')}
              </dt>
              <dd className="font-mono wrap-anywhere">
                {preferenceValue(restoring ? change.after : change.before, t)}
              </dd>
            </div>
            <div className="min-w-0 space-y-1">
              <dt className="text-muted-foreground">
                {restoring
                  ? t('agentEnvironment.originalValue', 'Original value')
                  : t('agentEnvironment.after', 'Will change to')}
              </dt>
              <dd className="font-mono wrap-anywhere">
                {preferenceValue(restoring ? change.before : change.after, t)}
              </dd>
            </div>
          </dl>
        </div>
      ))}
    </div>
  )
}

export function AgentEnvironmentSystemChanges({
  agent,
  status,
  hostName,
  disabled,
  applying,
  onApply,
  onRestore
}: {
  agent: AgentEnvironmentAgent
  status: AgentEnvironmentStatus
  hostName: string
  disabled: boolean
  applying?: boolean
  onApply: () => void
  onRestore: () => void
}): React.JSX.Element | null {
  const t = useTranslate()
  const { report, restore } = status
  const impact = t(
    'agentEnvironment.systemImpact',
    'These are system settings on {{host}} and affect all apps. Confirm any administrator prompt on that host.',
    { host: hostName }
  )
  if (restore) {
    const owner = environmentAgentLabel(restore.agent)
    return (
      <SettingsGroup title={t('agentEnvironment.restoreTitle', 'Saved system settings')}>
        <div className="space-y-3 py-4">
          <p className="text-sm">
            {restore.agent !== agent
              ? t(
                  'agentEnvironment.restoreOtherAgent',
                  'Restore the settings saved for {{agent}} before configuring another agent.',
                  { agent: owner }
                )
              : t(
                  'agentEnvironment.restoreAvailable',
                  'The original system settings are saved on this host and can be restored after switching agents or restarting Tavro.'
                )}
          </p>
          {restore.phase === 'applied' &&
            restore.changes.some((change) => change.key === 'languages') && (
              <p className="text-xs text-muted-foreground">
                {t(
                  'muyu.environmentCheck.restartHint',
                  'The preferred system language changed; other apps pick it up the next time they open.'
                )}
              </p>
            )}
          {restore.phase !== 'applied' ? (
            <p className="text-xs text-status-warning-text">
              {t(
                'agentEnvironment.incompleteChange',
                'The saved system changes are not confirmed complete. You can restore the original settings.'
              )}
            </p>
          ) : null}
          {restore.conflicts.length > 0 ? (
            <p role="alert" className="text-xs text-status-warning-text">
              {t(
                'agentEnvironment.conflicts',
                'Changed manually since configuration: {{fields}}. These values are preserved. Restore again to recover the other fields; set each conflicting field back to its original value, then retry to clear the recovery record.',
                {
                  fields: restore.conflicts.map((key) => preferenceName(key, t)).join(', ')
                }
              )}
            </p>
          ) : null}
          <ChangePreview changes={restore.changes} restoring />
          <p className="text-xs text-muted-foreground">{impact}</p>
          <Button
            type="button"
            variant="outline"
            size="responsive-sm"
            className="max-w-full"
            disabled={disabled}
            onClick={onRestore}
          >
            <RotateCcw className="@max-xs:hidden" />
            <span className="truncate">
              {t('agentEnvironment.restore', 'Restore {{agent}} system settings', { agent: owner })}
            </span>
          </Button>
        </div>
      </SettingsGroup>
    )
  }
  if (!report) {
    return (
      <p className="text-xs text-muted-foreground">
        {t(
          'agentEnvironment.configurationNeedsReport',
          'Run an environment check or reload saved state to see available changes and recovery records.'
        )}
      </p>
    )
  }
  if (!report.configurable) {
    return (
      <p className="text-xs text-muted-foreground">
        {t(
          'agentEnvironment.manualPlatform',
          'This host supports detection. Adjust its system settings manually.'
        )}
      </p>
    )
  }
  if (report.changes.length === 0) {
    const egress = report.checks.find((check) => check.id === 'egress')
    return (
      <div className="space-y-2 text-xs text-muted-foreground">
        <p>
          {egress?.status === 'ok'
            ? t('agentEnvironment.noChanges', 'No automatic system changes are needed.')
            : t(
                'agentEnvironment.configurationNeedsLocation',
                'Automatic configuration needs a verified IP location on the agent’s route. Check again after the location lookup succeeds, or open system settings below.'
              )}
        </p>
        <p>
          {t(
            'agentEnvironment.noRestore',
            'No original settings have been saved for restoration. Tavro saves them before applying system changes.'
          )}
        </p>
      </div>
    )
  }
  return (
    <SettingsGroup title={t('agentEnvironment.configureTitle', 'Review system changes')}>
      <div className="py-4">
        <p className="text-sm">
          {t(
            'agentEnvironment.configureDescription',
            'Use the detected network location for these system settings. Your current values will be saved for restoration.'
          )}
        </p>
        <ChangePreview changes={report.changes} />
        <p className="mb-3 text-xs text-muted-foreground">{impact}</p>
        <Button type="button" size="sm" disabled={disabled} onClick={onApply}>
          {applying
            ? t('muyu.environmentCheck.fixing', 'Fixing…')
            : t('agentEnvironment.apply', 'Apply listed changes')}
        </Button>
      </div>
    </SettingsGroup>
  )
}
