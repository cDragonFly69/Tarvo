import { useState } from 'react'
import { defineFixture } from '@/component-fixtures/component-fixture'
import { NativeChatModelRoutePicker } from './NativeChatModelRoutePicker'
import type {
  CcSwitchApi,
  CcSwitchProvider
} from '../../../../../../../shared/cc-switch/cc-switch-types'

const sourceId = `ccs-${'a'.repeat(64)}`

function GeminiModelFixture({ split = false }: { split?: boolean }) {
  const [model, setModel] = useState('claude-sonnet-4-5-20250929')
  const [provider, setProvider] = useState<string | undefined>(sourceId)
  return (
    <div className="flex h-[540px] flex-col">
      <NativeChatModelRoutePicker
        surface={split ? 'models' : 'combined'}
        client={{ value: 'claude', current: 'claude' }}
        choices={[{ value: 'claude-sonnet-4-5-20250929', label: 'Sonnet' }]}
        currentValue={model}
        currentProvider={provider}
        providers={[
          { id: sourceId, name: 'Any', authentication: 'api', current: false, models: [] }
        ]}
        canUseNative
        canChangeRoute
        readOnlyReason={null}
        busy={false}
        onSelect={async (next, source) => {
          setModel(next)
          setProvider(source?.id)
        }}
      />
      <output
        className="sr-only"
        data-fixture-state={JSON.stringify({ client: 'claude', provider, model })}
      />
    </div>
  )
}

const geminiCatalog = ['gemini-4-neon', 'gemini-2.5-pro', 'gemini-4-carbon'].map((id) => ({
  id,
  label: id,
  reasoningLevels: []
}))

export const geminiModels = defineFixture({
  width: 680,
  setup: () =>
    Reflect.set(window.api, 'ccSwitch', {
      models: async () => geminiCatalog,
      officialModels: async () => ({
        models: geminiCatalog,
        error: null,
        nextCheckAt: Date.now() + 24 * 60 * 60_000
      })
    } satisfies Pick<CcSwitchApi, 'models' | 'officialModels'>),
  render: () => <GeminiModelFixture />
})
export const geminiPicker = defineFixture({
  ...geminiModels,
  width: 420,
  render: () => <GeminiModelFixture split />
})

// IDs returned by the recorded /v1/models response; this fixture replays that catalog offline.
const recordedModels = [
  'codex-auto-review',
  'gpt-5.3-codex-spark',
  'gpt-6-astra',
  'gpt-6.1-sol'
].map((id) => ({ id, label: id, reasoningLevels: [] }))
const apiProvider: CcSwitchProvider = {
  id: sourceId,
  name: 'Recorded API source',
  authentication: 'api',
  current: true,
  models: []
}
const accountProvider: CcSwitchProvider = {
  id: 'account:catalog-fixture',
  name: 'Other subscription account',
  authentication: 'official',
  subscription: true,
  current: true,
  models: []
}

function CatalogFixture({
  native = false,
  official = false,
  ownCatalog = false,
  bound = false,
  readOnly = false,
  explicitNative = false
}: {
  native?: boolean
  official?: boolean
  ownCatalog?: boolean
  bound?: boolean
  readOnly?: boolean
  explicitNative?: boolean
}) {
  const [selection, setSelection] = useState<{ model?: string; provider?: string; count: number }>({
    count: 0
  })
  const [managed, setManaged] = useState(false)
  const provider = official
    ? { ...accountProvider, models: ownCatalog ? recordedModels.slice(2, 3) : [] }
    : apiProvider
  return (
    <div className="flex h-[540px] flex-col">
      <NativeChatModelRoutePicker
        surface="models"
        client={{ value: 'codex', current: 'codex' }}
        choices={native ? [{ value: 'gpt-native-account', label: 'Native account model' }] : []}
        currentValue={selection.model}
        currentProvider={bound ? provider.id : undefined}
        browse={
          official
            ? { app: 'codex', providerId: provider.id }
            : explicitNative
              ? { app: 'codex' }
              : undefined
        }
        providers={[provider]}
        canUseNative={!readOnly}
        canChangeRoute={!readOnly}
        readOnlyReason={null}
        busy={false}
        onManageAccount={() => setManaged(true)}
        onSelect={async (model, supplier) =>
          setSelection((previous) => ({ model, provider: supplier?.id, count: previous.count + 1 }))
        }
      />
      <output className="sr-only" data-fixture-state={JSON.stringify({ ...selection, managed })} />
    </div>
  )
}

const catalogSetup = () => {
  const requests: unknown[] = []
  Reflect.set(window, '__modelCatalogRequests', requests)
  Reflect.set(window.api, 'ccSwitch', {
    models: async (request) => {
      requests.push(request)
      return recordedModels
    },
    officialModels: async (request) => {
      requests.push(request)
      return { models: recordedModels, error: null, nextCheckAt: Date.now() + 24 * 60 * 60_000 }
    }
  } satisfies Pick<CcSwitchApi, 'models' | 'officialModels'>)
}

export const emptyNativeCatalog = defineFixture({
  width: 416,
  setup: catalogSetup,
  render: () => <CatalogFixture />
})
export const nativeCatalog = defineFixture({
  ...emptyNativeCatalog,
  render: () => <CatalogFixture native />
})
export const explicitNativeCatalog = defineFixture({
  ...emptyNativeCatalog,
  render: () => <CatalogFixture explicitNative />
})
export const otherAccountCatalog = defineFixture({
  ...emptyNativeCatalog,
  render: () => <CatalogFixture native official />
})
export const ownAccountCatalog = defineFixture({
  ...emptyNativeCatalog,
  render: () => <CatalogFixture native official ownCatalog />
})
export const boundAccountCatalog = defineFixture({
  ...emptyNativeCatalog,
  render: () => <CatalogFixture native official bound />
})
export const readOnlyCatalog = defineFixture({
  ...emptyNativeCatalog,
  render: () => <CatalogFixture readOnly />
})
