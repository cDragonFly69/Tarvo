import { defineFixture } from '@/component-fixtures/component-fixture'
import { createEmptyRateLimitState } from '../../../../../../../shared/agent-usage/rate-limits/rate-limit-state-factory'
import { getDefaultSettings } from '../../../../../../../shared/tavro-profiles/constants'
import { NativeChatModelSources } from './NativeChatModelSources'
import type { NativeChatCcSwitchControl } from './use-native-chat-cc-switch'

const busyControl: NativeChatCcSwitchControl = {
  app: 'codex',
  currentClientApp: 'codex',
  available: true,
  busy: false,
  error: null,
  providers: [
    {
      id: 'sub-gmail',
      name: 'c1762035794@gmail.com',
      current: false,
      authentication: 'official',
      subscription: true,
      models: []
    },
    {
      id: 'kernex',
      name: 'Kernex',
      current: true,
      authentication: 'api',
      models: [{ id: 'gpt-6.1-sol', label: 'GPT-6.1-Sol', reasoningLevels: ['low', 'high'] }]
    },
    {
      id: 'openai-official',
      name: 'OpenAI Official',
      current: false,
      authentication: 'api',
      models: [
        { id: 'gpt-6.1-sol', label: 'GPT-6.1-Sol', reasoningLevels: ['low', 'medium', 'high'] }
      ]
    }
  ],
  selection: {
    route: { app: 'codex', providerId: 'kernex', model: 'gpt-6.1-sol' },
    canChange: false,
    canChangeOptions: true,
    modelPicked: true,
    reason: '当前对话正在运行中；点选其他账号可先浏览模型，停止当前回复后即可切换本对话来源。',
    reasonCode: 'busy'
  },
  refresh: () => {},
  select: async () => {},
  startChat: async () => {}
}

export const busySelectable = defineFixture({
  width: 400,
  store: { settings: { ...getDefaultSettings('/fixture'), uiLanguage: 'zh' } },
  render: () => (
    <div className="bg-background p-4">
      <div className="rounded-xl border border-border bg-popover shadow-lg">
        <NativeChatModelSources
          control={busyControl}
          alternate={{ providers: [], error: null }}
          antigravity={{
            providers: [
              {
                id: 'antigravity-account:acct-1',
                name: 'dragonfly@gmail.com',
                current: true,
                authentication: 'official',
                subscription: true,
                models: []
              }
            ],
            activeProviderId: 'antigravity-account:acct-1',
            error: null
          }}
          currentApp="codex"
          selectedBrowse={{
            app: 'antigravity',
            providerId: 'antigravity-account:acct-1',
            brand: 'google'
          }}
          reason={busyControl.selection?.reason}
          onBrowse={async () => {}}
          onRefresh={() => {}}
          onManageAccount={() => {}}
        />
      </div>
    </div>
  )
})

const quotaControl: NativeChatCcSwitchControl = {
  ...busyControl,
  providers: [
    {
      id: 'account:system',
      name: 'c1762035794@gmail.com',
      current: true,
      authentication: 'official',
      subscription: true,
      models: []
    },
    {
      id: 'xsj-1000',
      name: 'xsj-1000',
      current: false,
      authentication: 'api',
      models: [{ id: 'gpt-6.1-sol', label: 'GPT-6.1-Sol', reasoningLevels: ['low', 'high'] }]
    }
  ],
  selection: {
    route: { app: 'codex', providerId: 'account:system', model: 'gpt-6.1-sol' },
    canChange: true,
    canChangeOptions: true,
    modelPicked: true,
    nativeAccount: {
      kind: 'account',
      email: 'c1762035794@gmail.com',
      source: 'next-turn'
    }
  }
}

export const withAccountQuotas = defineFixture({
  width: 420,
  store: {
    settings: { ...getDefaultSettings('/fixture'), uiLanguage: 'zh' },
    rateLimits: {
      ...createEmptyRateLimitState(),
      codex: {
        provider: 'codex',
        status: 'ok',
        session: { usedPercent: 66, windowMinutes: 300, resetsAt: null, resetDescription: null },
        weekly: { usedPercent: 62, windowMinutes: 10080, resetsAt: null, resetDescription: null },
        updatedAt: 1,
        error: null
      },
      antigravity: {
        provider: 'antigravity',
        status: 'ok',
        session: null,
        weekly: null,
        buckets: [
          {
            name: 'Gemini Models · 5h',
            usedPercent: 63,
            windowMinutes: 300,
            resetsAt: null,
            resetDescription: null
          },
          {
            name: 'Gemini Models · weekly',
            usedPercent: 90,
            windowMinutes: 10080,
            resetsAt: null,
            resetDescription: null
          },
          {
            name: 'Claude and GPT models · 5h',
            usedPercent: 100,
            windowMinutes: 300,
            resetsAt: null,
            resetDescription: null
          },
          {
            name: 'Claude and GPT models · weekly',
            usedPercent: 100,
            windowMinutes: 10080,
            resetsAt: null,
            resetDescription: null
          }
        ],
        updatedAt: 1,
        error: null
      }
    }
  },
  render: () => (
    <div className="bg-background p-4">
      <div className="rounded-xl border border-border bg-popover shadow-lg">
        <NativeChatModelSources
          control={quotaControl}
          alternate={{ providers: [], error: null }}
          antigravity={{
            providers: [
              {
                id: 'antigravity-account:acct-1',
                name: 'dragonfly54088@gmail.com',
                current: true,
                authentication: 'official',
                subscription: true,
                models: []
              }
            ],
            activeProviderId: 'antigravity-account:acct-1',
            error: null
          }}
          currentApp="codex"
          onBrowse={async () => {}}
          onRefresh={() => {}}
          onManageAccount={() => {}}
        />
      </div>
    </div>
  )
})
