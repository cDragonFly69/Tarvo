import type { NativeChatBlock, NativeChatSubagentGroupBlock } from '../native-chat-types'
import { pairToolBlocks } from './native-chat-tool-pairs'
import { nativeChatFullCommand } from './native-chat-tool-input-text'
import type { Activity, ActivityState } from './runtime-activity'
import {
  AGY_PLAN_TOOLS,
  AGY_SUBAGENT_TOOLS,
  firstAntigravityLine,
  isAntigravityBrowserToolCall,
  resolveAntigravityLifecycle,
  type AntigravityAgentManagerItem,
  type AntigravityArtifactItem,
  type AntigravityArtifactKind,
  type AntigravityBrowserStep,
  type AntigravityPhase,
  type AntigravityTaskItem,
  type AntigravityTaskStatus,
  type AntigravityTerminalStatus,
  type AntigravityTimelineModel
} from './antigravity-activity'

export type {
  AntigravityAgentManagerItem,
  AntigravityArtifactItem,
  AntigravityArtifactKind,
  AntigravityBrowserStep,
  AntigravityPhase,
  AntigravityTaskItem,
  AntigravityTaskStatus,
  AntigravityTerminalStatus,
  AntigravityTimelineModel
}

const VERIFY_CMD_RE =
  /\b(vitest|jest|pytest|cargo\s+test|pnpm\s+test|npm\s+test|oxlint|oxfmt|tsc|typecheck|verify)\b/i
const REVIEW_TOOLS = new Set(['git_diff', 'review', 'code_review', 'diff'])
const EXPLICIT_PHASE = new Map<string, AntigravityPhase>([
  ['planning', 'planning'],
  ['researching', 'researching'],
  ['research', 'researching'],
  ['execution', 'executing'],
  ['executing', 'executing'],
  ['verification', 'verifying'],
  ['verifying', 'verifying'],
  ['review', 'reviewing'],
  ['reviewing', 'reviewing']
])
const TASK_STATUS_MAP = new Map<string, AntigravityTaskStatus>([
  ['done', 'done'],
  ['completed', 'done'],
  ['in_progress', 'in_progress'],
  ['running', 'in_progress'],
  ['active', 'in_progress'],
  ['failed', 'failed'],
  ['error', 'failed'],
  ['skipped', 'skipped'],
  ['cancelled', 'skipped']
])

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null
}

function readString(
  record: Record<string, unknown> | null,
  keys: readonly string[]
): string | undefined {
  if (!record) {
    return undefined
  }
  for (const key of keys) {
    const val = record[key]
    if (typeof val === 'string' && val.trim().length > 0) {
      return val.trim()
    }
  }
  return undefined
}

function phaseFromRow(row: Activity): AntigravityPhase | null {
  const lowerName = row.call?.name.trim().toLowerCase() ?? ''
  const explicit = readString(asRecord(row.call?.input), ['Mode', 'mode', 'phase'])?.toLowerCase()
  const mapped = explicit ? EXPLICIT_PHASE.get(explicit) : undefined
  if (mapped) {
    return mapped
  }
  if (row.kind === 'plan' || AGY_PLAN_TOOLS.has(lowerName)) {
    return 'planning'
  }
  if (REVIEW_TOOLS.has(lowerName)) {
    return 'reviewing'
  }
  if (row.kind === 'browser') {
    return 'verifying'
  }
  if (row.kind === 'command') {
    return VERIFY_CMD_RE.test(nativeChatFullCommand(row.call?.input) ?? '')
      ? 'verifying'
      : 'executing'
  }
  if (row.kind === 'file-change') {
    return 'executing'
  }
  if (row.kind === 'exploration' || row.kind === 'web-search') {
    return 'researching'
  }
  return null
}

function classifyArtifactKind(path: string, hasEditPatch: boolean): AntigravityArtifactKind | null {
  const base = (path.toLowerCase().split(/[\\/]/).at(-1) ?? path).toLowerCase()
  if (base === 'implementation_plan.md' || (base.includes('plan') && base.endsWith('.md'))) {
    return 'implementation-plan'
  }
  if (base === 'task.md' || base === 'tasks.md') {
    return 'task-list'
  }
  if (base === 'walkthrough.md') {
    return 'walkthrough'
  }
  if (base.includes('report') && base.endsWith('.md')) {
    return 'verification-report'
  }
  if (/\.(png|jpg|jpeg|webp|gif)$/.test(base)) {
    return 'screenshot'
  }
  if (/\.(mp4|webm|mov)$/.test(base)) {
    return 'browser-recording'
  }
  if (base.endsWith('.md')) {
    return 'markdown'
  }
  return hasEditPatch ? 'code-diff' : null
}

