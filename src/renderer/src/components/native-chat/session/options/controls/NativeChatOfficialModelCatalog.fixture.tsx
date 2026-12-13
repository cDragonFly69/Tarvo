import { useState } from 'react'
import { defineFixture } from '@/component-fixtures/component-fixture'
import type {
  CcSwitchApp,
  CcSwitchOfficialCatalog,
  CcSwitchOfficialModelCatalogRequest,
  CcSwitchProvider,
  CcSwitchRoute
} from '../../../../../../../shared/cc-switch/cc-switch-types'
import type { SessionOptionDescriptor } from '../../../../../../../shared/native-chat/input/native-chat-session-options'
import { NativeChatSessionOptionPopover } from './NativeChatSessionOptionPopover'
import type { ModelRouteClientApp } from './use-antigravity-provider-sources'

const anyId = `ccs-${'a'.repeat(64)}`
const agentRouteId = `ccs-${'b'.repeat(64)}`
const neon = 'gemini-4-neon'
const accountId = 'account:official-catalog-fixture'
const providers: CcSwitchProvider[] = [
  { id: anyId, name: 'Any', authentication: 'api', current: true, models: [] },
  {
    id: accountId,
    name: 'My subscription',
    authentication: 'official',
    subscription: true,
    current: true,
    models: []
  }
]
const levels = ['low', 'medium', 'high', 'max']

function CatalogFixture({
  app = 'codex',
  providerId = anyId,
  accountListing = false,
  initialModel,
  initialEffort = 'high',
  modelPicked = false,
  locked = false,
  sources = providers,
  canChangeOptions = false
}: {
  app?: CcSwitchApp
  providerId?: string
  accountListing?: boolean
  initialModel?: string
  initialEffort?: string
  modelPicked?: boolean
  locked?: boolean
  sources?: CcSwitchProvider[]
  canChangeOptions?: boolean
}) {
  const initial =
    initialModel ??
    (app === 'antigravity' ? neon : app === 'codex' ? 'gpt-6-astra' : 'claude-official-only')
  const [route, setRoute] = useState<CcSwitchRoute | null>({
    app,
    providerId,
    model: initial,
    ...(initialEffort ? { effort: initialEffort } : {})
  })
  const [nativeModel, setNativeModel] = useState(initial)
  const [listed, setListed] = useState(false)
  const [writes, setWrites] = useState(0)
  const [started, setStarted] = useState<ModelRouteClientApp | null>(null)
  const model: SessionOptionDescriptor = {
    id: 'model',
    label: 'Model',
    category: 'model',
    transport: 'agent-session',
    valueSource: 'applied',
    settable: !locked,
    kind: {
      type: 'select',
      currentValue: nativeModel,
      choices: listed
        ? ['gpt-6.3-astra', 'gpt-6.2-astra', initial, 'gpt-6.2-sol'].map((value) => ({
            value,
            label: value,
            listedEfforts: levels
          }))
        : []
    }
  }
  return (
    <div className="native-chat-appearance flex min-h-[640px] flex-col justify-end gap-3 bg-background p-4">
      <textarea
        aria-label="Draft"
        defaultValue="Preserve this draft"
        className="rounded-md bg-input p-3"
      />
      <div className="flex min-w-0 items-center gap-1">
        <NativeChatSessionOptionPopover
          onDemandModels={(relist) => setListed(accountListing && relist === true)}
          ccSwitch={{
            app,
            available: true,
            providers: sources,
            busy: false,
            error: null,
            selection: {
              route,
              ...(modelPicked ? { modelPicked: true as const } : {}),
              canChange: !locked,
              canChangeOptions: !locked || canChangeOptions,
              reasonCode: locked ? 'busy' : undefined
            },
            refresh: () => {},
            select: async (next, nextNative) => {
              setRoute(next)
              if (nextNative) {
                setNativeModel(nextNative)
              }
              setWrites((value) => value + 1)
            },
            startChat: async (client) => setStarted(client)
          }}
          model={model}
          options={[model]}
          isWorking={locked}
          pendingIds={new Set()}
          request={null}
          onPickModel={async (value) => setNativeModel(value)}
          onSet={() => {}}
          onAction={() => {}}
        />
      </div>
      <output
        className="sr-only"
        data-fixture-state={JSON.stringify({ route, nativeModel, writes, started })}
      />
    </div>
  )
}

