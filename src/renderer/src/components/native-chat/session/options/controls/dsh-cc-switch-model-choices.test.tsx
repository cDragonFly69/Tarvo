// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import { useAppStore } from '@/store/index'
import type {
  CcSwitchApp,
  CcSwitchProvider
} from '../../../../../../../shared/cc-switch/cc-switch-types'
import { NativeChatModelRoutePicker } from './NativeChatModelRoutePicker'
import { resolveBrandBrowseTarget } from './native-chat-brand-browse'
import {
  buildProviderSourceCategories,
  filterClientGroupsForCategory
} from './provider-source-categories'
import { NativeChatModelSources, providerSourceClientGroups } from './NativeChatModelSources'
import { launchBrowsedModel } from './model-source-selection'
import { startNativeChatModelRoute } from './native-chat-cc-switch-start-chat'
import { dshModelPick } from './dsh-cc-switch-model-choices'

const providerId = `ccs-${'ab'.repeat(32)}`
const nbapi: CcSwitchProvider = {
  id: providerId,
  name: 'NBapi',
  current: true,
  authentication: 'api',
  models: [
    {
      id: 'nb-ds/deepseek-flash',
      label: 'deepseek-flash',
      reasoningLevels: ['low', 'medium', 'high'],
      reasoningConfigured: true,
      configured: true
    }
  ]
}
const customNamed: CcSwitchProvider = {
  id: `ccs-${'ef'.repeat(32)}`,
  name: 'Private relay',
  current: false,
  authentication: 'api',
  models: [
    {
      id: 'nb-ds/r1',
      label: 'Custom R1',
      reasoningLevels: ['high'],
      reasoningConfigured: true,
      configured: true
    }
  ]
}
const codexRelay: CcSwitchProvider = {
  id: `ccs-${'11'.repeat(32)}`,
  name: 'NBapi',
  current: true,
  authentication: 'api',
  models: [{ id: 'gpt-5.6', label: 'GPT-5.6', reasoningLevels: ['high'], configured: true }]
}
const zhipu: CcSwitchProvider = {
  id: `ccs-${'cd'.repeat(32)}`,
  name: 'Zhipu relay',
  current: false,
  authentication: 'api',
  models: [{ id: 'glm-4.5', label: 'GLM-4.5', reasoningLevels: [] }]
}

const catalog = {
  models: [{ id: 'gpt-5.5', label: 'GPT-5.5', reasoningLevels: ['low', 'high'] }],
  error: null,
  nextCheckAt: Number.MAX_SAFE_INTEGER,
  loading: false,
  reload: () => {},
  refresh: () => {}
}

function optionFor(container: HTMLElement, label: string): HTMLElement | undefined {
  return [...container.querySelectorAll<HTMLElement>('[role="option"]')].find((option) =>
    option.textContent?.includes(label)
  )
}

afterEach(() => {
  cleanup()
  useAppStore.setState({ detectedAgentIds: null, localDetectedAgentIdsByContext: {} })
})

