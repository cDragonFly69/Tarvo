// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import { useAppStore } from '@/store/index'
import { NativeChatModelRoutePicker } from './NativeChatModelRoutePicker'
import { resolveBrandBrowseTarget } from './native-chat-brand-browse'
import { selectNativeChatModelOption } from './native-chat-session-option-set'
import {
  appendGrokSwitcherChoices,
  grokCliInstalledFromAgents,
  modelBrowseEfforts,
  refreshGrokSwitcherCatalog,
  resolveGrokLaunchEffort,
  resetGrokSwitcherCatalogForTests,
  selectGrokCliInstalled
} from './grok-switcher-catalog'
import type { SessionOptionSelectChoice } from '../../../../../../../shared/native-chat/input/native-chat-session-options'
import type { NativeChatModelBrand } from './native-chat-model-brand'

const noConfiguredBrands = new Set<NativeChatModelBrand>()

const catalog = {
  models: [{ id: 'gpt-5.5', label: 'GPT-5.5', reasoningLevels: ['low', 'high'] }],
  error: null,
  nextCheckAt: Number.MAX_SAFE_INTEGER,
  loading: false,
  reload: () => {},
  refresh: () => {}
}

const emptyBrowse = {
  currentClient: 'codex' as const,
  currentBrand: 'openai' as const,
  primaryApp: 'codex' as const,
  alternateApp: 'claude' as const,
  browse: null,
  activeProviders: [],
  alternateProviders: [],
  antigravityProviders: [],
  mergedAntigravityProviders: [],
  antigravityModels: []
}

afterEach(() => {
  cleanup()
  resetGrokSwitcherCatalogForTests()
  useAppStore.setState({ detectedAgentIds: null, localDetectedAgentIdsByContext: {} })
})