function setup({ fail = false, slow = false, saved = false, pending = false, long = false } = {}) {
  const requests: unknown[] = []
  const supplierRequests: unknown[] = []
  Reflect.set(window, '__officialRequests', requests)
  Reflect.set(window, '__supplierRequests', supplierRequests)
  Reflect.set(window.api, 'ccSwitch', {
    accounts: async () => [],
    list: async () => [],
    models: async (request: unknown) => {
      supplierRequests.push(request)
      throw new Error('Supplier /models is unavailable (HTTP 404).')
    },
    officialModels: async (
      request: CcSwitchOfficialModelCatalogRequest
    ): Promise<CcSwitchOfficialCatalog> => {
      requests.push(request)
      const ids =
        request.brand === 'anthropic'
          ? ['claude-official-only']
          : request.brand === 'openai'
            ? [
                'gpt-6-astra',
                'gpt-official-only',
                ...(long
                  ? Array.from({ length: 20 }, (_, index) => `gpt-fixture-${index + 1}`)
                  : [])
              ]
            : request.brand === 'xai'
              ? ['grok-official-only']
              : ['gemini-official-only']
      const models = ids.map((id) => ({ id, label: id, reasoningLevels: levels }))
      const nextCheckAt = Date.now() + 24 * 60 * 60_000
      if (request.cachedOnly) {
        return {
          models: saved ? models : [],
          error: null,
          nextCheckAt: saved && !pending ? nextCheckAt : 0
        }
      }
      if (pending && request.brand === 'openai') {
        const failed = await new Promise<boolean>((resolve) => {
          Reflect.set(window, '__finishCatalogCheck', resolve)
        })
        return {
          models: failed
            ? models
            : [...models, { id: 'gpt-updated', label: 'gpt-updated', reasoningLevels: levels }],
          error: failed ? 'network' : null,
          nextCheckAt
        }
      }
      if (slow && request.brand === 'anthropic') {
        await new Promise((resolve) => setTimeout(resolve, 1000))
      }
      if (fail && !request.refresh) {
        return { models: [], error: 'network', nextCheckAt }
      }
      if (request.brand === 'mistral') {
        return { models: [], error: 'unavailable', nextCheckAt: Number.MAX_SAFE_INTEGER }
      }
      return { models, error: null, nextCheckAt }
    }
  })
}

