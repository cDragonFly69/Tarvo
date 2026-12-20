import type { GlobalSettings } from '../../../../../shared/settings/global-settings-types'
import {
  resolveWorkerQuotaSwitchPolicy,
  WORKER_QUOTA_SWITCH_POLICIES,
  type WorkerQuotaSwitchPolicy
} from '../../../../../shared/settings/worker-quota-switch-policy'
import { Label } from '../../ui/label'
import { useTranslate } from '../../../i18n/use-translate'
import { SearchableSetting } from '../section-layout/SearchableSetting'
import { SettingsSegmentedControl } from '../form-controls/SettingsFormControls'
import {
  getWorkerQuotaSwitchDescription,
  getWorkerQuotaSwitchModeDescription,
  getWorkerQuotaSwitchModeLabel,
  getWorkerQuotaSwitchSearchKeywords,
  getWorkerQuotaSwitchTitle
} from './worker-quota-switch-copy'

type WorkerQuotaSwitchPolicySettingProps = {
  settings: GlobalSettings
  updateSettings: (updates: Partial<GlobalSettings>) => void | Promise<void>
}

export function WorkerQuotaSwitchPolicySetting({
  settings,
  updateSettings
}: WorkerQuotaSwitchPolicySettingProps): React.JSX.Element {
  const t = useTranslate()
  const title = getWorkerQuotaSwitchTitle(t)
  const policy = resolveWorkerQuotaSwitchPolicy(settings)
  const description = getWorkerQuotaSwitchDescription(t)
  const setPolicy = (next: WorkerQuotaSwitchPolicy): void => {
    void updateSettings({ workerQuotaSwitchPolicy: next })
  }
  return (
    <SearchableSetting
      title={title}
      description={description}
      keywords={getWorkerQuotaSwitchSearchKeywords()}
    >
      <div data-settings-row="" className="flex flex-col gap-3 py-3">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0 flex-1 basis-48 space-y-0.5">
            <Label>{title}</Label>
            <p className="text-xs text-muted-foreground">{description}</p>
          </div>
          <SettingsSegmentedControl<WorkerQuotaSwitchPolicy>
            value={policy}
            onChange={setPolicy}
            ariaLabel={title}
            size="sm"
            options={WORKER_QUOTA_SWITCH_POLICIES.map((value) => ({
              value,
              label: getWorkerQuotaSwitchModeLabel(value, t)
            }))}
          />
        </div>
        <p data-worker-quota-switch-policy-description="" className="text-xs text-muted-foreground">
          {getWorkerQuotaSwitchModeDescription(policy, t)}
        </p>
      </div>
    </SearchableSetting>
  )
}
