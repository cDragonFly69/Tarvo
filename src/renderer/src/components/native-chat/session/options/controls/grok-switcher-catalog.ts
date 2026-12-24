import { useEffect, useSyncExternalStore } from 'react'
import { useAppStore } from '@/store/index'
import { GROK_SESSION_OPTION_CATALOG } from '../../../../../../../shared/agent-session/options/catalog-providers/agent-session-option-catalog-grok'
import type { CatalogOption } from '../../../../../../../shared/agent-session/options/catalog-providers/agent-session-option-catalog-types'
import type { SessionOptionSelectChoice } from '../../../../../../../shared/native-chat/input/native-chat-session-options'
import { discoverRuntimeCommitMessageModels } from '@/runtime/source-control/git/runtime-git-generation-client'
import type { TuiAgent } from '../../../../../../../shared/agent-launch/catalog/tui-agent'

export const GROK_SWITCHER_EFFORTS = ['low', 'medium', 'high', 'xhigh'] as const

const SEED_CHOICES: readonly SessionOptionSelectChoice[] = GROK_SESSION_OPTION_CATALOG.models.map(
  (model) => ({
    value: model.id,
    label: model.label,
    ...(model.description ? { description: model.description } : {})
  })
)

type GrokSwitcherSnapshot = {
  choices: readonly SessionOptionSelectChoice[]
  loading: boolean
  origin: 'seed' | 'probe'
}

const seedSnapshot: GrokSwitcherSnapshot = {
  choices: SEED_CHOICES,
  loading: false,
  origin: 'seed'
}

let snapshot: GrokSwitcherSnapshot = seedSnapshot
const listeners = new Set<() => void>()
let inflight: Promise<void> | null = null

function publish(next: GrokSwitcherSnapshot): void {
  if (
    next.choices === snapshot.choices &&
    next.loading === snapshot.loading &&
    next.origin === snapshot.origin
  ) {
    return
  }
  snapshot = next
  for (const listener of listeners) {
    listener()
  }
}

export function grokSwitcherCatalogSnapshot(): GrokSwitcherSnapshot {
  return snapshot
}