export function extractAntigravityTimelineModel(
  blocks: readonly NativeChatBlock[],
  rows: readonly Activity[],
  live: boolean,
  subagentGroups: readonly NativeChatSubagentGroupBlock[] = []
): AntigravityTimelineModel {
  const phaseTrail: AntigravityPhase[] = []
  for (const row of rows) {
    const phase = phaseFromRow(row)
    if (phase && phaseTrail.at(-1) !== phase) {
      phaseTrail.push(phase)
    }
  }
  const hasFailed = rows.some((row) => row.state === 'failed')
  const hasInterrupted = rows.some((row) => row.state === 'interrupted')
  const hasUnfinished = rows.some((row) => row.state === 'running' || row.state === 'unknown')
  const terminalStatus: AntigravityTerminalStatus | null = live
    ? null
    : hasFailed
      ? 'failed'
      : hasInterrupted
        ? 'interrupted'
        : !hasUnfinished && phaseTrail.length > 0
          ? 'completed'
          : null
  if (terminalStatus === 'completed' && phaseTrail.at(-1) !== 'completed') {
    phaseTrail.push('completed')
  }

  let tasks: AntigravityTaskItem[] = []
  const artifacts: AntigravityArtifactItem[] = []
  const seenArtifacts = new Set<string>()
  const browserSteps: AntigravityBrowserStep[] = []
  const subagents: AntigravityAgentManagerItem[] = []
  const seenSubagents = new Set<string>()

  for (const group of subagentGroups) {
    for (const agent of group.agents) {
      if (seenSubagents.has(agent.id)) {
        continue
      }
      seenSubagents.add(agent.id)
      subagents.push({
        id: agent.id,
        label: agent.label,
        role: agent.agentType,
        state: agent.state,
        ...(agent.state === 'failed' && agent.lastMessage
          ? { errorPreview: firstAntigravityLine(agent.lastMessage) }
          : {})
      })
    }
  }

  const pairs = pairToolBlocks(blocks)
  for (let i = 0; i < pairs.length; i += 1) {
    const pair = pairs[i]
    const { call, result } = pair
    if (!call) {
      continue
    }
    const lowerName = call.name.trim().toLowerCase()
    const input = asRecord(call.input)
    const state = resolveAntigravityLifecycle(pair)
    const effectiveState: ActivityState = !live && state === 'running' ? 'unknown' : state

    if (AGY_PLAN_TOOLS.has(lowerName)) {
      const rawList = input?.steps ?? input?.todos ?? input?.tasks
      if (Array.isArray(rawList)) {
        const parsed = rawList.flatMap((rawEntry, idx): AntigravityTaskItem[] => {
          const entry = asRecord(rawEntry)
          const title = readString(entry, ['title', 'content', 'label', 'text'])
          if (!title) {
            return []
          }
          const rawStatus =
            typeof entry?.status === 'string' ? entry.status.trim().toLowerCase() : ''
          const depth =
            typeof entry?.depth === 'number' && entry.depth > 0 ? Math.min(3, entry.depth) : 0
          return [
            {
              id: readString(entry, ['id']) ?? `task:${idx}`,
              title,
              status: TASK_STATUS_MAP.get(rawStatus) ?? 'pending',
              depth
            }
          ]
        })
        if (parsed.length > 0) {
          tasks = parsed
        }
      }
    }

    const meta = asRecord(input?.ArtifactMetadata ?? input?.artifactMetadata)
    const path =
      readString(input, ['Path', 'path', 'file_path', 'filePath', 'TargetFile', 'target_file']) ??
      result?.editPatch?.filePath
    const hasPatch = Boolean(result?.editPatch && result.editPatch.hunks.length > 0)
    if (path) {
      const kind = classifyArtifactKind(path, hasPatch)
      if (kind && (meta || hasPatch || kind !== 'markdown' || path.includes('/brain/'))) {
        const key = `${kind}:${path}`
        if (!seenArtifacts.has(key)) {
          seenArtifacts.add(key)
          artifacts.push({
            id: call.callId ?? `artifact:${i}`,
            kind,
            title: path.split(/[\\/]/).at(-1) ?? path,
            path,
            callId: call.callId,
            state: effectiveState,
            summary: readString(meta, ['Summary', 'summary']),
            ...(hasPatch ? { hunkCount: result?.editPatch?.hunks.length } : {})
          })
        }
      }
    }

    if (isAntigravityBrowserToolCall(call)) {
      const output = result?.output ?? ''
      browserSteps.push({
        id: call.callId ?? `browser:${i}`,
        action: call.name,
        url: readString(input, ['url', 'Url', 'href']),
        state: effectiveState,
        hasScreenshot: /\.(png|jpg|jpeg|webp)\b|screenshot/i.test(`${call.name} ${output}`),
        hasRecording: /\.(mp4|webm)\b|recording/i.test(`${call.name} ${output}`),
        ...(effectiveState === 'failed'
          ? { errorPreview: firstAntigravityLine(result?.output) }
          : {})
      })
    }

    if (AGY_SUBAGENT_TOOLS.has(lowerName)) {
      const id = call.callId ?? `subagent:${i}`
      if (!seenSubagents.has(id)) {
        seenSubagents.add(id)
        const role = readString(input, ['Role', 'role', 'TypeName', 'typeName'])
        subagents.push({
          id,
          label: role ?? readString(input, ['Prompt', 'prompt', 'description']) ?? call.name,
          role,
          state: effectiveState,
          ...(effectiveState === 'failed'
            ? { errorPreview: firstAntigravityLine(result?.output) }
            : {})
        })
      }
    }
  }

  return {
    currentPhase: phaseTrail.at(-1) ?? null,
    terminalStatus,
    phaseTrail,
    tasks,
    artifacts,
    browserSteps,
    subagents
  }
}
