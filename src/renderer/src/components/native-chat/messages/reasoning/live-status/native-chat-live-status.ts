import type { Translate } from '@/i18n/use-translate'
import type { NativeChatLiveLine } from '../../../../../../../shared/native-chat/transcript/row-content/native-chat-live-line'
import { describeNativeChatActiveTurnLabel } from '../../../../../../../shared/native-chat/transcript/turns/native-chat-turn-status'
import { nativeChatToolLineView } from '../../../../../../../shared/native-chat/tools/native-chat-tool-line-view'
import { nativeChatToolRowVerb } from '../../../tools/lines/native-chat-tool-line-label'
import { nativeChatStepPath } from '../../../tools/lines/native-chat-step-path'
import { nativeChatKnownActivityLabel } from '../native-chat-activity-labels'
import {
  resolveNativeChatLiveLineLook,
  resolveNativeChatToolRunLook,
  type NativeChatActivityOrbLook
} from '../native-chat-activity-phase'
import { liveReasoningPreview } from '../live-reasoning-preview'

export type NativeChatLiveStatus = {
  label: string
  /** What it is working on, on the line below. */
  detail?: string
  /** The detail is a command. */
  code?: boolean
  /** The words once it has gone quiet. */
  quietLabel?: string
  look: NativeChatActivityOrbLook
  /** When this stage began; null falls back to the turn's start, undefined shows no clock. */
  since?: number | null
  /** Drawn where the clock goes when a count says more than time. */
  note?: string
  /** What a long silence is missing; absent where waiting is expected. */
  silence?: 'output' | 'content'
}

const REASONING: NativeChatActivityOrbLook = { phase: 'reasoning', variant: 'default' }
const COMPACTING_PREFIX = 'Compacting'
/** Codex keeps these after the step ends; its tool row says when one is really running. */
const STEP_ACTIVITY = new Set(['Running a command', 'Using an external tool'])

function toolStatus(
  tool: NonNullable<NativeChatLiveLine['activeTool']>,
  t: Translate
): NativeChatLiveStatus {
  const { label } = nativeChatToolLineView(tool.block, tool.result)
  const target = label?.filePath ? nativeChatStepPath(label.filePath) : label?.target
  const name = tool.block.mcpIdentity
    ? `${tool.block.mcpIdentity.server} · ${tool.block.mcpIdentity.tool}`
    : tool.block.name
  return {
    label: label?.verb
      ? nativeChatToolRowVerb(label.verb, t)
      : t('components.native-chat.status.usingTool', 'Using a tool'),
    detail: label?.verb ? target || undefined : [name, target].filter(Boolean).join(' '),
    ...(label?.command === true
      ? { code: true, quietLabel: t('components.native-chat.status.stillRunning', 'Still running') }
      : {}),
    look: resolveNativeChatToolRunLook([tool.block], { activeTurnIsWorking: true }),
    since: tool.since ?? null,
    silence: 'output'
  }
}

/** What the live turn is doing, in the same words for every agent. */
export function describeNativeChatLiveStatus(
  line: NativeChatLiveLine,
  agentName: string,
  t: Translate
): NativeChatLiveStatus {
  const resolved = describeNativeChatActiveTurnLabel(line)
  if (line.stopping) {
    return {
      label: t('components.native-chat.status.stopping', 'Stopping…'),
      look: { phase: 'working', variant: 'default' }
    }
  }
  const { stage } = line
  if (stage?.kind === 'retrying') {
    const { attempt, maxRetries } = stage
    return {
      label: t('components.native-chat.status.reconnecting', 'Reconnecting to {{agent}}', {
        agent: agentName
      }),
      note:
        attempt === undefined
          ? undefined
          : maxRetries !== undefined && maxRetries >= attempt
            ? t('components.native-chat.status.attemptOf', 'attempt {{attempt}} of {{max}}', {
                attempt,
                max: maxRetries
              })
            : t('components.native-chat.status.attempt', 'attempt {{attempt}}', { attempt }),
      look: {
        phase: 'retrying',
        variant: attempt !== undefined && attempt >= 2 ? 'surge' : 'default'
      }
    }
  }
  const activity = resolved.source === 'activity' ? resolved.text : null
  if (activity?.startsWith(COMPACTING_PREFIX)) {
    return {
      label: nativeChatKnownActivityLabel(activity, t) ?? activity,
      look: { phase: 'compacting', variant: 'default' },
      since: null
    }
  }
  if (line.activeTool) {
    return toolStatus(line.activeTool, t)
  }
  const known = activity === null ? null : nativeChatKnownActivityLabel(activity, t)
  const thinking = (detail?: string): NativeChatLiveStatus => ({
    label: t('components.native-chat.status.thinking', 'Thinking'),
    ...(detail ? { detail } : {}),
    look: REASONING,
    since: line.reasoning?.message.timestamp ?? (stage && 'since' in stage ? stage.since : null),
    silence: 'content'
  })
  if (line.thinking) {
    // Codex names its thought in a headline; the rest show the thought's newest words.
    const headline = activity !== null && known === null ? activity : undefined
    return thinking(
      headline ?? (line.reasoning ? liveReasoningPreview(line.reasoning.markdown) : undefined)
    )
  }
  if (activity !== null && known !== null && !STEP_ACTIVITY.has(activity)) {
    return {
      label: known,
      look: resolveNativeChatLiveLineLook(resolved) ?? REASONING,
      since: stage && 'since' in stage ? stage.since : null,
      // A provider that says it is waiting has explained the silence already.
      ...(activity.startsWith('Waiting') ? {} : { silence: 'content' as const })
    }
  }
  switch (stage?.kind) {
    case 'replying':
      return {
        label: t('components.native-chat.status.replying', 'Replying'),
        look: { phase: 'working', variant: 'gyro' },
        since: stage.since,
        silence: 'content'
      }
    case 'waiting':
      return {
        label: t('components.native-chat.status.waitingForAgent', 'Waiting for {{agent}}', {
          agent: agentName
        }),
        look: { phase: 'idle', variant: 'default' },
        since: null,
        silence: 'content'
      }
    case 'between':
    case undefined:
      return thinking(activity !== null && known === null ? activity : undefined)
  }
}
