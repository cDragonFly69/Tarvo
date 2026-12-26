import { describe, expect, it } from 'vitest'
import type { CcSwitchProvider } from '../../../../../../../shared/cc-switch/cc-switch-types'
import {
  buildProviderSourceCategories,
  defaultProviderSourceCategory,
  detectCcsProviderBrand,
  filterClientGroupsForCategory,
  sortProvidersAccountsFirst,
  type ProviderSourceClientGroup
} from './provider-source-categories'

function makeProvider(
  overrides: Partial<CcSwitchProvider> & Pick<CcSwitchProvider, 'id' | 'name'>
): CcSwitchProvider {
  return {
    current: false,
    authentication: 'api',
    models: [],
    ...overrides
  }
}

describe('provider-source-categories', () => {
  it('places official and subscription accounts before CCS API providers while preserving relative order', () => {
    const ordered = sortProvidersAccountsFirst([
      makeProvider({ id: 'ccs-1', name: 'Kernex' }),
      makeProvider({ id: 'sub-1', name: 'user@gmail.com', subscription: true }),
      makeProvider({ id: 'ccs-2', name: 'DeepSeek' }),
      makeProvider({ id: 'off-1', name: 'Official', authentication: 'official' })
    ])

    expect(ordered.map((provider) => provider.id)).toEqual(['sub-1', 'off-1', 'ccs-1', 'ccs-2'])
  })

  it('detects CCS provider brand from name or unanimous model brand', () => {
    expect(detectCcsProviderBrand(makeProvider({ id: '1', name: '智谱 GLM' }))).toBe('zhipu')
    expect(
      detectCcsProviderBrand(
        makeProvider({
          id: '2',
          name: 'Custom Relay',
          models: [
            { id: 'deepseek-chat', label: 'DeepSeek Chat', reasoningLevels: [] },
            { id: 'deepseek-reasoner', label: 'DeepSeek R1', reasoningLevels: ['high'] }
          ]
        })
      )
    ).toBe('deepseek')
    expect(
      detectCcsProviderBrand(
        makeProvider({
          id: '3',
          name: 'Kernex',
          models: [
            { id: 'gpt-5', label: 'GPT-5', reasoningLevels: [] },
            { id: 'claude-sonnet-4', label: 'Claude Sonnet 4', reasoningLevels: [] }
          ]
        })
      )
    ).toBe('other')
  })

  it('builds accounts-first categories including clients and CCS-discovered brands', () => {
    const clients: ProviderSourceClientGroup[] = [
      {
        app: 'codex',
        showNative: true,
        providers: [
          makeProvider({ id: 'kernex', name: 'Kernex' }),
          makeProvider({ id: 'sub-codex', name: 'codex@example.com', subscription: true })
        ]
      },
      {
        app: 'claude',
        showNative: true,
        providers: [
          makeProvider({ id: 'ds', name: 'DeepSeek' }),
          makeProvider({ id: 'glm', name: '智谱 GLM' })
        ]
      },
      {
        app: 'antigravity',
        showNative: false,
        providers: [
          makeProvider({
            id: 'ag-1',
            name: 'ag@example.com',
            authentication: 'official',
            subscription: true
          })
        ]
      }
    ]

    const categories = buildProviderSourceCategories(clients)
    expect(categories.map((category) => category.id)).toEqual([
      'accounts',
      'codex',
      'claude',
      'antigravity',
      'ccs-brand:deepseek',
      'ccs-brand:zhipu',
      'ccs-other',
      'all'
    ])
    expect(defaultProviderSourceCategory(categories)).toBe('accounts')

    const accountsOnly = filterClientGroupsForCategory(clients, 'accounts')
    expect(accountsOnly.map((group) => [group.app, group.providers.map((p) => p.id)])).toEqual([
      ['codex', ['sub-codex']],
      ['claude', []],
      ['antigravity', ['ag-1']]
    ])

    const codexOnly = filterClientGroupsForCategory(clients, 'codex')
    expect(codexOnly[0]?.providers.map((p) => p.id)).toEqual(['sub-codex', 'kernex'])

    const deepseekOnly = filterClientGroupsForCategory(clients, 'ccs-brand:deepseek')
    expect(deepseekOnly).toHaveLength(1)
    expect(deepseekOnly[0]?.showNative).toBe(false)
    expect(deepseekOnly[0]?.providers.map((p) => p.id)).toEqual(['ds'])

    const ccsOtherOnly = filterClientGroupsForCategory(clients, 'ccs-other')
    expect(ccsOtherOnly[0]?.providers.map((p) => p.id)).toEqual(['kernex'])
  })

  it('surfaces deduplicated CC Switch Gemini API providers inside the Gemini/Antigravity category', () => {
    const geminiNeon = makeProvider({
      id: 'ccs-gemini-neon',
      name: 'gemini-4-neon',
      models: [{ id: 'gemini-4-neon', label: 'gemini-4-neon', reasoningLevels: [] }]
    })
    const clients: ProviderSourceClientGroup[] = [
      {
        app: 'antigravity',
        showNative: false,
        providers: [
          makeProvider({
            id: 'ag-1',
            name: 'ag@example.com',
            authentication: 'official',
            subscription: true
          })
        ]
      },
      { app: 'codex', showNative: true, providers: [geminiNeon] },
      { app: 'claude', showNative: true, providers: [geminiNeon] }
    ]

    const categories = buildProviderSourceCategories(clients)
    expect(categories.find((category) => category.id === 'antigravity')?.count).toBe(2)
    expect(categories.find((category) => category.id === 'all')?.count).toBe(4)

    const geminiTab = filterClientGroupsForCategory(clients, 'antigravity')
    expect(
      geminiTab.map((group) => [group.app, group.showNative, group.providers.map((p) => p.id)])
    ).toEqual([
      ['antigravity', false, ['ag-1']],
      ['codex', false, ['ccs-gemini-neon']]
    ])

    const allTab = filterClientGroupsForCategory(clients, 'all')
    expect(allTab.flatMap((group) => group.providers.map((p) => p.id))).toEqual([
      'ag-1',
      'ccs-gemini-neon'
    ])
  })

  it('includes DeepSeek Harness native config and CC Switch DeepSeek providers in the dsh category without duplicating ccs-brand:deepseek', () => {
    const kernexDsh = makeProvider({
      id: 'dsh-kernex',
      name: 'kernex',
      models: [{ id: 'kernex/deepseek-flash', label: 'deepseek-flash', reasoningLevels: [] }]
    })
    const ccsDeepSeek = makeProvider({
      id: 'ccs-deepseek-api',
      name: 'DeepSeek Official API',
      models: [{ id: 'deepseek-chat', label: 'DeepSeek Chat', reasoningLevels: [] }]
    })
    const clients: ProviderSourceClientGroup[] = [
      { app: 'dsh', showNative: true, providers: [kernexDsh] },
      { app: 'codex', showNative: true, providers: [ccsDeepSeek] },
      { app: 'claude', showNative: true, providers: [ccsDeepSeek] }
    ]

    const categories = buildProviderSourceCategories(clients)
    expect(categories.find((category) => category.id === 'dsh')?.count).toBe(3)
    expect(categories.some((category) => category.id === 'ccs-brand:deepseek')).toBe(false)

    const dshTab = filterClientGroupsForCategory(clients, 'dsh')
    expect(
      dshTab.map((group) => [group.app, group.showNative, group.providers.map((p) => p.id)])
    ).toEqual([
      ['dsh', true, ['dsh-kernex']],
      ['codex', false, ['ccs-deepseek-api']]
    ])
  })

  it('defaults the provider source category to the active brand or client app when available', () => {
    const clients: ProviderSourceClientGroup[] = [
      {
        app: 'dsh',
        showNative: true,
        providers: [makeProvider({ id: 'dsh-kernex', name: 'kernex' })]
      },
      {
        app: 'codex',
        showNative: true,
        providers: [makeProvider({ id: 'zhipu-1', name: '智谱 GLM' })]
      },
      { app: 'claude', showNative: true, providers: [] },
      { app: 'antigravity', showNative: true, providers: [] }
    ]
    const categories = buildProviderSourceCategories(clients)
    expect(defaultProviderSourceCategory(categories, { brand: 'deepseek', app: 'dsh' })).toBe('dsh')
    expect(defaultProviderSourceCategory(categories, { brand: 'openai', app: 'dsh' })).toBe('codex')
    expect(defaultProviderSourceCategory(categories, { brand: 'anthropic', app: 'dsh' })).toBe(
      'claude'
    )
    expect(defaultProviderSourceCategory(categories, { brand: 'google', app: 'dsh' })).toBe(
      'antigravity'
    )
    expect(defaultProviderSourceCategory(categories, { brand: 'zhipu', app: 'dsh' })).toBe(
      'ccs-brand:zhipu'
    )
    expect(defaultProviderSourceCategory(categories, { app: 'dsh' })).toBe('dsh')
    expect(defaultProviderSourceCategory(categories)).toBe('accounts')
  })
})
