import { useState } from 'react'
import { defineFixture } from '@/component-fixtures/component-fixture'
import { useAppStore } from '@/store'
import type { SessionOptionDescriptor } from '../../../../../../../shared/native-chat/input/native-chat-session-options'
import { NativeChatSessionOptionPopover } from './NativeChatSessionOptionPopover'
import type { NativeChatCcSwitchControl } from './use-native-chat-cc-switch'

const models = [
  { value: 'gpt-5.6-sol', label: 'GPT-5.6 Sol', description: 'Flagship depth for hard problems' },
  {
    value: 'gpt-5.6-terra',
    label: 'GPT-5.6 Terra',
    description: 'Balanced speed and reasoning'
  },
  { value: 'gpt-5.6-luna', label: 'GPT-5.6 Luna', description: 'Fast replies for light work' },
  { value: 'gpt-5.5', label: 'GPT-5.5', description: 'Previous generation' },
  {
    value: 'claude-opus-5',
    label: 'Claude Opus 5',
    description: 'Deepest reasoning, long context'
  },
  {
    value: 'claude-sonnet-5',
    label: 'Claude Sonnet 5',
    description: 'Agentic coding and tool use'
  },
  { value: 'claude-haiku-4.5', label: 'Claude Haiku 4.5', description: 'Quick drafts at low cost' },
  { value: 'grok-4.6', label: 'Grok 4.6', description: 'Flagship with live search' },
  { value: 'grok-4.20', label: 'Grok 4.20', description: 'Extended reasoning for tough prompts' },
  { value: 'grok-4.5', label: 'Grok 4.5', description: 'Previous generation, broad knowledge' },
  {
    value: 'gemini-3.8-flash',
    label: 'Gemini 3.8 Flash',
    description: 'Fast multimodal all rounder'
  }
]

const singleLineModels = [
  { value: 'gpt-5.6-sol', label: 'gpt-5.6-sol' },
  { value: 'gpt-5.6-terra', label: 'GPT-5.6 Terra', description: 'Balanced speed and reasoning' },
  { value: 'gpt-5.6-luna', label: 'GPT-5.6 Luna', description: 'Fast replies for light work' },
  {
    value: 'gpt-5.5-codex-preview-long-model-id',
    label: 'GPT-5.5 Codex Preview Long Model Name'
  }
]

const effortChoices = [
  { value: 'low', label: 'Low' },
  { value: 'medium', label: 'Medium' },
  { value: 'default', label: 'Default' },
  { value: 'high', label: 'High' },
  { value: 'max', label: 'Max' }
]

const nativeOnly: NativeChatCcSwitchControl = {
  app: undefined,
  available: false,
  providers: [],
  selection: null,
  busy: false,
  error: null,
  refresh: () => {},
  select: async () => {},
  startChat: async () => {}
}

function ModelReferenceFixture({
  height = '389px',
  pending = false,
  noEffort = false,
  manyModels = false,
  fidelity = false,
  singleLine = false
}: {
  height?: string
  pending?: boolean
  noEffort?: boolean
  manyModels?: boolean
  fidelity?: boolean
  singleLine?: boolean
}): React.JSX.Element {
  const [model, setModel] = useState(singleLine ? 'gpt-5.6-sol' : 'grok-4.6')
  const [effort, setEffort] = useState(fidelity ? 'high' : 'max')
  const modelOption: SessionOptionDescriptor = {
    id: 'model',
    label: 'Model',
    category: 'model',
    transport: 'agent-session',
    settable: true,
    valueSource: 'applied',
    kind: {
      type: 'select',
      currentValue: model,
      choices: singleLine
        ? singleLineModels
        : manyModels
          ? [
              ...models,
              ...Array.from({ length: 40 }, (_, index) => ({
                value: `gpt-fixture-${index}`,
                label: `Fixture model ${index}`
              }))
            ]
          : models
    }
  }
  const effortOption: SessionOptionDescriptor = {
    id: 'effort',
    label: 'Reasoning level',
    category: 'thought_level',
    transport: 'agent-session',
    settable: true,
    valueSource: 'applied',
    kind: {
      type: 'select',
      currentValue: effort,
      choices: fidelity
        ? effortChoices.filter((choice) => choice.value !== 'default')
        : effortChoices
    }
  }

  return (
    <div className="native-chat-appearance relative" style={{ height }}>
      <div className="absolute top-3 left-1/2 flex max-w-full -translate-x-1/2 items-center [&>button:first-child]:hidden sm:left-[calc(50%_-_20.5px)]">
        <NativeChatSessionOptionPopover
          ccSwitch={{ ...nativeOnly, busy: pending }}
          onPickModel={async (value) => setModel(value)}
          model={modelOption}
          options={noEffort ? [modelOption] : [modelOption, effortOption]}
          isWorking={false}
          pendingIds={new Set()}
          request={null}
          onSet={(option, value) => {
            if (option.id === 'effort' && typeof value === 'string') {
              setEffort(value)
            }
          }}
          onAction={() => {}}
        />
      </div>
      <output data-fixture-state={JSON.stringify({ model, effort })} className="sr-only" />
    </div>
  )
}

export const reference = defineFixture({
  width: 663,
  setup: () => {
    const { settings } = useAppStore.getState()
    if (settings) {
      useAppStore.setState({ settings: { ...settings, uiLanguage: 'en' } })
    }
  },
  render: () => <ModelReferenceFixture />
})

export const wide = defineFixture({
  ...reference,
  width: 1248,
  render: () => <ModelReferenceFixture height="868px" />,
  interact: async (frame) => {
    const trigger = frame.querySelector<HTMLButtonElement>('[data-variant="model-picker"]')
    trigger?.click()
    trigger?.style.setProperty('visibility', 'hidden')
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()))
    document.querySelector<HTMLButtonElement>('[data-model-brand="openai"]')?.click()
  }
})

export const narrow = defineFixture({ ...reference, width: 320 })
export const fidelity = defineFixture({
  ...reference,
  width: 800,
  render: () => <ModelReferenceFixture fidelity />
})

export const pending = defineFixture({
  ...reference,
  render: () => <ModelReferenceFixture pending />
})

export const noEffort = defineFixture({
  ...reference,
  render: () => <ModelReferenceFixture noEffort />
})

export const manyModels = defineFixture({
  ...reference,
  render: () => <ModelReferenceFixture manyModels />
})

export const singleLineRows = defineFixture({
  ...reference,
  width: 320,
  render: () => <ModelReferenceFixture singleLine height="540px" />,
  interact: async (frame) => {
    const trigger = frame.querySelector<HTMLButtonElement>('[data-variant="model-picker"]')
    trigger?.click()
    trigger?.style.setProperty('visibility', 'hidden')
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()))
  }
})
