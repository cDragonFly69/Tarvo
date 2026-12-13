import { defineFixture } from '@/component-fixtures/component-fixture'
import type { SessionOptionDescriptor } from '../../../../../../../shared/native-chat/input/native-chat-session-options'
import { getDefaultSettings } from '../../../../../../../shared/tavro-profiles/constants'
import { NativeChatModelIcon } from './NativeChatModelIcon'
import { NativeChatProviderField } from './NativeChatProviderField'
import { NativeChatOptionSpeedFooter, NativeChatReasoningCard } from './NativeChatReasoningCard'
import type { ProviderFieldQuotaSummary } from './provider-field-quota-summary'

const effortDescriptor: SessionOptionDescriptor = {
  id: 'effort',
  label: '思考',
  category: 'thought_level',
  transport: 'agent-session',
  settable: true,
  valueSource: 'applied',
  kind: {
    type: 'select',
    currentValue: 'max',
    choices: [
      { value: 'low', label: 'Low' },
      { value: 'medium', label: 'Medium' },
      { value: 'high', label: 'High' },
      { value: 'max', label: 'Extra high' }
    ]
  }
}

function FooterPreview(props: {
  fast?: boolean
  label: string
  quota: ProviderFieldQuotaSummary
}): React.JSX.Element {
  return (
    <div className="native-chat-appearance bg-background p-4">
      <div className="w-[444px] rounded-xl border border-border/80 bg-popover px-3 py-2.5 shadow-lg">
        <NativeChatReasoningCard
          compact
          effort={effortDescriptor}
          speedControl={
            props.fast !== undefined && (
              <NativeChatOptionSpeedFooter
                speed={{
                  id: 'fastMode',
                  label: 'Fast',
                  category: 'mode',
                  transport: 'agent-session',
                  settable: true,
                  valueSource: 'applied',
                  kind: { type: 'boolean', currentValue: props.fast }
                }}
                disabled={false}
                onSet={() => {}}
                onAction={() => {}}
              />
            )
          }
          options={[]}
          pendingIds={new Set()}
          onSet={() => {}}
          onAction={() => {}}
          leading={
            <NativeChatProviderField
              icon={<NativeChatModelIcon model="gemini-4-neon" label="Gemini" size={14} />}
              label={props.label}
              accessibleName={props.label}
              disabled={false}
              disabledReason={null}
              open={false}
              onOpenChange={() => {}}
              quota={props.quota}
            >
              <div />
            </NativeChatProviderField>
          }
        />
      </div>
    </div>
  )
}

const zhStore = { settings: { ...getDefaultSettings('/fixture'), uiLanguage: 'zh' as const } }

export const antigravityDualPool = defineFixture({
  width: 480,
  store: zhStore,
  render: () => (
    <FooterPreview
      fast
      label="c1762035794@gmail.com"
      quota={{
        tone: 'healthy',
        headerBadge: '剩 63%',
        progressPercent: 63,
        leftLabel: '5h 63%',
        rightLabel: '7d 82%',
        tooltipLines: ['Gemini 5h 63% · Gemini 7d 82%', 'Claude/GPT 5h 100%']
      }}
    />
  )
})

export const lowQuotaWarning = defineFixture({
  width: 480,
  store: zhStore,
  render: () => (
    <FooterPreview
      fast={false}
      label="c1762035794@gmail.com"
      quota={{
        tone: 'critical',
        headerBadge: '仅剩 12%',
        progressPercent: 12,
        primaryDuration: '5h',
        secondaryDuration: '7d',
        secondaryPercent: 74,
        leftLabel: '5h 12%',
        rightLabel: '7d 74%',
        tooltipLines: ['Gemini 5h 12% · Gemini 7d 74%', '1h40min重置']
      }}
    />
  )
})

export const quotaFetchFailed = defineFixture({
  width: 480,
  store: zhStore,
  render: () => (
    <FooterPreview
      label="c1762035794@gmail.com"
      quota={{
        tone: 'failed',
        headerBadge: '--',
        progressPercent: null,
        leftLabel: '5h --',
        rightLabel: '7d --',
        tooltipLines: ['刷新失败']
      }}
    />
  )
})

export const apiDirectRoute = defineFixture({
  width: 480,
  store: zhStore,
  render: () => (
    <FooterPreview
      label="gemini-4-neon"
      quota={{
        tone: 'neutral',
        headerBadge: 'API 直连',
        progressPercent: null,
        leftLabel: 'API 密钥配置',
        rightLabel: '无窗口限额',
        tooltipLines: ['使用 API 密钥直连，不受订阅窗口额度限制。']
      }}
    />
  )
})
