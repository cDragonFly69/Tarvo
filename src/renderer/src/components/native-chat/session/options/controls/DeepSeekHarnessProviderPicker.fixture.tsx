import { defineFixture } from '@/component-fixtures/component-fixture'
import { setRendererUiLanguage } from '@/i18n/i18n'
import type { CcSwitchProvider } from '../../../../../../../shared/cc-switch/cc-switch-types'
import type { SessionOptionDescriptor } from '../../../../../../../shared/native-chat/input/native-chat-session-options'
import { NativeChatModelSelectionNotice } from '../../../messages/notices/NativeChatModelSelectionNotice'
import { NativeChatSessionOptionPopover } from './NativeChatSessionOptionPopover'
import type { NativeChatCcSwitchControl } from './use-native-chat-cc-switch'

const dshModelDescriptor: SessionOptionDescriptor = {
  id: 'model',
  label: 'Model',
  category: 'model',
  transport: 'agent-session',
  valueSource: 'applied',
  settable: true,
  kind: {
    type: 'select',
    currentValue: 'deepseek-chat',
    choices: [
      {
        value: 'deepseek-chat',
        label: 'DeepSeek Chat',
        description: 'Balanced reasoning and speed'
      },
      {
        value: 'deepseek-reasoner',
        label: 'DeepSeek Reasoner',
        description: 'Deep chain-of-thought'
      }
    ]
  }
}

const codexProviders: CcSwitchProvider[] = [
  {
    id: 'ccs-deepseek-api',
    name: 'DeepSeek Official API',
    current: false,
    authentication: 'api',
    models: [
      { id: 'deepseek-chat', label: 'DeepSeek V3', reasoningLevels: [] },
      { id: 'deepseek-reasoner', label: 'DeepSeek R1', reasoningLevels: ['high'] }
    ]
  }
]

const dshControl: NativeChatCcSwitchControl = {
  app: undefined,
  currentClientApp: 'dsh',
  available: true,
  providers: [],
  selection: null,
  error: null,
  busy: false,
  refresh: () => {},
  select: async () => {},
  startChat: async () => {}
}

function DeepSeekHarnessPickerDemo(): React.JSX.Element {
  return (
    <div className="flex min-h-[560px] items-start justify-center bg-background p-6">
      <NativeChatSessionOptionPopover
        agent="dsh"
        ccSwitch={dshControl}
        model={dshModelDescriptor}
        options={[dshModelDescriptor]}
        isWorking={false}
        pendingIds={new Set()}
        request={null}
        onPickModel={async () => ({ ok: true })}
        onSet={() => {}}
        onAction={() => {}}
      />
    </div>
  )
}

export const dshProviderSourcesOpen = defineFixture({
  width: 780,
  setup: () => {
    setRendererUiLanguage('zh')
    Reflect.set(window.api, 'ccSwitch', {
      officialModels: async () => ({
        models: [],
        error: null,
        nextCheckAt: Date.now() + 24 * 60 * 60_000
      }),
      accounts: async () => [],
      list: async ({ app }: { app: 'claude' | 'codex' }) => (app === 'codex' ? codexProviders : []),
      models: async () => []
    })
  },
  interact: async (frame) => {
    frame.querySelector<HTMLButtonElement>('button[data-model-picked]')?.click()
    await new Promise((resolve) => setTimeout(resolve, 250))
    document.querySelector<HTMLButtonElement>('[data-provider-field] button')?.click()
    await new Promise((resolve) => setTimeout(resolve, 250))
  },
  render: () => <DeepSeekHarnessPickerDemo />
})

const kernexProviderId = `ccs-${'22'.repeat(32)}`
const kernexProvider: CcSwitchProvider = {
  id: kernexProviderId,
  name: 'kernex',
  current: true,
  authentication: 'api',
  models: [
    {
      id: 'kernex/deepseek-flash',
      label: 'deepseek-flash',
      reasoningLevels: ['off', 'low', 'high', 'max'],
      reasoningConfigured: true,
      configured: true
    }
  ]
}

const dshKernexModelDescriptor: SessionOptionDescriptor = {
  id: 'model',
  label: 'Model',
  category: 'model',
  transport: 'agent-session',
  valueSource: 'applied',
  settable: true,
  kind: {
    type: 'select',
    currentValue: '["kernex","deepseek-flash"]',
    choices: [{ value: '["kernex","deepseek-flash"]', label: 'deepseek-flash' }]
  }
}

const dshKernexEffortDescriptor: SessionOptionDescriptor = {
  id: 'effort',
  label: 'Effort',
  category: 'thought_level',
  transport: 'agent-session',
  valueSource: 'applied',
  settable: true,
  kind: {
    type: 'select',
    currentValue: 'high',
    choices: [
      { value: 'off', label: 'Off' },
      { value: 'low', label: 'Low' },
      { value: 'high', label: 'High' },
      { value: 'max', label: 'Max' }
    ]
  }
}

const dshKernexControl: NativeChatCcSwitchControl = {
  app: 'dsh',
  currentClientApp: 'dsh',
  available: true,
  providers: [kernexProvider],
  selection: {
    route: {
      app: 'dsh',
      providerId: kernexProviderId,
      model: '["kernex","deepseek-flash"]',
      effort: 'high'
    },
    modelPicked: true,
    canChange: true,
    canChangeOptions: true
  },
  error: null,
  busy: false,
  refresh: () => {},
  select: async () => {},
  startChat: async () => {}
}

export const dshKernexCleanLabel = defineFixture({
  width: 720,
  setup: () => {
    setRendererUiLanguage('zh')
    Reflect.set(window.api, 'ccSwitch', {
      officialModels: async () => ({
        models: [],
        error: null,
        nextCheckAt: Date.now() + 24 * 60 * 60_000
      }),
      accounts: async () => [],
      list: async () => [kernexProvider],
      models: async () => kernexProvider.models
    })
  },
  render: () => (
    <div className="flex min-h-[240px] flex-col justify-between gap-8 bg-background p-6">
      <NativeChatModelSelectionNotice
        selection={{
          model: '["kernex","deepseek-flash"]',
          effort: 'high',
          source: 'api',
          sourceName: 'kernex'
        }}
      />
      <div className="flex items-center justify-start border-t border-border/60 pt-4">
        <NativeChatSessionOptionPopover
          agent="dsh"
          ccSwitch={dshKernexControl}
          model={dshKernexModelDescriptor}
          options={[dshKernexModelDescriptor, dshKernexEffortDescriptor]}
          isWorking={false}
          pendingIds={new Set()}
          request={null}
          onPickModel={async () => ({ ok: true })}
          onSet={() => {}}
          onAction={() => {}}
        />
      </div>
    </div>
  )
})
