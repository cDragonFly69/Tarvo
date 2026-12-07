import { isRecord } from '../../agent-status/child-work/agent-status-child-work-value-guards'

export const AGENT_SESSION_MODEL_SELECTION_PRESENTATION = 'model-selection-changed'

export type AgentSessionModelSelectionFrame = {
  model: string | null
  source: string
  sourceName?: string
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
  return (row.model === null || typeof row.model === 'string') &&
    (row.source === 'client' || row.source === 'api' || row.source === 'subscription') &&
    (row.sourceName === undefined || typeof row.sourceName === 'string')
    ? {
        model: row.model,
        source: row.source,
        ...(typeof row.sourceName === 'string' ? { sourceName: row.sourceName } : {})
      }
    : null
}

export function agentSessionModelSelectionText(
  selection: AgentSessionModelSelection,
  copy: ModelSelectionCopy = ENGLISH_COPY
): string {
  const model = selection.model || copy.defaultModel
  const provider = selection.sourceName || copy.clientSource
  return copy.next({ model, provider })
}
