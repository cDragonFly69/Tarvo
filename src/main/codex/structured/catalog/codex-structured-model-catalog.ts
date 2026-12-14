import type { AgentSessionModelOption } from '../../../../shared/agent-session/options/model-catalog/agent-session-model-option'
import type { AgentSessionOptionsResult } from '../../../../shared/agent-session/options/protocol/agent-session-options-result'
import { effectiveServiceTier } from '../../../../shared/agent-session/options/reconciliation/structured-agent-session-effective-tier'
import type { CodexAppServerConnection } from '../../app-server/codex-app-server-connection-types'
import {
  assertStructuredAgentResolutionCurrent,
  type StructuredAgentResolutionOperation
} from '../../../native-chat/agent-launch/structured-agent-command-resolution'
import { structuredAgentSessionOptionModels } from '../../../native-chat/agent-session-wire/options/structured-agent-session-option-models'
import {
  CODEX_DEFAULT_SERVICE_TIER,
  codexFastModeOfServiceTier,
  codexFastModeSupport
} from './codex-structured-service-tier'
import {
  applyCodexConfiguredLaunchDefaults,
  readCodexConfiguredLaunchDefaults
} from '../launch/codex-configured-launch-defaults'
import { parseCodexModelCatalogPageViaRust } from '../../../rate-limits/rust-provider-protocol-client'

const MODEL_PAGE_LIMIT = 100
const MAX_MODEL_PAGES = 20

export type CodexSessionOptionCatalog = AgentSessionOptionsResult

export type CodexModelCatalogListing = {
  models: AgentSessionModelOption[]
  complete?: boolean
  configured?: { model?: string; effort?: string }
  /** Retain installed tiers when the current child's model row overrides its controls. */
  listedServiceTiers?: readonly string[]
}

export type CodexModelPages = {
  models: AgentSessionModelOption[]
  /** False when a page was malformed, a row unreadable, or the page cap cut the listing short. */
  complete: boolean
}

/** Pages `model/list` (hidden rows excluded) through any transport's request via Rust protocol decoder. */
export async function listCodexModelPages(
  request: (params: Record<string, unknown>) => Promise<unknown>
): Promise<CodexModelPages> {
  const models: AgentSessionModelOption[] = []
  const seen = new Set<string>()
  let cursor: string | null = null
  let complete = true
  for (let page = 0; page < MAX_MODEL_PAGES; page += 1) {
    const rawResponse = await request({
      limit: MODEL_PAGE_LIMIT,
      includeHidden: false,
      ...(cursor ? { cursor } : {})
    })
    const parsedPage = await parseCodexModelCatalogPageViaRust(rawResponse)
    if (!parsedPage.complete) {
      complete = false
    }
    for (const model of parsedPage.models) {
      if (!seen.has(model.id)) {
        seen.add(model.id)
        models.push(model)
      }
    }
    cursor = parsedPage.nextCursor
    if (!cursor) {
      break
    }
  }
  return { models, complete: complete && cursor === null }
}

export async function fetchCodexModelCatalogListing(input: {
  connection: Pick<CodexAppServerConnection, 'request'>
  timeoutMs?: number | null
  deadlineMs?: number
  cwd?: string
  operation?: StructuredAgentResolutionOperation
  publish?: (listing: CodexModelCatalogListing) => void
}): Promise<CodexModelCatalogListing> {
  const deadline = Math.min(
    input.operation?.deadline ?? Infinity,
    input.deadlineMs === undefined ? Infinity : Date.now() + input.deadlineMs
  )
  const remainingTimeout = (): number | null | undefined => {
    assertStructuredAgentResolutionCurrent(input.operation)
    if (!Number.isFinite(deadline)) {
      return input.timeoutMs
    }
    const remaining = deadline - Date.now()
    if (remaining <= 0) {
      throw new Error('codex model listing deadline exceeded')
    }
    return Math.min(remaining, input.timeoutMs ?? remaining)
  }
  const { models: parsedModels, complete } = await listCodexModelPages((params) =>
    input.connection
      .request('model/list', params, { timeoutMs: remainingTimeout() })
      .then((response) => {
        assertStructuredAgentResolutionCurrent(input.operation)
        return response
      })
  )
  assertStructuredAgentResolutionCurrent(input.operation)
  if (parsedModels.length === 0) {
    return { models: [], complete: false }
  }
  input.publish?.({ models: parsedModels, complete: false })
  const configured = await readCodexConfiguredLaunchDefaults(
    input.connection,
    remainingTimeout(),
    input.cwd
  )
  assertStructuredAgentResolutionCurrent(input.operation)
  return {
    models: applyCodexConfiguredLaunchDefaults(parsedModels, configured),
    complete: complete && configured !== null,
    ...(configured
      ? {
          configured: {
            ...(configured.model ? { model: configured.model } : {}),
            ...(configured.effort ? { effort: configured.effort } : {})
          }
        }
      : {})
  }
}

export function composeCodexSessionOptionCatalog(
  listing: CodexModelCatalogListing,
  input: {
    current: { model?: string; effort?: string; serviceTier?: string }
    reportedServiceTier?: string | null
    reportedServiceTierKnown?: boolean
  }
): CodexSessionOptionCatalog {
  const models = structuredAgentSessionOptionModels(
    'codex',
    applyCodexConfiguredLaunchDefaults(
      listing.models,
      listing.configured
        ? { model: listing.configured.model ?? null, effort: listing.configured.effort ?? null }
        : null
    ).map((entry) => ({ ...entry })),
    input.current.model,
    (row) => row
  )
  const model = input.current.model
  const reportedTier = input.reportedServiceTierKnown
    ? (input.reportedServiceTier ?? CODEX_DEFAULT_SERVICE_TIER)
    : undefined
  const selectedTier = input.current.serviceTier ?? reportedTier
  const modelTiers = models.find((row) => row.id === model)?.serviceTiers
  const serviceTier =
    selectedTier && modelTiers
      ? effectiveServiceTier({
          tier: selectedTier,
          modelTiers: modelTiers.map((row) => row.value),
          listedTiers:
            listing.listedServiceTiers ??
            models.flatMap((row) => row.serviceTiers?.map((tier) => tier.value) ?? []),
          reported: selectedTier === reportedTier
        })
      : selectedTier
  // Older clients only read Fast; any other tier leaves their toggle unset.
  const fastMode = codexFastModeOfServiceTier(
    serviceTier,
    models.find((entry) => entry.id === model)
  )
  const support = codexFastModeSupport(models)
  return {
    models,
    ...(support ? { fastModeSupport: support } : {}),
    current: {
      ...(model ? { model } : {}),
      ...(input.current.effort ? { effort: input.current.effort } : {}),
      ...(serviceTier ? { serviceTier } : {}),
      ...(fastMode !== undefined ? { fastMode } : {}),
      ...(reportedTier !== undefined && input.current.serviceTier === undefined
        ? { confirmed: fastMode === undefined ? ['serviceTier'] : ['serviceTier', 'fastMode'] }
        : {})
    }
  }
}