export const ready = defineFixture({
  width: 620,
  setup: () => setup(),
  render: () => <CatalogFixture />
})
export const narrow = defineFixture({ ...ready, width: 280 })
export const failed = defineFixture({ ...ready, setup: () => setup({ fail: true }) })
export const slow = defineFixture({ ...ready, setup: () => setup({ slow: true }) })
export const claude = defineFixture({ ...ready, render: () => <CatalogFixture app="claude" /> })
const agentRoute: CcSwitchProvider = {
  id: agentRouteId,
  name: 'AgentRoute',
  authentication: 'api',
  current: false,
  models: [{ id: 'gemini-other', label: 'Gemini Other', reasoningLevels: [] }]
}
function sourceSwitchFixture(app: CcSwitchApp, model: string, group: CcSwitchApp) {
  return defineFixture({
    ...ready,
    setup: () => {
      setup()
      const api = window.api.ccSwitch!
      api.list = async (requested) => (requested === group ? [agentRoute] : [])
      api.models = async ({ app: requested, providerId }) =>
        providerId === agentRouteId && requested === app
          ? [{ id: model, label: model, reasoningLevels: [] }]
          : []
    },
    render: () => <CatalogFixture app={app} modelPicked sources={[providers[0]!, agentRoute]} />,
    interact: async (frame) => {
      await openCatalogPopover(frame)
      const source = [
        ...document.querySelectorAll<HTMLButtonElement>('button[aria-haspopup="dialog"]')
      ].find((button) => button.textContent?.trim() === 'Any')
      if (!source) {
        throw new Error(
          `Cannot find source picker: ${[...document.querySelectorAll('button')].map((b) => b.getAttribute('aria-label') ?? b.textContent?.trim()).join(', ')}`
        )
      }
      source.click()
      await new Promise((resolve) => setTimeout(resolve, 100))
      const all = [
        ...document.querySelectorAll<HTMLButtonElement>('[data-source-picker] button')
      ].find((button) =>
        /^(All AI providers|全部 AI 提供商)$/.test(button.getAttribute('aria-label') ?? '')
      )
      all?.click()
      const findRoute = () =>
        [...document.querySelectorAll<HTMLButtonElement>('[data-source-picker] button')].findLast(
          (button) => button.textContent?.trim().startsWith('AgentRoute')
        )
      for (let attempt = 0; attempt < 30 && !findRoute(); attempt++) {
        await new Promise((resolve) => setTimeout(resolve, 50))
      }
      const button = findRoute()
      if (!button) {
        throw new Error(
          `Cannot find AgentRoute: ${document.querySelector('[data-source-picker]')?.textContent ?? 'picker closed'}`
        )
      }
      button.click()
      for (let attempt = 0; attempt < 30; attempt++) {
        const state = JSON.parse(frame.querySelector('output')?.dataset.fixtureState ?? '{}')
        if (state.writes === 1) {
          if (
            state.route?.providerId !== agentRouteId ||
            state.route.model !== model ||
            state.route.app !== app ||
            state.started !== null
          ) {
            throw new Error(`Unexpected route or new chat: ${JSON.stringify(state)}`)
          }
          return
        }
        await new Promise((resolve) => setTimeout(resolve, 50))
      }
      throw new Error(`Source click did not preserve ${model} in the existing ${app} chat`)
    }
  })
}

export const antigravitySourceSwitch = sourceSwitchFixture('antigravity', neon, 'codex')
export const codexSourceSwitch = sourceSwitchFixture('codex', 'gpt-6-astra', 'claude')
export const claudeSourceSwitch = sourceSwitchFixture('claude', 'claude-official-only', 'codex')
const openCatalogPopover = async (frame: HTMLElement) => {
  frame.querySelector<HTMLButtonElement>('button[data-model-picked]')?.click()
  await new Promise((resolve) => setTimeout(resolve, 250))
}