describe('DeepSeek Harness CC Switch models', () => {
  it('shows NBapi on the DeepSeek tab and keeps it off other vendors', async () => {
    useAppStore.setState({ detectedAgentIds: ['codex'] })
    const onStartChat = vi.fn(async () => {})
    const { container } = render(
      <TooltipProvider>
        <NativeChatModelRoutePicker
          surface="models"
          app="codex"
          choices={[{ value: 'gpt-5.5', label: 'GPT-5.5' }]}
          catalog={catalog}
          currentValue="gpt-5.5"
          providers={[]}
          dshProviders={[nbapi]}
          canUseNative
          canChangeRoute
          readOnlyReason={null}
          busy={false}
          onSelect={async () => {}}
          onStartChat={onStartChat}
        />
      </TooltipProvider>
    )
    fireEvent.click(screen.getByRole('button', { name: 'DeepSeek' }))
    expect(optionFor(container, 'deepseek-flash')?.textContent).toContain('NBapi')
    expect(optionFor(container, 'GPT-5.5')).toBeUndefined()
    for (const brand of ['GPT · OpenAI', 'Claude · Anthropic', 'Gemini', 'Grok', 'Zhipu']) {
      fireEvent.click(screen.getByRole('button', { name: brand }))
      expect(optionFor(container, 'deepseek-flash')).toBeUndefined()
    }
    fireEvent.click(screen.getByRole('button', { name: 'DeepSeek' }))
    fireEvent.click(optionFor(container, 'deepseek-flash')!)
    await waitFor(() =>
      expect(onStartChat).toHaveBeenCalledWith(
        'nb-ds/deepseek-flash',
        expect.objectContaining({ name: 'NBapi' })
      )
    )
  })

  it('keeps Codex GPT models off the DeepSeek tab, including unnamed DeepSeek ids', async () => {
    useAppStore.setState({ detectedAgentIds: ['codex'] })
    const { container } = render(
      <TooltipProvider>
        <NativeChatModelRoutePicker
          surface="models"
          app="codex"
          choices={[{ value: 'gpt-5.6', label: 'GPT-5.6', listedEfforts: ['high'] }]}
          catalog={catalog}
          currentValue="gpt-5.6"
          currentProvider={codexRelay.id}
          providers={[codexRelay]}
          dshProviders={[nbapi, customNamed]}
          canUseNative
          canChangeRoute
          readOnlyReason={null}
          busy={false}
          onSelect={async () => {}}
        />
      </TooltipProvider>
    )
    fireEvent.click(screen.getByRole('button', { name: 'DeepSeek' }))
    expect(optionFor(container, 'GPT-5.6')).toBeUndefined()
    expect(optionFor(container, 'deepseek-flash')?.textContent).toContain('Thinking')
    expect(optionFor(container, 'Custom R1')?.textContent).toContain('Thinking')
    fireEvent.click(screen.getByRole('button', { name: 'GPT · OpenAI' }))
    expect(optionFor(container, 'GPT-5.6')).toBeDefined()
    expect(optionFor(container, 'Custom R1')).toBeUndefined()
    expect(optionFor(container, 'deepseek-flash')).toBeUndefined()
    for (const brand of ['Claude · Anthropic', 'Gemini', 'Grok', 'Zhipu']) {
      fireEvent.click(screen.getByRole('button', { name: brand }))
      expect(optionFor(container, 'Custom R1')).toBeUndefined()
    }
  })

  it('lists only the dsh provider selected in the provider browser', () => {
    const { container } = render(
      <TooltipProvider>
        <NativeChatModelRoutePicker
          surface="models"
          app="dsh"
          browse={{ app: 'dsh', providerId: nbapi.id, brand: 'deepseek' }}
          client={{ value: 'dsh', current: 'codex' }}
          choices={[{ value: 'gpt-5.5', label: 'GPT-5.5' }]}
          currentValue="gpt-5.5"
          providers={[nbapi, customNamed]}
          dshProviders={[nbapi, customNamed]}
          canUseNative
          canChangeRoute
          readOnlyReason={null}
          busy={false}
          onSelect={async () => {}}
        />
      </TooltipProvider>
    )
    expect(optionFor(container, 'deepseek-flash')?.textContent).toContain('NBapi')
    expect(optionFor(container, 'Custom R1')).toBeUndefined()
    expect(optionFor(container, 'GPT-5.5')).toBeUndefined()
  })

  it('resolves DSH tuple picks to the matching CC Switch provider instead of stale agentrouter', () => {
    const kernex: CcSwitchProvider = {
      id: `ccs-${'22'.repeat(32)}`,
      name: 'kernex',
      current: false,
      authentication: 'api',
      models: [{ id: 'kernex/deepseek-flash', label: 'deepseek-flash', reasoningLevels: [] }]
    }
    const agentrouter: CcSwitchProvider = {
      id: `ccs-${'33'.repeat(32)}`,
      name: 'agentrouter',
      current: true,
      authentication: 'api',
      models: [
        { id: 'agentrouter/deepseek-v4.1-flash', label: 'deepseek-v4.1-flash', reasoningLevels: [] }
      ]
    }
    expect(
      dshModelPick('["kernex","deepseek-flash"]', [agentrouter, kernex], agentrouter, 'dsh', false)
    ).toEqual({
      provider: kernex,
      model: 'kernex/deepseek-flash',
      startChat: false
    })
    expect(
      dshModelPick(
        '["deepseek-official","deepseek-flash"]',
        [agentrouter, kernex],
        agentrouter,
        'dsh',
        false
      )
    ).toEqual({
      provider: undefined,
      model: '["deepseek-official","deepseek-flash"]',
      startChat: false
    })
  })

  it('deduplicates DSH native tuple choices against CC Switch choices and hides raw JSON', () => {
    const kernex: CcSwitchProvider = {
      id: `ccs-${'22'.repeat(32)}`,
      name: 'kernex',
      current: true,
      authentication: 'api',
      models: [{ id: 'kernex/deepseek-flash', label: 'deepseek-flash', reasoningLevels: [] }]
    }
    const { container } = render(
      <TooltipProvider>
        <NativeChatModelRoutePicker
          surface="models"
          app="dsh"
          choices={[{ value: '["kernex","deepseek-flash"]', label: '["kernex","deepseek-flash"]' }]}
          currentValue='["kernex","deepseek-flash"]'
          currentProvider={kernex.id}
          providers={[kernex]}
          dshProviders={[kernex]}
          canUseNative
          canChangeRoute
          readOnlyReason={null}
          busy={false}
          onSelect={async () => {}}
        />
      </TooltipProvider>
    )
    const options = [...container.querySelectorAll<HTMLElement>('[role="option"]')]
    expect(options.length).toBe(1)
    expect(options[0]?.textContent).toContain('deepseek-flash')
    expect(options[0]?.textContent).not.toContain('["kernex"')
  })

  it('opens a dsh provider from a Codex session instead of the current Codex route', () => {
    expect(
      resolveBrandBrowseTarget({
        brand: 'deepseek',
        currentClient: 'codex',
        currentBrand: 'openai',
        primaryApp: 'codex',
        alternateApp: 'claude',
        browse: null,
        routeProviderId: codexRelay.id,
        activeProviders: [codexRelay],
        alternateProviders: [],
        antigravityProviders: [],
        mergedAntigravityProviders: [],
        antigravityModels: [],
        dshProviders: [customNamed, nbapi]
      })
    ).toEqual({ app: 'dsh', providerId: nbapi.id, brand: 'deepseek' })
  })

  it('lists NBapi in the DeepSeek provider group and not under other clients', () => {
    const groups = providerSourceClientGroups({
      currentApp: 'codex',
      controlProviders: [zhipu],
      alternateProviders: [],
      codexProviders: [zhipu],
      antigravityProviders: [],
      dshProviders: [nbapi]
    })
    const categories = buildProviderSourceCategories(groups)
    const dsh = filterClientGroupsForCategory(groups, 'dsh')
    expect(dsh.some((group) => group.providers.some((provider) => provider.name === 'NBapi'))).toBe(
      true
    )
    expect(
      filterClientGroupsForCategory(groups, 'codex').some((group) =>
        group.providers.some((provider) => provider.name === 'NBapi')
      )
    ).toBe(false)
    expect(categories.some((category) => category.id === 'ccs-brand:zhipu')).toBe(true)
    expect(categories.some((category) => category.id === 'ccs-brand:deepseek')).toBe(false)
    const emptyDsh = providerSourceClientGroups({
      currentApp: 'grok',
      controlProviders: [],
      alternateProviders: [],
      codexProviders: [],
      antigravityProviders: []
    })
    expect(emptyDsh.map((group) => group.app)).toEqual(['grok', 'codex', 'claude', 'antigravity'])
  })

  it('starts a DeepSeek chat with the selected provider route', async () => {
    const startChat = vi.fn(async () => {})
    const routeFor = (model: string, provider: CcSwitchProvider, app: CcSwitchApp) => ({
      app,
      providerId: provider.id,
      model
    })
    await launchBrowsedModel(
      { startChat } as never,
      'dsh',
      'nb-ds/deepseek-flash',
      nbapi,
      undefined,
      routeFor
    )
    expect(startChat).toHaveBeenCalledWith(
      'dsh',
      { app: 'dsh', providerId, model: 'nb-ds/deepseek-flash' },
      'nb-ds/deepseek-flash',
      undefined,
      undefined
    )
    await expect(
      startNativeChatModelRoute({
        sessionId: 'session-1',
        hasApi: true,
        client: 'dsh',
        route: { app: 'dsh', providerId, model: 'nb-ds/deepseek-flash' },
        model: 'nb-ds/deepseek-flash'
      })
    ).rejects.toThrow('source chat')
    await expect(
      startNativeChatModelRoute({
        sessionId: 'session-1',
        hasApi: true,
        client: 'grok',
        route: { app: 'claude', providerId, model: 'grok-4' },
        model: 'grok-4'
      })
    ).rejects.toThrow('source chat')
    await expect(
      startNativeChatModelRoute({
        sessionId: 'session-1',
        hasApi: true,
        client: 'dsh',
        route: { app: 'dsh', providerId, model: 'other-model' },
        model: 'nb-ds/deepseek-flash'
      })
    ).rejects.toThrow('does not match')
  })

  it('lists only the selected dsh CC Switch provider models without mixing native deepseek-official choices', () => {
    const kernex: CcSwitchProvider = {
      id: `ccs-${'22'.repeat(32)}`,
      name: 'kernex',
      current: true,
      authentication: 'api',
      models: [
        {
          id: 'kernex/deepseek-flash',
          label: 'deepseek-flash',
          reasoningLevels: ['low', 'high'],
          reasoningConfigured: true,
          configured: true
        }
      ]
    }
    const { container } = render(
      <TooltipProvider>
        <NativeChatModelRoutePicker
          surface="models"
          app="dsh"
          choices={[
            { value: '["deepseek-official","deepseek-chat"]', label: 'DeepSeek Chat' },
            { value: '["deepseek-official","deepseek-reasoner"]', label: 'DeepSeek Reasoner' }
          ]}
          currentValue="kernex/deepseek-flash"
          currentProvider={kernex.id}
          providers={[kernex, nbapi]}
          dshProviders={[kernex, nbapi]}
          canUseNative
          canChangeRoute
          readOnlyReason={null}
          busy={false}
          onSelect={async () => {}}
        />
      </TooltipProvider>
    )
    expect(optionFor(container, 'deepseek-flash')?.textContent).toContain('kernex')
    expect(optionFor(container, 'DeepSeek Chat')).toBeUndefined()
    expect(optionFor(container, 'DeepSeek Reasoner')).toBeUndefined()
  })

  it('keeps the provider source list scroll container properly padded and unclipped from the top', () => {
    const kernex: CcSwitchProvider = {
      id: `ccs-${'22'.repeat(32)}`,
      name: 'kernex',
      current: false,
      authentication: 'api',
      models: [{ id: 'kernex/deepseek-flash', label: 'deepseek-flash', reasoningLevels: [] }]
    }
    const { container } = render(
      <TooltipProvider>
        <NativeChatModelSources
          control={
            {
              app: 'dsh',
              currentClientApp: 'dsh',
              available: true,
              providers: [kernex],
              selection: { route: null, canChange: true, canChangeOptions: true },
              error: null,
              busy: false,
              refresh: () => {},
              select: async () => {},
              startChat: async () => {}
            } as never
          }
          alternate={{ providers: [], error: null }}
          currentApp="dsh"
          brand="deepseek"
          dshProviders={[kernex]}
          onBrowse={async () => {}}
          onRefresh={() => {}}
        />
      </TooltipProvider>
    )
    const scroller = container.querySelector<HTMLElement>('[data-source-list-scroll]')
    expect(scroller).not.toBeNull()
    expect(scroller!.className).toContain('min-h-0')
    expect(scroller!.className).toContain('pt-2.5')
    expect(scroller!.className).toContain('scroll-pt-2')
    expect(scroller!.parentElement?.className).toContain('flex-col')
    const activeNav = container.querySelector<HTMLElement>(
      '[data-source-category="dsh"][aria-pressed="true"]'
    )
    expect(activeNav).not.toBeNull()
    const firstRowName = container.querySelector<HTMLElement>('[data-provider-source-name]')
    expect(firstRowName?.className).toContain('leading-snug')
  })
})
