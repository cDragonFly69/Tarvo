// @vitest-environment happy-dom

import { useState } from 'react'
import { cleanup, fireEvent, render, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import type { CcSwitchProvider } from '../../../../../../../shared/cc-switch/cc-switch-types'
import { NativeChatModelRoutePicker } from './NativeChatModelRoutePicker'
import { NativeChatModelSourceList } from './NativeChatModelSourceList'

const catalog = {
  models: [],
  error: null,
  nextCheckAt: 0,
  loading: false,
  reload: () => {},
  refresh: () => {}
}

const firstProvider: CcSwitchProvider = {
  id: `ccs-${'a'.repeat(64)}`,
  name: 'xsj-1000',
  current: true,
  authentication: 'api',
  models: [
    {
      id: 'openai/gpt-5.5-codex-preview-long-model-id',
      label: 'GPT-5.5 Codex Preview（长名称模型换行验证）',
      reasoningLevels: []
    },
    { id: 'model-a-two', label: 'Model A Two', reasoningLevels: [] }
  ]
}
const secondProvider: CcSwitchProvider = {
  id: `ccs-${'b'.repeat(64)}`,
  name: 'owner@example.com · 团队订阅账号 Google Workspace 企业版（长名称不挤压）',
  current: false,
  authentication: 'official',
  subscription: true,
  models: [
    { id: 'model-b-one', label: 'Model B One', reasoningLevels: [] },
    { id: 'model-b-two', label: 'Model B Two', reasoningLevels: [] }
  ]
}
const providers = [firstProvider, secondProvider]

afterEach(() => {
  cleanup()
})

type SelectSpy = ReturnType<
  typeof vi.fn<(model: string, source?: CcSwitchProvider, sourceOnly?: boolean) => Promise<void>>
>
function renderPicker(
  onSelect: SelectSpy = vi.fn(async () => {})
): ReturnType<typeof render> & { onSelect: SelectSpy } {
  const result = render(
    <TooltipProvider>
      <NativeChatModelRoutePicker
        surface="combined"
        app="codex"
        choices={[]}
        catalog={catalog}
        currentValue={firstProvider.models[0]!.id}
        currentProvider={firstProvider.id}
        providers={providers}
        canUseNative
        canChangeRoute
        readOnlyReason={null}
        busy={false}
        onSelect={onSelect}
      />
    </TooltipProvider>
  )
  return { ...result, onSelect }
}

describe('NativeChatModelRoutePicker three-column layout', () => {
  it('renders readable provider names apart from status and model count, with scrollable columns', () => {
    const { container } = renderPicker()
    const brandScroll = container.querySelector<HTMLElement>('[data-model-brand-scroll]')
    const brandSidebar = container.querySelector<HTMLElement>('[data-model-brand-sidebar]')
    expect(brandSidebar?.className).toContain('w-[104px]')
    expect(brandScroll?.className).toContain('overflow-y-auto')
    expect(brandScroll?.className).toContain('min-h-0')
    expect(brandScroll?.className).toContain('pb-2')
    const brandButtons = [
      ...(brandScroll?.querySelectorAll<HTMLElement>('button[data-model-brand]') ?? [])
    ]
    const brandIds = brandButtons.map((button) => button.dataset.modelBrand)
    expect(brandIds).toContain('openai')
    expect(brandIds).toContain('mistral')
    expect(brandScroll?.textContent).toContain('OpenAI')
    expect(brandScroll?.textContent).toContain('Claude')
    expect(brandScroll?.textContent).toContain('DeepSeek')
    expect(brandScroll?.textContent).toContain('Mistral')
    for (const button of brandButtons) {
      expect(button.className).not.toContain('has-[>svg]:px-2.5')
      const label = button.querySelector<HTMLElement>('[data-model-brand-label]')
      expect(label?.className).toContain('whitespace-nowrap')
      expect(label?.className).not.toContain('truncate')
    }

    const sourceScroll = container.querySelector<HTMLElement>('[data-model-source-scroll]')
    expect(sourceScroll?.className).toContain('overflow-y-auto')
    expect(sourceScroll?.className).toContain('min-h-0')
    expect(sourceScroll?.className).toContain('w-[clamp(288px,40vw,420px)]')
    expect(sourceScroll?.className).toContain('max-w-[420px]')
    expect(sourceScroll?.className).toContain('min-w-[288px]')

    const rows = [...container.querySelectorAll<HTMLElement>('[data-provider-source-row]')]
    expect(rows.length).toBeGreaterThanOrEqual(3)
    const names: string[] = []
    for (const row of rows) {
      const headline = row.querySelector<HTMLElement>('[data-provider-source-headline]')
      const meta = row.querySelector<HTMLElement>('[data-provider-source-meta]')
      const name = row.querySelector<HTMLElement>('[data-provider-source-name]')
      const status = row.querySelector<HTMLElement>('[data-provider-source-status]')
      expect(headline).not.toBeNull()
      expect(meta).not.toBeNull()
      expect(name).not.toBeNull()
      expect(status).not.toBeNull()
      expect(headline!.contains(name!)).toBe(true)
      expect(meta!.contains(name!)).toBe(false)
      expect(headline!.contains(status!)).toBe(false)
      expect(meta!.contains(status!)).toBe(true)
      expect(headline!.querySelector('[data-provider-tier]')).toBeNull()
      expect(headline!.querySelector('[data-provider-source-quota-rings]')).toBeNull()
      expect(name!.textContent).toBeTruthy()
      expect(name!.getAttribute('title')).toBe(name!.textContent)
      expect(name!.className).toContain('min-w-0')
      expect(name!.className).toContain('flex-1')
      expect(name!.className).toContain('truncate')
      names.push(name!.textContent ?? '')
    }
    expect(names).toContain('xsj-1000')
    expect(names).toContain(
      'owner@example.com · 团队订阅账号 Google Workspace 企业版（长名称不挤压）'
    )
    expect(names).toContain('Client configuration')
    for (const row of rows) {
      const name = row.querySelector<HTMLElement>('[data-provider-source-name]')?.textContent
      if (name === 'Client configuration') {
        continue
      }
      const meta = row.querySelector<HTMLElement>('[data-provider-source-meta]')
      expect(meta?.querySelector('[data-provider-source-status]')?.textContent).toBeTruthy()
      expect(meta?.querySelector('[data-provider-source-model-count]')?.textContent).toContain(
        'models'
      )
    }
    expect(
      rows.some((row) => row.querySelector('[data-provider-type-tag="default"]') !== null)
    ).toBe(true)
    expect(
      rows.some((row) => row.querySelector('[data-provider-type-tag="subscription"]') !== null)
    ).toBe(true)

    const modelColumn = container.querySelector<HTMLElement>('[data-model-picker-col="models"]')
    expect(modelColumn?.className).toContain('min-w-0')
    expect(modelColumn?.className).toContain('flex-1')
    const modelScroll = modelColumn?.querySelector<HTMLElement>('[data-model-picker-scroll]')
    expect(modelScroll?.className).toContain('overflow-y-auto')
    expect(modelScroll?.className).toContain('min-h-0')
    const search = modelColumn?.querySelector<HTMLElement>('[data-model-picker-search]')
    expect(search?.querySelector('input')).not.toBeNull()
    expect(modelScroll?.contains(search!)).toBe(false)
    expect(modelColumn?.contains(search!)).toBe(true)
    const options = [...(modelScroll?.querySelectorAll<HTMLElement>('[role="option"]') ?? [])]
    expect(options.map((option) => option.textContent).join(' ')).toContain(
      'GPT-5.5 Codex Preview（长名称模型换行验证）'
    )
    expect(options.map((option) => option.textContent).join(' ')).toContain('Model A Two')
    expect(modelScroll?.querySelector('[data-model-id]')).toBeNull()
    for (const option of options) {
      expect(option.textContent).not.toContain('openai/gpt-5.5-codex-preview-long-model-id')
      const label = option.querySelector<HTMLElement>('[title]')
      expect(label?.className).toContain('min-w-0')
      expect(label?.className).toContain('flex-1')
      expect(label?.className).toContain('truncate')
      expect(label?.className).not.toContain('whitespace-normal')
    }
    const longModelLabel = options
      .find((option) => option.textContent?.includes('GPT-5.5 Codex Preview'))
      ?.querySelector<HTMLElement>('[title]')
    expect(longModelLabel?.getAttribute('title')).toBe('openai/gpt-5.5-codex-preview-long-model-id')
  })

  it('keeps selection highlight and callbacks in sync when choosing a provider and a model', async () => {
    const onSelect: SelectSpy = vi.fn(async () => {})
    function Harness(): React.JSX.Element {
      const [providerId, setProviderId] = useState(firstProvider.id)
      const [model, setModel] = useState(firstProvider.models[0]!.id)
      return (
        <TooltipProvider>
          <NativeChatModelRoutePicker
            surface="combined"
            app="codex"
            choices={[]}
            catalog={catalog}
            currentValue={model}
            currentProvider={providerId}
            providers={providers}
            canUseNative
            canChangeRoute
            readOnlyReason={null}
            busy={false}
            onSelect={async (nextModel, source, sourceOnly) => {
              await onSelect(nextModel, source, sourceOnly)
              setModel(nextModel)
              if (source) {
                setProviderId(source.id)
              }
            }}
          />
        </TooltipProvider>
      )
    }
    const { container } = render(<Harness />)
    const rowFor = (id: string) =>
      container.querySelector<HTMLElement>(`[data-provider-id="${id}"]`)
    const firstRow = rowFor(firstProvider.id)!
    const secondRow = rowFor(secondProvider.id)!
    expect(firstRow.getAttribute('aria-pressed')).toBe('true')
    expect(secondRow.getAttribute('aria-pressed')).toBe('false')

    fireEvent.click(secondRow)
    await waitFor(() => expect(onSelect).toHaveBeenCalledTimes(1))
    expect(onSelect).toHaveBeenCalledWith(
      'model-b-one',
      expect.objectContaining({
        id: secondProvider.id
      }),
      true
    )
    await waitFor(() => expect(secondRow.getAttribute('aria-pressed')).toBe('true'))
    expect(firstRow.getAttribute('aria-pressed')).toBe('false')

    const secondModelRow = [...container.querySelectorAll<HTMLElement>('[role="option"]')].find(
      (option) => option.textContent?.includes('Model B Two')
    )
    expect(secondModelRow).toBeDefined()
    fireEvent.click(secondModelRow!)
    await waitFor(() => expect(onSelect).toHaveBeenCalledTimes(2))
    const [selectedModel, selectedSource] = onSelect.mock.calls[1]!
    expect(selectedModel).toBe('model-b-two')
    expect(selectedSource).toMatchObject({ id: secondProvider.id })
    await waitFor(() =>
      expect(
        [...container.querySelectorAll<HTMLElement>('[role="option"]')]
          .find((option) => option.textContent?.includes('Model B Two'))
          ?.getAttribute('aria-current')
      ).toBe('true')
    )
  })

  it('keeps the full account name readable beside tier badge and quota rings', () => {
    const account: CcSwitchProvider = {
      id: `ccs-${'e'.repeat(64)}`,
      name: 'owner@example.com',
      current: false,
      authentication: 'official',
      subscription: true,
      planType: 'plus',
      models: [{ id: 'model-c-one', label: 'Model C One', reasoningLevels: [] }]
    }
    const quotaLines = [
      [
        { label: '5h', remainingPercent: 82 },
        { label: 'Weekly', remainingPercent: 64 }
      ]
    ]
    const { container } = render(
      <NativeChatModelSourceList
        heading="API providers and subscriptions"
        providers={[account]}
        quotaLinesFor={() => quotaLines}
        disabled={false}
        onChoose={vi.fn()}
      />
    )
    const row = container.querySelector<HTMLElement>('[data-provider-source-row]')!
    const headline = row.querySelector<HTMLElement>('[data-provider-source-headline]')!
    const meta = row.querySelector<HTMLElement>('[data-provider-source-meta]')!
    const name = row.querySelector<HTMLElement>('[data-provider-source-name]')!
    const rings = row.querySelector<HTMLElement>('[data-provider-source-quota-rings]')
    expect(name.textContent).toBe('owner@example.com')
    expect(name.getAttribute('title')).toBe('owner@example.com')
    expect(name.className).toContain('min-w-0')
    expect(name.className).toContain('flex-1')
    expect(name.className).toContain('truncate')
    expect(headline.contains(name)).toBe(true)
    expect(headline.querySelector('[data-provider-type-tag="subscription"]')?.textContent).toBe(
      'Subscription'
    )
    expect(headline.querySelector('[data-provider-source-status]')).toBeNull()
    expect(headline.querySelector('[data-provider-tier]')).toBeNull()
    expect(headline.querySelector('[data-provider-source-quota-rings]')).toBeNull()
    expect(meta.contains(name)).toBe(false)
    expect(meta.querySelector('[data-provider-source-status]')).not.toBeNull()
    expect(meta.querySelector('[data-provider-source-model-count]')?.textContent).toContain(
      'models'
    )
    expect(meta.querySelector('[data-provider-tier="plus"]')?.textContent).toBe('PLUS')
    expect(rings).not.toBeNull()
    expect(headline.contains(rings!)).toBe(false)
    expect(meta.contains(rings!)).toBe(false)
  })
})
