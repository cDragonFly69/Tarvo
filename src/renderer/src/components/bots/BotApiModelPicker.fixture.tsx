import { useState } from 'react'
import { defineFixture } from '../../component-fixtures/component-fixture'
import type { BotAgentSetup } from './BotAgentLaunchPicker'
import { BotApiModelPicker } from './BotApiModelPicker'

const provider = {
  id: `ccs-${'a'.repeat(64)}`,
  name: 'Development API',
  current: true,
  authentication: 'api' as const,
  models: [
    { id: 'custom-model', label: 'Custom model', reasoningLevels: ['low', 'medium', 'high'] },
    { id: 'second-model', label: 'Second model', reasoningLevels: ['low', 'medium'] }
  ]
}
const longProvider = {
  ...provider,
  id: `ccs-${'b'.repeat(64)}`,
  name: '团队订阅账号 · Google Workspace 企业版（长名称换行验证）'
}
function Picker({
  saved = false,
  fail = false
}: {
  saved?: boolean
  fail?: boolean
}): React.JSX.Element {
  const [value, setValue] = useState<BotAgentSetup>({
    agent: 'codex',
    ...(saved
      ? {
          launch: {
            model: 'custom-model',
            ccSwitch: {
              app: 'codex' as const,
              providerId: provider.id,
              model: 'custom-model',
              effort: 'high'
            }
          }
        }
      : {})
  })
  return (
    <div className="min-h-[420px] bg-background p-4">
      <BotApiModelPicker
        app="codex"
        value={value}
        choices={[{ value: 'gpt-5.5', label: 'GPT-5.5' }]}
        onOpenChange={() => {}}
        onChange={async (next) => {
          if (fail) {
            throw new Error('Fixture: provider selection could not be saved')
          }
          setValue(next)
        }}
      />
      <output data-bot-picker-state className="sr-only">
        {JSON.stringify({
          model: value.launch?.model,
          providerId: value.launch?.ccSwitch?.providerId,
          effort: value.launch?.ccSwitch?.effort ?? value.launch?.options?.effort
        })}
      </output>
    </div>
  )
}
const setupFor = (providers: (typeof provider)[]) => () => {
  Reflect.set(window.api, 'ccSwitch', {
    list: async () => providers,
    accounts: async () => [],
    models: async () => providers[0]?.models ?? [],
    officialModels: async () => ({ models: [], error: null, nextCheckAt: Date.now() + 60000 })
  })
}
const setup = setupFor([provider])
const open = async (frame: HTMLElement) => {
  frame.querySelector<HTMLButtonElement>('button[aria-haspopup="dialog"]')?.click()
  await new Promise((resolve) => requestAnimationFrame(resolve))
}
export const catalog = defineFixture({
  width: 650,
  setup,
  render: () => <Picker />,
  interact: open
})
export const catalogNarrow = defineFixture({
  width: 360,
  setup,
  render: () => <Picker />,
  interact: open
})
export const longName = defineFixture({
  width: 650,
  setup: setupFor([longProvider]),
  render: () => <Picker />,
  interact: open
})
export const saved = defineFixture({ width: 380, setup, render: () => <Picker saved /> })
export const selected = defineFixture({
  width: 650,
  setup,
  render: () => <Picker />,
  interact: async (frame) => {
    await open(frame)
    const source = [...document.querySelectorAll<HTMLButtonElement>('button')].find((button) =>
      button.textContent?.includes(provider.name)
    )
    if (!source) {
      throw new Error('Fixture API provider missing')
    }
    source.click()
    await new Promise((resolve) => requestAnimationFrame(resolve))
    const model = [...document.querySelectorAll<HTMLElement>('[role="option"]')].find((row) =>
      row.textContent?.includes('Custom model')
    )
    if (!model) {
      throw new Error('Fixture model missing')
    }
    model.click()
    await new Promise((resolve) => requestAnimationFrame(resolve))
  }
})