describe('Grok CLI model switcher', () => {
  it('keeps the built-in Grok models when the CLI lists nothing', async () => {
    await refreshGrokSwitcherCatalog(async () => ({
      success: true,
      catalogOrigin: 'spec',
      defaultModelId: 'grok-4.7',
      capability: {
        id: 'grok',
        label: 'Grok',
        modelSource: 'dynamic',
        defaultModelId: 'grok-4.7',
        models: []
      },
      models: []
    }))
    const { grokSwitcherCatalogSnapshot } = await import('./grok-switcher-catalog')
    expect(grokSwitcherCatalogSnapshot().origin).toBe('seed')
    expect(grokSwitcherCatalogSnapshot().choices.map((choice) => choice.value)).toEqual([
      'grok-4.7',
      'grok-4.6',
      'grok-4.5'
    ])
  })

  it('replaces the seed when grok models returns a list', async () => {
    await refreshGrokSwitcherCatalog(async () => ({
      success: true,
      catalogOrigin: 'probe',
      defaultModelId: 'grok-4.7',
      capability: {
        id: 'grok',
        label: 'Grok',
        modelSource: 'dynamic',
        defaultModelId: 'grok-4.7',
        models: []
      },
      models: [{ id: 'grok-4.7', label: 'Grok 4.7' }]
    }))
    const { grokSwitcherCatalogSnapshot } = await import('./grok-switcher-catalog')
    expect(grokSwitcherCatalogSnapshot().choices.map((choice) => choice.value)).toEqual([
      'grok-4.7'
    ])
  })

  it('detects an installed grok CLI and ignores a machine without one', () => {
    expect(grokCliInstalledFromAgents(['claude'])).toBe(false)
    expect(grokCliInstalledFromAgents(['grok'])).toBe(true)
    expect(
      selectGrokCliInstalled({ detectedAgentIds: null, localDetectedAgentIdsByContext: {} })
    ).toBe(false)
    expect(
      selectGrokCliInstalled({
        detectedAgentIds: null,
        localDetectedAgentIdsByContext: { host: ['grok'] }
      })
    ).toBe(true)
  })

  it('opens the Grok CLI when no xAI provider is configured', () => {
    useAppStore.setState({ detectedAgentIds: ['grok'] })
    expect(resolveBrandBrowseTarget({ ...emptyBrowse, brand: 'xai' })).toEqual({
      app: 'grok',
      brand: 'xai'
    })
    useAppStore.setState({ detectedAgentIds: ['claude'] })
    expect(resolveBrandBrowseTarget({ ...emptyBrowse, brand: 'xai' })?.app).not.toBe('grok')
  })

  it('shows Grok in the provider rail, lists models, and selects one', async () => {
    useAppStore.setState({ detectedAgentIds: ['grok'] })
    const onSelect = vi.fn(async () => {})
    const { container } = render(
      <TooltipProvider>
        <NativeChatModelRoutePicker
          surface="models"
          app="codex"
          choices={[]}
          catalog={catalog}
          currentValue="gpt-5.5"
          providers={[]}
          availableBrands={noConfiguredBrands}
          canUseNative
          canChangeRoute
          readOnlyReason={null}
          busy={false}
          onSelect={onSelect}
        />
      </TooltipProvider>
    )
    expect(screen.getByRole('button', { name: 'Grok' })).toBeTruthy()
    expect(optionFor(container, 'GPT-5.5')).toBeTruthy()
    expect(optionFor(container, 'Grok 4.7')).toBeUndefined()
    for (const brand of ['Claude · Anthropic', 'Gemini', 'DeepSeek', 'Zhipu']) {
      fireEvent.click(screen.getByRole('button', { name: brand }))
      expect(optionFor(container, 'Grok 4.7')).toBeUndefined()
      expect(optionFor(container, 'Grok 4.5')).toBeUndefined()
    }
    fireEvent.click(screen.getByRole('button', { name: 'GPT · OpenAI' }))
    expect(optionFor(container, 'Grok 4.7')).toBeUndefined()
    fireEvent.click(screen.getByRole('button', { name: 'Grok' }))
    const grok47 = optionFor(container, 'Grok 4.7')
    expect(grok47?.textContent).toContain('Thinking')
    fireEvent.click(grok47!)
    await waitFor(() => expect(onSelect).toHaveBeenCalledWith('grok-4.7', undefined))
    fireEvent.click(screen.getByRole('button', { name: 'All AI providers' }))
    fireEvent.change(container.querySelector('[cmdk-input]')!, { target: { value: 'grok-4.5' } })
    await waitFor(() => expect(optionFor(container, 'Grok 4.5')).toBeTruthy())
    expect(optionFor(container, 'GPT-5.5')).toBeUndefined()
  })

  it('does not add Grok when the CLI is missing and nothing is configured', () => {
    useAppStore.setState({ detectedAgentIds: ['claude', 'codex'] })
    render(
      <TooltipProvider>
        <NativeChatModelRoutePicker
          surface="models"
          app="codex"
          choices={[{ value: 'gpt-5.5', label: 'GPT-5.5' } satisfies SessionOptionSelectChoice]}
          catalog={catalog}
          currentValue="gpt-5.5"
          providers={[]}
          availableBrands={noConfiguredBrands}
          canUseNative
          canChangeRoute
          readOnlyReason={null}
          busy={false}
          onSelect={async () => {}}
        />
      </TooltipProvider>
    )
    expect(screen.queryByRole('button', { name: 'Grok' })).toBeNull()
    expect(
      appendGrokSwitcherChoices([{ value: 'gpt-5.5', label: 'GPT-5.5' }], [], false)
    ).toHaveLength(1)
  })

  it('uses the Grok thinking stops and starts a Grok chat from another agent', async () => {
    expect(modelBrowseEfforts('grok', 'grok-4.7', [])).toEqual(['low', 'medium', 'high', 'xhigh'])
    expect(modelBrowseEfforts('grok', 'grok-4.6', [])).toEqual(['low', 'medium', 'high', 'xhigh'])
    expect(modelBrowseEfforts('grok', 'grok-4.5', [])).toEqual(['low', 'medium', 'high'])
    expect(
      resolveGrokLaunchEffort({
        modelId: 'grok-4.5',
        sessionEffort: 'xhigh',
        fromOtherClient: true
      })
    ).toBe('high')
    expect(
      resolveGrokLaunchEffort({
        modelId: 'grok-4.7',
        sessionEffort: 'xhigh',
        pendingEffort: 'low',
        fromOtherClient: true
      })
    ).toBe('low')
    useAppStore.setState({ detectedAgentIds: ['grok'] })
    const startChat = vi.fn(async () => {})
    const notePick = vi.fn()
    await selectNativeChatModelOption({
      value: 'grok-4.7',
      currentModel: 'gpt-5.5',
      picked: false,
      route: null,
      model: { id: 'model', settable: true } as never,
      ccSwitch: { currentClientApp: 'codex', app: 'codex', startChat } as never,
      routeFor: () => {
        throw new Error('A Grok model must not stay on the current provider')
      },
      effort: 'xhigh',
      onPickModel: async () => {},
      notePick
    })
    expect(startChat).toHaveBeenCalledWith('grok', null, 'grok-4.7', undefined, 'high')
    expect(notePick).toHaveBeenCalledOnce()
    const clipped = vi.fn(async () => {})
    await selectNativeChatModelOption({
      value: 'grok-4.5',
      currentModel: 'gpt-5.5',
      picked: false,
      route: null,
      model: { id: 'model', settable: true } as never,
      ccSwitch: { currentClientApp: 'codex', app: 'codex', startChat: clipped } as never,
      routeFor: () => {
        throw new Error('A Grok model must not stay on the current provider')
      },
      effort: 'xhigh',
      pendingEffort: 'medium',
      onPickModel: async () => {},
      notePick: () => {}
    })
    expect(clipped).toHaveBeenCalledWith('grok', null, 'grok-4.5', undefined, 'medium')
    useAppStore.setState({ detectedAgentIds: ['codex'] })
    const idleStart = vi.fn(async () => {})
    const onPickModel = vi.fn(async () => {})
    await selectNativeChatModelOption({
      value: 'grok-4.7',
      currentModel: 'gpt-5.5',
      picked: false,
      route: null,
      model: { id: 'model', settable: true } as never,
      ccSwitch: { currentClientApp: 'codex', app: 'codex', startChat: idleStart } as never,
      routeFor: () => {
        throw new Error('unused')
      },
      onPickModel,
      notePick: () => {}
    })
    expect(idleStart).not.toHaveBeenCalled()
    expect(onPickModel).toHaveBeenCalledWith('grok-4.7')
  })
})

function optionFor(container: HTMLElement, label: string): HTMLElement | undefined {
  return [...container.querySelectorAll<HTMLElement>('[role="option"]')].find(
    (option) => option.querySelector<HTMLElement>('[title]')?.textContent === label
  )
}
