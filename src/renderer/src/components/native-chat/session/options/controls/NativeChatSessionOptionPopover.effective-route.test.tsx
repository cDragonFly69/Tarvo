// @vitest-environment happy-dom
import { cleanup, fireEvent, render, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import type { CcSwitchProvider } from '../../../../../../../shared/cc-switch/cc-switch-types'
import type { SessionOptionDescriptor } from '../../../../../../../shared/native-chat/input/native-chat-session-options'
import { NativeChatModelRoutePicker } from './NativeChatModelRoutePicker'
import { NativeChatSessionOptionPopover } from './NativeChatSessionOptionPopover'

const kernex: CcSwitchProvider = {
  id: `ccs-${'e'.repeat(64)}`,
  name: 'Kernex',
  current: true,
  authentication: 'api',
  models: [
    { id: 'deepseek-v4-pro', label: 'deepseek-v4-pro', reasoningLevels: [] },
    { id: 'deepseek-flash', label: 'deepseek-flash', reasoningLevels: [] },
    { id: 'gemini-4-neon', label: 'gemini-4-neon', reasoningLevels: [] },
    { id: 'gemini-4-carbon', label: 'gemini-4-carbon', reasoningLevels: [] }
  ]
}

const otherProvider: CcSwitchProvider = {
  id: `ccs-${'f'.repeat(64)}`,
  name: 'Other API',
  current: false,
  authentication: 'api',
  models: [{ id: 'claude-sonnet-4-6', label: 'Claude Sonnet 4.6', reasoningLevels: [] }]
}

vi.mock('@/hooks/use-cc-switch-providers', () => ({
  useCcSwitchProviders: () => ({
    providers: [],
    loading: false,
    error: null,
    refresh: () => {}
  })
}))

vi.mock('@/hooks/use-cc-switch-model-catalog', () => ({
  useCcSwitchModelCatalog: () => ({
    models: [],
    error: null,
    nextCheckAt: 0,
    loading: false,
    reload: () => {},
    refresh: () => {}
  }),
  useOfficialModelCatalog: () => ({
    models: [],
    error: null,
    nextCheckAt: 0,
    loading: false,
    reload: () => {},
    refresh: () => {}
  })
}))

vi.mock('./use-antigravity-provider-sources', () => ({
  ANTIGRAVITY_ACCOUNT_PREFIX: 'antigravity-account:',
  useAntigravityProviderSources: () => ({
    providers: [],
    activeProviderId: undefined,
    modelCatalog: { models: [], loading: false, error: null, refresh: () => {} },
    loading: false,
    switching: false,
    error: null,
    refresh: () => {},
    selectAccount: async () => {}
  })
}))

beforeEach(() => {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
    () =>
      new Proxy(
        {},
        {
          get: (_target, prop) =>
            prop === 'canvas'
              ? null
              : prop === 'getImageData'
                ? () => ({ data: new Uint8ClampedArray([0, 0, 0, 255]) })
                : () => {}
        }
      ) as never
  )
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

const modelDescriptor: SessionOptionDescriptor = {
  id: 'model',
  label: 'Model',
  category: 'model',
  transport: 'agent-session',
  valueSource: 'applied',
  settable: true,
  kind: {
    type: 'select',
    currentValue: 'claude-opus-5-5',
    choices: [{ value: 'claude-opus-5-5', label: 'claude-opus-5-5' }]
  }
}

describe('NativeChatSessionOptionPopover effective provider model selection', () => {
  it('allows selecting custom provider models while busy when the session runs on that effective provider', async () => {
    const onPickModel = vi.fn(async () => {})
    const select = vi.fn(async () => {})
    const { getByRole } = render(
      <TooltipProvider>
        <NativeChatSessionOptionPopover
          agent="claude"
          isWorking
          request={null}
          model={modelDescriptor}
          options={[]}
          pendingIds={new Set()}
          onSet={vi.fn()}
          onAction={vi.fn()}
          onPickModel={onPickModel}
          ccSwitch={{
            app: 'claude',
            currentClientApp: 'claude',
            available: true,
            providers: [kernex, otherProvider],
            selection: {
              route: null,
              effectiveRoute: {
                providerId: kernex.id,
                providerLabel: 'Kernex',
                authentication: 'api',
                source: 'native_api'
              },
              nativeAccount: { kind: 'api-key', source: 'running' },
              canChange: false,
              canChangeOptions: false,
              reasonCode: 'busy',
              reason:
                'Wait for this chat’s current work and queued messages to finish before changing its API provider.'
            },
            error: null,
            busy: false,
            refresh: () => {},
            select,
            startChat: vi.fn()
          }}
        />
      </TooltipProvider>
    )

    fireEvent.click(getByRole('button'))

    await waitFor(() => {
      const deepseekOption = document.body.querySelector<HTMLElement>(
        '[role="option"][data-value="deepseek-v4-pro"]'
      )
      expect(deepseekOption).not.toBeNull()
      expect(deepseekOption?.getAttribute('aria-disabled')).not.toBe('true')
    })

    const deepseekOption = document.body.querySelector<HTMLElement>(
      '[role="option"][data-value="deepseek-v4-pro"]'
    )!
    fireEvent.click(deepseekOption)

    await waitFor(() => {
      expect(onPickModel).toHaveBeenCalledWith('deepseek-v4-pro')
    })
    expect(select).not.toHaveBeenCalled()
  })

  it('keeps cross-provider models disabled while busy', () => {
    const onSelect = vi.fn(async () => {})
    const { container } = render(
      <TooltipProvider>
        <NativeChatModelRoutePicker
          surface="models"
          app="claude"
          browse={{ app: 'claude', providerId: otherProvider.id }}
          choices={[]}
          currentValue="claude-opus-5-5"
          currentProvider={kernex.id}
          providers={[kernex, otherProvider]}
          canUseNative
          canChangeRoute={false}
          canChangeCurrentRouteOptions
          readOnlyReason="Finish or stop the current work and queued messages before changing the API provider."
          busy={false}
          onSelect={onSelect}
        />
      </TooltipProvider>
    )

    const crossOption = container.querySelector<HTMLElement>(
      '[role="option"][data-value="claude-sonnet-4-6"]'
    )!
    expect(crossOption).not.toBeNull()
    expect(crossOption.getAttribute('aria-disabled')).toBe('true')

    fireEvent.click(crossOption)
    expect(onSelect).not.toHaveBeenCalled()
  })
})