const richModels = [
  {
    id: 'openai/gpt-5.5-codex-preview-long-model-id',
    label: 'GPT-5.5 Codex Preview（长名称模型换行验证）',
    reasoningLevels: ['low', 'medium', 'high']
  },
  {
    id: 'anthropic/claude-sonnet-4-5-20250929',
    label: 'Claude Sonnet 4.5',
    reasoningLevels: ['low', 'high']
  },
  {
    id: 'gemini-2.5-pro-exp-03-25',
    label: 'Gemini 2.5 Pro Experimental',
    reasoningLevels: []
  },
  {
    id: 'deepseek-ai/DeepSeek-V3-0324-long-context-id',
    label: 'DeepSeek V3 0324',
    reasoningLevels: ['high']
  },
  {
    id: 'qwen/qwen3-coder-plus-2025-09-23',
    label: 'Qwen3 Coder Plus',
    reasoningLevels: ['low', 'high']
  },
  {
    id: 'moonshotai/kimi-k2-0905-preview',
    label: 'Kimi K2 Preview',
    reasoningLevels: ['high']
  },
  {
    id: 'zai-org/GLM-4.6-FP8',
    label: 'GLM-4.6',
    reasoningLevels: []
  },
  {
    id: 'x-ai/grok-4-fast-reasoning',
    label: 'Grok 4 Fast Reasoning',
    reasoningLevels: ['low', 'medium']
  },
  {
    id: 'mistralai/mistral-large-2411',
    label: 'Mistral Large 2',
    reasoningLevels: []
  }
]
const richProviders = [
  {
    id: `ccs-${'c'.repeat(64)}`,
    name: 'xsj-1000',
    current: true,
    authentication: 'api' as const,
    models: richModels
  },
  {
    id: `ccs-${'d'.repeat(64)}`,
    name: '团队订阅账号 · Google Workspace 企业版（长名称截断与标题悬停验证）',
    current: false,
    authentication: 'official' as const,
    subscription: true as const,
    models: richModels.slice(0, 3)
  },
  {
    id: `ccs-${'e'.repeat(64)}`,
    name: 'owner@example.com',
    current: false,
    authentication: 'official' as const,
    subscription: true as const,
    models: richModels.slice(1, 3)
  },
  {
    id: `ccs-${'f'.repeat(64)}`,
    name: '中转 API · Anthropic 兼容网关（备用线路）',
    current: false,
    authentication: 'api' as const,
    models: richModels.slice(0, 2)
  },
  {
    id: `ccs-${'1'.repeat(64)}`,
    name: '客户端当前配置备份账号',
    current: false,
    authentication: 'api' as const,
    models: []
  },
  {
    id: `ccs-${'2'.repeat(64)}`,
    name: '备用 API 账号 · xsj-1000 团队线路',
    current: false,
    authentication: 'api' as const,
    models: richModels.slice(4, 6)
  },
  {
    id: `ccs-${'3'.repeat(64)}`,
    name: '个人订阅账号（月度）',
    current: false,
    authentication: 'official' as const,
    subscription: true as const,
    models: richModels.slice(5, 8)
  }
]
function RichPicker(): React.JSX.Element {
  const [value, setValue] = useState<BotAgentSetup>({
    agent: 'codex',
    launch: {
      model: richModels[0]!.id,
      ccSwitch: {
        app: 'codex',
        providerId: richProviders[0]!.id,
        model: richModels[0]!.id,
        effort: 'high'
      }
    }
  })
  return (
    <div className="min-h-[560px] bg-background p-4">
      <BotApiModelPicker
        app="codex"
        value={value}
        choices={richModels.map((model) => ({ value: model.id, label: model.label }))}
        onOpenChange={() => {}}
        onChange={async (next) => {
          setValue(next)
        }}
      />
      <output data-bot-picker-state className="sr-only">
        {JSON.stringify({
          model: value.launch?.model,
          providerId: value.launch?.ccSwitch?.providerId
        })}
      </output>
    </div>
  )
}
const richSetup = setupFor(richProviders as unknown as (typeof provider)[])
export const catalogStress = defineFixture({
  width: 760,
  setup: richSetup,
  render: () => <RichPicker />,
  interact: open
})