export function subscribeGrokSwitcherCatalog(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function resetGrokSwitcherCatalogForTests(): void {
  snapshot = seedSnapshot
  inflight = null
}

export function grokCliInstalledFromAgents(ids: readonly string[] | null | undefined): boolean {
  return ids?.includes('grok') ?? false
}

export function selectGrokCliInstalled(state: {
  detectedAgentIds: readonly TuiAgent[] | null
  localDetectedAgentIdsByContext?: Record<string, readonly TuiAgent[] | null>
}): boolean {
  return (
    grokCliInstalledFromAgents(state.detectedAgentIds) ||
    grokCliInstalledFromAgents(state.localDetectedAgentIdsByContext?.host)
  )
}

export function grokCliInstalledNow(): boolean {
  return selectGrokCliInstalled(useAppStore.getState())
}

type GrokModelDiscovery = typeof discoverRuntimeCommitMessageModels

async function readProbedGrokChoices(
  discover: GrokModelDiscovery
): Promise<readonly SessionOptionSelectChoice[] | null> {
  const result = await discover(
    { target: { kind: 'local' }, prefs: null, worktreeId: null, worktreePath: '' },
    'grok'
  )
  if (!result.success || result.catalogOrigin !== 'probe' || result.models.length === 0) {
    return null
  }
  return result.models.map((model) => ({
    value: model.id,
    label: model.label,
    ...(model.description ? { description: model.description } : {})
  }))
}

export function refreshGrokSwitcherCatalog(
  discover: GrokModelDiscovery = discoverRuntimeCommitMessageModels
): Promise<void> {
  if (inflight) {
    return inflight
  }
  const request = (async () => {
    publish({ ...snapshot, loading: snapshot.origin !== 'probe' })
    try {
      const probed = await readProbedGrokChoices(discover)
      if (probed) {
        publish({ choices: probed, loading: false, origin: 'probe' })
        return
      }
    } catch {
      // A missing CLI or a failed listing keeps the built-in Grok models.
    }
    publish({
      choices: snapshot.origin === 'probe' ? snapshot.choices : SEED_CHOICES,
      loading: false,
      origin: snapshot.origin === 'probe' ? 'probe' : 'seed'
    })
  })().finally(() => {
    if (inflight === request) {
      inflight = null
    }
  })
  inflight = request
  return request
}

export function useGrokSwitcherCatalog(active: boolean): GrokSwitcherSnapshot {
  const state = useSyncExternalStore(
    subscribeGrokSwitcherCatalog,
    grokSwitcherCatalogSnapshot,
    grokSwitcherCatalogSnapshot
  )
  useEffect(() => {
    if (active) {
      void refreshGrokSwitcherCatalog()
    }
  }, [active])
  return state
}

function grokEffortKind(
  modelId: string | undefined
): Extract<CatalogOption['kind'], { type: 'select' }> | undefined {
  const model = GROK_SESSION_OPTION_CATALOG.models.find((entry) => entry.id === modelId)
  const options = model?.options ?? GROK_SESSION_OPTION_CATALOG.unknownModelOptions ?? []
  const option = options.find((entry) => entry.id === 'effort')
  return option?.kind.type === 'select' ? option.kind : undefined
}

/** Legal thinking stops for one Grok model. grok-4.5 stops at high; later models include xhigh. */
export function grokModelEffortValues(modelId: string | undefined): readonly string[] {
  return (
    grokEffortKind(modelId)?.choices.map((choice) => choice.value) ?? [...GROK_SWITCHER_EFFORTS]
  )
}

export function resolveGrokLaunchEffort(input: {
  modelId: string
  sessionEffort?: string
  pendingEffort?: string
  fromOtherClient: boolean
}): string {
  const legal = grokModelEffortValues(input.modelId)
  const fallback = grokEffortKind(input.modelId)?.defaultValue ?? 'high'
  const pending =
    input.pendingEffort && legal.includes(input.pendingEffort) ? input.pendingEffort : undefined
  const session =
    input.sessionEffort && legal.includes(input.sessionEffort) ? input.sessionEffort : undefined
  const safeFallback = legal.includes(fallback) ? fallback : (legal.at(-1) ?? 'high')
  // Another client's effort is not a Grok choice, even when the same word exists on both ladders.
  if (input.fromOtherClient || !session) {
    return pending ?? safeFallback
  }
  return pending ?? session
}

export function modelBrowseEfforts(
  selectedClient: string | undefined,
  currentModel: string | undefined,
  antigravityModels: readonly { id: string; efforts: readonly { value: string }[] }[]
): readonly string[] | undefined {
  if (selectedClient === 'grok') {
    return grokModelEffortValues(currentModel)
  }
  if (selectedClient !== 'antigravity') {
    return undefined
  }
  return antigravityModels
    .find((model) => model.id === currentModel)
    ?.efforts.map((choice) => choice.value)
}

export function splitGrokSwitcherModelChoices(input: {
  app: string | undefined
  grokCliInstalled: boolean
  resolved: readonly SessionOptionSelectChoice[]
  grokChoices: readonly SessionOptionSelectChoice[]
}): {
  choices: readonly SessionOptionSelectChoice[]
  brandScopedChoices: readonly SessionOptionSelectChoice[]
} {
  if (input.app === 'grok' && input.resolved.length === 0) {
    return { choices: input.grokChoices, brandScopedChoices: [] }
  }
  const include = input.grokCliInstalled && input.app !== 'grok'
  if (!include) {
    return { choices: input.resolved, brandScopedChoices: [] }
  }
  const seen = new Set(input.resolved.map((choice) => choice.value))
  return {
    choices: input.resolved,
    brandScopedChoices: input.grokChoices.filter((choice) => !seen.has(choice.value))
  }
}

export function grokSwitcherRowsForSurface(
  input: Parameters<typeof splitGrokSwitcherModelChoices>[0] & { surface: string }
): {
  choices: readonly SessionOptionSelectChoice[]
  brandScopedChoices: readonly SessionOptionSelectChoice[]
} {
  const split = splitGrokSwitcherModelChoices(input)
  if (input.surface === 'models') {
    return split
  }
  return {
    choices: appendGrokSwitcherChoices(
      split.choices,
      split.brandScopedChoices,
      split.brandScopedChoices.length > 0
    ),
    brandScopedChoices: []
  }
}

export function grokSwitcherModelChoices(input: {
  app: string | undefined
  grokCliInstalled: boolean
  resolved: readonly SessionOptionSelectChoice[]
  grokChoices: readonly SessionOptionSelectChoice[]
}): readonly SessionOptionSelectChoice[] {
  const split = splitGrokSwitcherModelChoices(input)
  return appendGrokSwitcherChoices(
    split.choices,
    split.brandScopedChoices,
    split.brandScopedChoices.length > 0
  )
}

export function appendGrokSwitcherChoices(
  choices: readonly SessionOptionSelectChoice[],
  grokChoices: readonly SessionOptionSelectChoice[],
  include: boolean
): readonly SessionOptionSelectChoice[] {
  if (!include) {
    return choices
  }
  const seen = new Set(choices.map((choice) => choice.value))
  const extra = grokChoices.filter((choice) => !seen.has(choice.value))
  return extra.length === 0 ? choices : [...choices, ...extra]
}
