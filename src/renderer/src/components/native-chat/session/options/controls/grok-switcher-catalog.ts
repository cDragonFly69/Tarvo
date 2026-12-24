import { useEffect, useSyncExternalStore } from 'react'
import { useAppStore } from '@/store/index'
import { GROK_SESSION_OPTION_CATALOG } from '../../../../../../../shared/agent-session/options/catalog-providers/agent-session-option-catalog-grok'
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

export function modelBrowseEfforts(
  selectedClient: string | undefined,
  currentModel: string | undefined,
  antigravityModels: readonly { id: string; efforts: readonly { value: string }[] }[]
): readonly string[] | undefined {
  if (selectedClient === 'grok') {
    return GROK_SWITCHER_EFFORTS
  }
  if (selectedClient !== 'antigravity') {
    return undefined
  }
  return antigravityModels
    .find((model) => model.id === currentModel)
    ?.efforts.map((choice) => choice.value)
}

export function grokSwitcherModelChoices(input: {
  app: string | undefined
  grokCliInstalled: boolean
  resolved: readonly SessionOptionSelectChoice[]
  grokChoices: readonly SessionOptionSelectChoice[]
}): readonly SessionOptionSelectChoice[] {
  if (input.app === 'grok' && input.resolved.length === 0) {
    return input.grokChoices
  }
  return appendGrokSwitcherChoices(
    input.resolved,
    input.grokChoices,
    input.grokCliInstalled && input.app !== 'grok'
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
