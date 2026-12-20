import { getDefaultSettings } from '../../../../../shared/tavro-profiles/constants'
import { defineFixture } from '../../../component-fixtures/component-fixture'
import { useAppStore } from '@/store'
import { SettingsGroup } from '../section-layout/SettingsGroup'
import { WorkerQuotaSwitchPolicySetting } from './WorkerQuotaSwitchPolicySetting'

const settings = {
  ...getDefaultSettings('/home/fixture'),
  workerQuotaSwitchPolicy: 'smart' as const,
  uiLanguage: 'zh' as const
}

function Setting(): React.JSX.Element {
  const current = useAppStore((state) => state.settings) ?? settings
  return (
    <div className="w-full bg-background p-4 text-foreground">
      <SettingsGroup title="Agent orchestration">
        <WorkerQuotaSwitchPolicySetting settings={current} updateSettings={() => {}} />
      </SettingsGroup>
    </div>
  )
}

export const smart = defineFixture({
  width: 680,
  store: { settings },
  interact: async () => {
    await new Promise((resolve) => setTimeout(resolve, 600))
  },
  render: () => <Setting />
})
