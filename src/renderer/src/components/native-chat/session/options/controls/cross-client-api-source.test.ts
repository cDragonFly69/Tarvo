// @vitest-environment happy-dom
import { act, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type {
  CcSwitchApp,
  CcSwitchProvider,
  CcSwitchRoute,
  CcSwitchSelection
} from '../../../../../../../shared/cc-switch/cc-switch-types'
import type { ModelRouteBuilder } from './model-source-selection'
import { resetAntigravityProviderSourcesCacheForTest } from './use-antigravity-provider-sources'
import { useNativeChatModelBrowser } from './use-native-chat-model-browser'

const { callAntigravityAccountsMock, readModelMenuCatalogMock } = vi.hoisted(() => ({
  callAntigravityAccountsMock: vi.fn(),
  readModelMenuCatalogMock: vi.fn()
}))

vi.mock('@/runtime/provider-accounts/sign-in/runtime-antigravity-accounts-client', () => ({
  callAntigravityAccounts: (...args: unknown[]) => callAntigravityAccountsMock(...args)
}))

vi.mock('@/runtime/native-chat/model-catalogs/model-menu-catalog-read', () => ({
  readModelMenuCatalog: (...args: unknown[]) => readModelMenuCatalogMock(...args)
}))

const KERNEX_MODEL = 'gpt-5.3-codex'
const CLAUDE_MODEL = 'claude-sonnet-4-6'
const GEMINI_MODEL = 'gemini-4-neon'

const kernex: CcSwitchProvider = {
  id: `ccs-${'a'.repeat(64)}`,
  name: 'Kernex',
  current: false,
  authentication: 'api',
  models: [
    { id: KERNEX_MODEL, label: 'GPT-5.3 Codex', reasoningLevels: [] },
    { id: CLAUDE_MODEL, label: 'Claude Sonnet', reasoningLevels: [] }
  ]
}
const codexApi: CcSwitchProvider = {
  id: `ccs-${'b'.repeat(64)}`,
  name: 'Codex Relay',
  current: false,
  authentication: 'api',
  models: [
    { id: CLAUDE_MODEL, label: 'Claude Sonnet', reasoningLevels: [] },
    { id: 'codex-relay-model', label: 'Codex Relay Model', reasoningLevels: [] }
  ]
}
const claudeOfficial: CcSwitchProvider = {
  id: `ccs-${'c'.repeat(64)}`,
  name: 'Claude Official',
  current: false,
  authentication: 'official',
  models: [{ id: CLAUDE_MODEL, label: 'Claude Sonnet', reasoningLevels: [] }]
}
const geminiApi: CcSwitchProvider = {
  id: `ccs-${'d'.repeat(64)}`,
  name: 'gemini-4-neon',
  current: true,
  authentication: 'api',
  models: [{ id: GEMINI_MODEL, label: 'Gemini 4 Neon', reasoningLevels: [] }]
}
const claudeAccount: CcSwitchProvider = {
  id: 'account:system',
  name: 'Claude Account',
  current: false,
  authentication: 'official',
  subscription: true,
  models: []
}
const codexAccount: CcSwitchProvider = {
  id: 'account:system',
  name: 'Codex Account',
  current: false,
  authentication: 'official',
  subscription: true,
  models: []
}
const codexBase: CcSwitchProvider = {
  id: `ccs-${'e'.repeat(64)}`,
  name: 'Codex Base',
  current: true,
  authentication: 'api',
  models: [{ id: KERNEX_MODEL, label: 'GPT-5.3 Codex', reasoningLevels: [] }]
}
const claudeBase: CcSwitchProvider = {
  id: `ccs-${'f'.repeat(64)}`,
  name: 'Claude Base',
  current: true,
  authentication: 'api',
  models: [{ id: CLAUDE_MODEL, label: 'Claude Sonnet', reasoningLevels: [] }]
}
const agyBase: CcSwitchProvider = {
  id: `ccs-${'1'.repeat(64)}`,
  name: 'Gemini Base',
  current: true,
  authentication: 'api',
  models: [{ id: GEMINI_MODEL, label: 'Gemini 4 Neon', reasoningLevels: [] }]
}

const lists: Record<CcSwitchApp, CcSwitchProvider[]> = {
  claude: [kernex, codexApi, claudeOfficial, geminiApi],
  codex: [codexBase, kernex, codexApi, geminiApi],
  antigravity: [geminiApi],
  dsh: []
}
const accountsByApp: Record<CcSwitchApp, CcSwitchProvider[]> = {
  claude: [claudeAccount],
  codex: [codexAccount],
  antigravity: [],
  dsh: []
}

function installCcSwitchApi(): void {
  Object.defineProperty(window, 'api', {
    configurable: true,
    writable: true,
    value: {
      ccSwitch: {
        list: vi.fn(async (app: CcSwitchApp) => [...lists[app]]),
        accounts: vi.fn(async (app: CcSwitchApp) => [...accountsByApp[app]]),
        officialModels: vi.fn(async () => ({
          models: [],
          error: null,
          nextCheckAt: Number.MAX_SAFE_INTEGER
        })),
        models: vi.fn(async () => [])
      }
    }
  })
}

function createControl(input: {
  app: CcSwitchApp
  currentClientApp: CcSwitchApp
  providers: CcSwitchProvider[]
  routeProviderId: string
  currentModel: string
  localChatId?: string
  canSwitchDraft?: boolean
}) {
  const selection: CcSwitchSelection = {
    route: {
      app: input.app,
      providerId: input.routeProviderId,
      model: input.currentModel
    },
    canChange: true,
    canChangeOptions: true,
    ...(input.canSwitchDraft !== undefined ? { canSwitchDraft: input.canSwitchDraft } : {})
  }
  const select = vi.fn(async (route: CcSwitchRoute | null) => ({ ...selection, route }))
  const startChat = vi.fn(async () => {})
  const control = {
    app: input.app,
    currentClientApp: input.currentClientApp,
    ...(input.localChatId ? { localChatId: input.localChatId } : {}),
    ...(input.canSwitchDraft !== undefined ? { canSwitchDraft: input.canSwitchDraft } : {}),
    available: true,
    busy: false,
    error: null,
    providers: input.providers,
    selection,
    refresh: vi.fn(),
    select,
    startChat
  }
  return { control, select, startChat }
}

function makeRouteBuilder() {
  return vi.fn<ModelRouteBuilder>((model, provider, app, effort) => ({
    app,
    providerId: provider.id,
    model,
    ...(effort ? { effort } : {})
  }))
}

describe('cross-client API shared providers', () => {
  beforeEach(() => {
    resetAntigravityProviderSourcesCacheForTest()
    callAntigravityAccountsMock.mockReset()
    readModelMenuCatalogMock.mockReset()
    callAntigravityAccountsMock.mockResolvedValue({ accounts: [], activeAccountId: null })
    readModelMenuCatalogMock.mockResolvedValue({ origin: 'unknown', models: [] })
    installCcSwitchApi()
  })

  afterEach(() => {
    vi.restoreAllMocks()
    Reflect.deleteProperty(window, 'api')
  })

  it('keeps a Codex chat on Codex when it picks an API provider listed under the Claude group', async () => {
    const { control, select, startChat } = createControl({
      app: 'codex',
      currentClientApp: 'codex',
      providers: [codexBase, kernex],
      routeProviderId: codexBase.id,
      currentModel: KERNEX_MODEL
    })
    const routeFor = makeRouteBuilder()
    const { result } = renderHook(() =>
      useNativeChatModelBrowser(control as never, true, KERNEX_MODEL)
    )
    await waitFor(() =>
      expect(
        result.current.alternateCatalog.providers.some((entry) => entry.id === kernex.id)
      ).toBe(true)
    )

    let switched = false
    await act(async () => {
      switched = await result.current.selectSource(
        { app: 'claude', providerId: kernex.id, brand: 'other' },
        routeFor
      )
    })

    expect(switched).toBe(true)
    expect(select).toHaveBeenCalledWith({
      app: 'codex',
      providerId: kernex.id,
      model: KERNEX_MODEL
    })
    expect(startChat).not.toHaveBeenCalled()
    expect(result.current.browse).toBeNull()
  })

  it('keeps a Claude chat on Claude when it picks an API provider listed under the Codex group', async () => {
    const { control, select, startChat } = createControl({
      app: 'claude',
      currentClientApp: 'claude',
      providers: [claudeBase, codexApi],
      routeProviderId: claudeBase.id,
      currentModel: CLAUDE_MODEL
    })
    const routeFor = makeRouteBuilder()
    const { result } = renderHook(() =>
      useNativeChatModelBrowser(control as never, true, CLAUDE_MODEL)
    )
    await waitFor(() =>
      expect(
        result.current.alternateCatalog.providers.some((entry) => entry.id === codexApi.id)
      ).toBe(true)
    )

    let switched = false
    await act(async () => {
      switched = await result.current.selectSource(
        { app: 'codex', providerId: codexApi.id, brand: 'openai' },
        routeFor
      )
    })

    expect(switched).toBe(true)
    expect(select).toHaveBeenCalledWith({
      app: 'claude',
      providerId: codexApi.id,
      model: CLAUDE_MODEL
    })
    expect(startChat).not.toHaveBeenCalled()
    expect(result.current.browse).toBeNull()
  })

  it('keeps official and subscription providers on their own CLI when selected across groups', async () => {
    const { control, select, startChat } = createControl({
      app: 'codex',
      currentClientApp: 'codex',
      providers: [codexBase, kernex],
      routeProviderId: codexBase.id,
      currentModel: KERNEX_MODEL
    })
    const routeFor = makeRouteBuilder()
    const { result } = renderHook(() =>
      useNativeChatModelBrowser(control as never, true, KERNEX_MODEL)
    )
    await waitFor(() =>
      expect(
        result.current.alternateCatalog.providers.some((entry) => entry.id === claudeAccount.id)
      ).toBe(true)
    )

    for (const provider of [claudeOfficial, claudeAccount]) {
      let switched = true
      await act(async () => {
        switched = await result.current.selectSource(
          { app: 'claude', providerId: provider.id, brand: 'other' },
          routeFor
        )
      })
      expect(switched).toBe(false)
      expect(result.current.browse).toEqual({
        app: 'claude',
        providerId: provider.id,
        brand: 'other'
      })
    }
    expect(select).not.toHaveBeenCalled()
    expect(startChat).not.toHaveBeenCalled()
  })

  it('only switches an Antigravity chat in place to providers compatible with its Gemini-only pool', async () => {
    const { control, select, startChat } = createControl({
      app: 'antigravity',
      currentClientApp: 'antigravity',
      providers: [agyBase, geminiApi],
      routeProviderId: agyBase.id,
      currentModel: GEMINI_MODEL
    })
    const routeFor = makeRouteBuilder()
    const { result } = renderHook(() =>
      useNativeChatModelBrowser(control as never, true, GEMINI_MODEL)
    )
    await waitFor(() =>
      expect(
        result.current.alternateCatalog.providers.some((entry) => entry.id === geminiApi.id)
      ).toBe(true)
    )

    await act(async () => {
      expect(
        await result.current.selectSource(
          { app: 'claude', providerId: kernex.id, brand: 'other' },
          routeFor
        )
      ).toBe(false)
    })
    expect(select).not.toHaveBeenCalled()
    expect(result.current.browse).toEqual({
      app: 'claude',
      providerId: kernex.id,
      brand: 'other'
    })

    let switched = false
    await act(async () => {
      switched = await result.current.selectSource(
        { app: 'claude', providerId: geminiApi.id, brand: 'google' },
        routeFor
      )
    })
    expect(switched).toBe(true)
    expect(select).toHaveBeenCalledWith({
      app: 'antigravity',
      providerId: geminiApi.id,
      model: GEMINI_MODEL
    })
    expect(startChat).not.toHaveBeenCalled()
    expect(result.current.browse).toBeNull()
  })

  it('switches a local draft chat to the target CLI when picking a cross-CLI provider and model', async () => {
    const { control, startChat } = createControl({
      app: 'codex',
      currentClientApp: 'codex',
      providers: [codexBase, kernex],
      routeProviderId: codexBase.id,
      currentModel: KERNEX_MODEL,
      localChatId: 'session-draft-1',
      canSwitchDraft: true
    })
    const routeFor = makeRouteBuilder()
    const { result } = renderHook(() =>
      useNativeChatModelBrowser(control as never, true, KERNEX_MODEL)
    )
    await waitFor(() =>
      expect(
        result.current.alternateCatalog.providers.some((entry) => entry.id === claudeOfficial.id)
      ).toBe(true)
    )

    let switched = true
    await act(async () => {
      switched = await result.current.selectSource(
        { app: 'claude', providerId: claudeOfficial.id, brand: 'anthropic' },
        routeFor
      )
    })
    expect(switched).toBe(false)
    expect(result.current.selectedClient).toBe('claude')

    await act(async () => {
      await result.current.startSelectedChat(CLAUDE_MODEL, claudeOfficial, routeFor)
    })
    expect(startChat).toHaveBeenCalledWith(
      'claude',
      { app: 'claude', providerId: claudeOfficial.id, model: CLAUDE_MODEL },
      CLAUDE_MODEL,
      undefined,
      undefined
    )
  })

  it('routes blank-draft brand browsing to each brand native CLI instead of staying on a shared API catalog', async () => {
    const { control } = createControl({
      app: 'codex',
      currentClientApp: 'codex',
      providers: [codexBase, kernex, geminiApi],
      routeProviderId: kernex.id,
      currentModel: KERNEX_MODEL,
      localChatId: 'session-draft-2',
      canSwitchDraft: true
    })
    const { result } = renderHook(() =>
      useNativeChatModelBrowser(control as never, true, KERNEX_MODEL)
    )
    await waitFor(() =>
      expect(
        result.current.alternateCatalog.providers.some((entry) => entry.id === claudeOfficial.id)
      ).toBe(true)
    )

    act(() => {
      result.current.browseBrand('google')
    })
    expect(result.current.selectedClient).toBe('antigravity')

    act(() => {
      result.current.browseBrand('anthropic')
    })
    expect(result.current.selectedClient).toBe('claude')
  })

  it('keeps a non-empty local chat on its current CLI when browsing another brand on a multi-brand relay provider', async () => {
    const { control } = createControl({
      app: 'codex',
      currentClientApp: 'codex',
      providers: [codexBase, kernex, geminiApi],
      routeProviderId: kernex.id,
      currentModel: KERNEX_MODEL,
      localChatId: 'session-nonempty-1',
      canSwitchDraft: false
    })
    const { result } = renderHook(() =>
      useNativeChatModelBrowser(control as never, true, KERNEX_MODEL)
    )
    await waitFor(() =>
      expect(
        result.current.alternateCatalog.providers.some((entry) => entry.id === claudeOfficial.id)
      ).toBe(true)
    )

    act(() => {
      result.current.browseBrand('anthropic')
    })
    expect(result.current.selectedClient).toBe('codex')
    expect(result.current.browse).toEqual({
      app: 'codex',
      providerId: kernex.id,
      brand: 'anthropic'
    })
  })

  it('switches a blank draft directly to the target CLI when picking a shared API provider under another CLI tab', async () => {
    const { control, select, startChat } = createControl({
      app: 'codex',
      currentClientApp: 'codex',
      providers: [codexBase, kernex],
      routeProviderId: codexBase.id,
      currentModel: KERNEX_MODEL,
      localChatId: 'session-draft-3',
      canSwitchDraft: true
    })
    const routeFor = makeRouteBuilder()
    const { result } = renderHook(() =>
      useNativeChatModelBrowser(control as never, true, KERNEX_MODEL)
    )
    await waitFor(() =>
      expect(
        result.current.alternateCatalog.providers.some((entry) => entry.id === kernex.id)
      ).toBe(true)
    )

    let switched = true
    await act(async () => {
      switched = await result.current.selectSource(
        { app: 'claude', providerId: kernex.id, brand: 'other' },
        routeFor
      )
    })
    expect(switched).toBe(false)
    expect(select).not.toHaveBeenCalled()
    expect(result.current.selectedClient).toBe('claude')
    expect(result.current.browse).toEqual({
      app: 'claude',
      providerId: kernex.id,
      brand: 'other'
    })

    await act(async () => {
      await result.current.startSelectedChat(CLAUDE_MODEL, kernex, routeFor)
    })
    expect(startChat).toHaveBeenCalledWith(
      'claude',
      { app: 'claude', providerId: kernex.id, model: CLAUDE_MODEL },
      CLAUDE_MODEL,
      undefined,
      undefined
    )
  })

  it('keeps a non-empty local chat on its current CLI when picking a shared API provider under another CLI tab', async () => {
    const { control, select, startChat } = createControl({
      app: 'codex',
      currentClientApp: 'codex',
      providers: [codexBase, kernex],
      routeProviderId: codexBase.id,
      currentModel: KERNEX_MODEL,
      localChatId: 'session-nonempty-2',
      canSwitchDraft: false
    })
    const routeFor = makeRouteBuilder()
    const { result } = renderHook(() =>
      useNativeChatModelBrowser(control as never, true, KERNEX_MODEL)
    )
    await waitFor(() =>
      expect(
        result.current.alternateCatalog.providers.some((entry) => entry.id === kernex.id)
      ).toBe(true)
    )

    let switched = false
    await act(async () => {
      switched = await result.current.selectSource(
        { app: 'claude', providerId: kernex.id, brand: 'other' },
        routeFor
      )
    })
    expect(switched).toBe(true)
    expect(select).toHaveBeenCalledWith({
      app: 'codex',
      providerId: kernex.id,
      model: KERNEX_MODEL
    })
    expect(startChat).not.toHaveBeenCalled()
    expect(result.current.browse).toBeNull()
  })
})
