import { defineFixture } from '../../../component-fixtures/component-fixture'
import { summarizeContextUsage } from '../../../../../shared/native-chat/native-chat-context-usage-summary'
import { NativeChatContextUsageRing } from './NativeChatContextUsageRing'
import { RequestInspectorDock } from './RequestInspectorPanel'
import { getDefaultSettings } from '../../../../../shared/tavro-profiles/constants'
import type { NativeChatContextUsageSummary } from '../../../../../shared/native-chat/native-chat-context-usage-summary'
import type { SessionInspectorQuery } from '../../../../../shared/session-inspector/session-inspector-types'

function contextReadout(
  reading: Pick<NativeChatContextUsageSummary, 'usedTokens' | 'windowTokens' | 'percentage'>,
  options: { language?: 'en' | 'zh' | 'zh-Hant'; width?: number; estimated?: boolean } = {}
) {
  return defineFixture({
    width: options.width ?? 360,
    store: {
      settings: { ...getDefaultSettings('/fixture'), uiLanguage: options.language ?? 'zh' }
    },
    render: () => (
      <div className="flex h-40 items-end justify-center bg-background p-4">
        <NativeChatContextUsageRing
          usage={{ ...reading, estimated: options.estimated ?? false, rows: [] }}
        />
      </div>
    ),
    interact: (frame) => {
      frame.querySelector<HTMLButtonElement>('button[data-native-chat-context-usage]')?.click()
    }
  })
}

export const codexReference = contextReadout({
  usedTokens: 95_000,
  windowTokens: 258_400,
  percentage: 37
})

export const dravionReading = contextReadout({
  usedTokens: 105_614,
  windowTokens: 258_400,
  percentage: 41
})

export const narrowEnglish = contextReadout(
  { usedTokens: 105_614, windowTokens: 258_400, percentage: 41 },
  { language: 'en', width: 280 }
)

export const traditionalChinese = contextReadout(
  { usedTokens: 105_614, windowTokens: 258_400, percentage: 41 },
  { language: 'zh-Hant' }
)

export const overCapacity = contextReadout({
  usedTokens: 205_000,
  windowTokens: 200_000,
  percentage: 103
})

export const estimated = contextReadout(
  { usedTokens: 42_000, windowTokens: 200_000, percentage: 21 },
  { estimated: true }
)

const usage = summarizeContextUsage({
  usedTokens: 607_700,
  windowTokens: 1_000_000,
  percentage: 61,
  estimated: false,
  categories: [
    { name: 'System prompt', tokens: 4_100 },
    { name: 'System tools', tokens: 8_900 },
    { name: 'MCP tools (deferred)', tokens: 542_000, deferred: true },
    { name: 'System tools (deferred)', tokens: 17_000, deferred: true },
    { name: 'Memory files', tokens: 5_700 },
    { name: 'Messages', tokens: 589_000 },
    { name: 'Free space', tokens: 359_300 },
    { name: 'Autocompact buffer', tokens: 33_000 }
  ]
})

export const deferredTools = defineFixture({
  width: 360,
  render: () => (
    <div className="flex h-96 items-end justify-end bg-background p-4">
      <NativeChatContextUsageRing usage={usage} />
    </div>
  ),
  interact: (frame) => {
    frame.querySelector<HTMLButtonElement>('button[data-native-chat-context-usage]')?.click()
  }
})

function liveInspectorQuery(): SessionInspectorQuery {
  const params = typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null
  return {
    provider: params?.get('provider') ?? 'antigravity',
    workspacePath: params?.get('workspacePath') ?? undefined,
    transcriptPath: params?.get('transcriptPath') ?? undefined,
    modelLabel: params?.get('modelLabel') ?? 'Gemini Neon',
    contextWindowTokens: 1_000_000
  }
}

export const sessionInspectorLive = defineFixture({
  width: 1280,
  store: {
    settings: { ...getDefaultSettings('/fixture'), uiLanguage: 'zh' }
  },
  render: () => (
    <div className="flex h-[760px] w-full items-end justify-center bg-background p-8">
      <NativeChatContextUsageRing
        compact
        usage={{
          usedTokens: 95_000,
          windowTokens: 1_000_000,
          percentage: 10,
          estimated: false,
          rows: []
        }}
        query={liveInspectorQuery()}
      />
      <RequestInspectorDock />
    </div>
  )
})
