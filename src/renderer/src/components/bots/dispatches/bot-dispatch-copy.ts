import type { AgentStatusEntry } from '../../../../../shared/agent-status/contracts/agent-status-types'
import { getAgentRowPrimaryText } from '../../../../../shared/agent-status/presentation/agent-row-primary-text'

export type BotDispatchBucket = 'running' | 'needs-you' | 'completed'

const DISPATCH_PREAMBLE_LABEL = 'You are working inside Tavro, a multi-agent IDE.'

function dispatchText(value: string | null | undefined, maxLength: number): string {
  if (!value) {
    return ''
  }
  const line = value.replace(/\s+/g, ' ').trim()
  if (!line) {
    return ''
  }
  return line.length > maxLength ? `${line.slice(0, maxLength - 1).trimEnd()}…` : line
}

/** Prefer the authored task line; never surface the dispatch preamble as a row title. */
export function dispatchEntryTitle(
  entry: Pick<AgentStatusEntry, 'prompt' | 'orchestration'> | undefined,
  fallback: string
): string {
  const derived = entry ? dispatchText(getAgentRowPrimaryText(entry), 120) : ''
  const cleaned = derived
    .replace(/^#{1,6}\s*/, '')
    .replace(/^[-*•]\s*/, '')
    .trim()
  if (!cleaned || cleaned.startsWith(DISPATCH_PREAMBLE_LABEL)) {
    return dispatchText(fallback, 120)
  }
  return cleaned
}

export function dispatchEntrySummary(
  entry: AgentStatusEntry | undefined,
  bucket: BotDispatchBucket
): string {
  const assistant =
    entry && !entry.lastAssistantMessageIsToolOutput
      ? dispatchText(entry.lastAssistantMessage, 140)
      : ''
  if (assistant) {
    return assistant
  }
  const tool = dispatchText(entry?.toolName, 60)
  const input = dispatchText(entry?.toolInput, 80)
  if (tool) {
    return input ? `${tool} · ${input}` : tool
  }
  return bucket === 'needs-you' ? '等待你的确认' : bucket === 'running' ? '正在执行任务…' : '已完成'
}
