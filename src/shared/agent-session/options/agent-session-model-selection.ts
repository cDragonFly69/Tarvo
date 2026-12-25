import { isRecord } from '../../agent-status/child-work/agent-status-child-work-value-guards'
import { formatHumanReadableModelId, parseDshSlashModelId } from './dsh-model-id'

const PRESERVED_UPSTREAM_MODEL_NAMESPACES = new Set([
  'anthropic',
  'cohere',
  'google',
  'meta',
  'meta-llama',
  'mistral',
  'mistralai',
  'moonshotai',
  'openai',
  'qwen',
  'x-ai',
  'z-ai'
])

export const AGENT_SESSION_MODEL_SELECTION_PRESENTATION = 'model-selection-changed'

export type AgentSessionModelSelectionFrame = {
  model: string | null
  source: string
  sourceName?: string
  effort?: string
}

export type AgentSessionModelSelection = AgentSessionModelSelectionFrame & {
  source: 'client' | 'api' | 'subscription'
}

type ModelSelectionCopy = {
  defaultModel: string
  clientSource: string
  next: (values: { model: string; provider: string }) => string
}

const ENGLISH_COPY: ModelSelectionCopy = {
  defaultModel: 'Client default model',
  clientSource: 'Client configuration',
  next: ({ model, provider }) => `Next messages use ${model} · ${provider}`
}

export function readAgentSessionModelSelection(row: unknown): AgentSessionModelSelection | null {
  if (!isRecord(row)) {
    return null
  }
  const effort =
    typeof row.effort === 'string' && row.effort.trim().length > 0 ? row.effort.trim() : undefined
  return (row.model === null || typeof row.model === 'string') &&
    (row.source === 'client' || row.source === 'api' || row.source === 'subscription') &&
    (row.sourceName === undefined || typeof row.sourceName === 'string') &&
    (row.effort === undefined || typeof row.effort === 'string')
    ? {
        model: row.model,
        source: row.source,
        ...(typeof row.sourceName === 'string' ? { sourceName: row.sourceName } : {}),
        ...(effort ? { effort } : {})
      }
    : null
}

function formatEffortLabel(effort: string): string {
  const normalized = effort.trim().toLowerCase()
  if (normalized === 'xhigh') {
    return 'Extra High'
  }
  return normalized ? normalized[0]!.toUpperCase() + normalized.slice(1) : effort
}

function shouldStripSlashProviderPrefix(model: string): boolean {
  const slash = parseDshSlashModelId(model)
  if (!slash) {
    return false
  }
  return (
    slash.model.toLowerCase().startsWith('deepseek') ||
    !PRESERVED_UPSTREAM_MODEL_NAMESPACES.has(slash.provider.toLowerCase())
  )
}

export function agentSessionModelSelectionText(
  selection: AgentSessionModelSelection,
  copy: ModelSelectionCopy = ENGLISH_COPY
): string {
  const baseModel = selection.model
    ? formatHumanReadableModelId(selection.model, {
        stripProviderPrefix: shouldStripSlashProviderPrefix(selection.model),
        sourceName: selection.sourceName
      })
    : copy.defaultModel
  const model = selection.effort
    ? `${baseModel} · ${formatEffortLabel(selection.effort)}`
    : baseModel
  const provider = selection.sourceName || copy.clientSource
  return copy.next({ model, provider })
}