export const locked = defineFixture({ ...ready, render: () => <CatalogFixture locked /> })
export const codexAccount = defineFixture({
  ...ready,
  render: () => <CatalogFixture providerId={accountId} accountListing />,
  interact: openCatalogPopover
})
const longModel = 'gpt-experimental-verylongmodelidentifierwithoutspaces-extended-preview'
export const codexAccountLong = defineFixture({
  ...codexAccount,
  width: 420,
  render: () => <CatalogFixture providerId={accountId} accountListing initialModel={longModel} />
})
export const running = defineFixture({
  ...ready,
  render: () => (
    <CatalogFixture providerId={accountId} initialEffort="" modelPicked locked canChangeOptions />
  ),
  interact: async (frame) => {
    await openCatalogPopover(frame)
    const detail = frame.querySelector<HTMLElement>('[data-model-trigger-detail]')?.textContent
    if (!detail?.includes('My subscription') || !detail.includes('Medium')) {
      throw new Error(`Expected provider and concrete effort on trigger, got ${detail}`)
    }
    if (document.querySelector('[data-effort-level="default"]')) {
      throw new Error('Unexpected synthetic default stop on effort slider')
    }
    const stops = [...document.querySelectorAll<HTMLElement>('[data-effort-level]')].map((el) =>
      el.getAttribute('data-effort-level')
    )
    if (JSON.stringify(stops) !== JSON.stringify(levels)) {
      throw new Error(`Expected concrete effort levels ${JSON.stringify(levels)}, got ${stops}`)
    }
    const slider = document.querySelector<HTMLElement>('[data-option-id="effort"] [role="slider"]')
    if (
      !slider ||
      slider.hasAttribute('data-disabled') ||
      slider.getAttribute('aria-disabled') === 'true'
    ) {
      throw new Error('Expected effort slider to be enabled on the same provider while running')
    }
    const item = document.querySelector<HTMLElement>('[cmdk-item][data-value="gpt-official-only"]')
    if (!item || item.getAttribute('aria-disabled') === 'true') {
      throw new Error('Expected model rows on the same provider to be enabled while running')
    }
  }
})
export const runningUpdated = defineFixture({
  ...ready,
  render: () => <CatalogFixture providerId={accountId} modelPicked locked canChangeOptions />,
  interact: async (frame) => {
    await openCatalogPopover(frame)
    const item = document.querySelector<HTMLElement>('[cmdk-item][data-value="gpt-official-only"]')
    if (!item) {
      throw new Error('Expected gpt-official-only model row')
    }
    item.click()
    await new Promise((resolve) => setTimeout(resolve, 150))
    const detailAfterModel = frame.querySelector<HTMLElement>(
      '[data-model-trigger-detail]'
    )?.textContent
    if (!detailAfterModel?.includes('My subscription') || !detailAfterModel.includes('Medium')) {
      throw new Error(
        `Expected provider and Medium after model switch, got ${String(detailAfterModel)}`
      )
    }
    const slider = document.querySelector<HTMLElement>('[data-option-id="effort"] [role="slider"]')
    if (!slider || slider.hasAttribute('data-disabled')) {
      throw new Error('Expected effort slider after switching model while running')
    }
    slider.focus()
    slider.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }))
    await new Promise((resolve) => setTimeout(resolve, 200))
    const detailAfterEffort = frame.querySelector<HTMLElement>(
      '[data-model-trigger-detail]'
    )?.textContent
    if (!detailAfterEffort?.includes('My subscription') || !detailAfterEffort.includes('High')) {
      throw new Error(
        `Expected provider and High after effort update, got ${String(detailAfterEffort)}`
      )
    }
    const state = JSON.parse(
      frame.querySelector('output')?.getAttribute('data-fixture-state') ?? '{}'
    ) as { route?: { model?: string; effort?: string } }
    if (state.route?.model !== 'gpt-official-only' || state.route?.effort !== 'high') {
      throw new Error(
        `Expected updated model and effort while running, got ${JSON.stringify(state)}`
      )
    }
  }
})
export const runningSourcesLocked = defineFixture({
  ...ready,
  render: () => <CatalogFixture providerId={accountId} modelPicked locked canChangeOptions />,
  interact: async (frame) => {
    await openCatalogPopover(frame)
    document.querySelector<HTMLButtonElement>('[data-provider-field] button')?.click()
    await new Promise((resolve) => setTimeout(resolve, 250))
    const providerButtons = [
      ...document.querySelectorAll<HTMLButtonElement>(
        '[data-source-client="codex"] button[aria-pressed]'
      )
    ]
    if (!providerButtons.length || providerButtons.some((button) => !button.disabled)) {
      throw new Error('Expected provider switch buttons to remain disabled while running')
    }
  }
})
export const many = defineFixture({ ...ready, setup: () => setup({ long: true }) })
export const cached = defineFixture({ ...ready, setup: () => setup({ saved: true }) })
export const background = defineFixture({
  ...ready,
  setup: () => setup({ saved: true, pending: true })
})
