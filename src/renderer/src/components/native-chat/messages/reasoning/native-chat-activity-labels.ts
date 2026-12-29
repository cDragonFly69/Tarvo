import { translate } from '@/i18n/i18n'
import type { Translate } from '@/i18n/use-translate'
import type { NativeChatActiveTurnLabel } from '../../../../../../shared/native-chat/transcript/turns/native-chat-turn-status'
import type { NativeChatActivityPhase } from './native-chat-activity-phase'

const WAITING_FOR_PREFIX = 'Waiting for '

// Literal keys with literal fallbacks: a dynamic key registers no catalog reference.
export function nativeChatTurnStatusLabel(
  key: 'stopping' | 'working',
  t: Translate = translate
): string {
  switch (key) {
    case 'stopping':
      return t('components.native-chat.status.stopping', 'Stopping…')
    case 'working':
      return t('components.native-chat.status.working', 'Thinking…')
  }
}

export function nativeChatProviderActivityLabel(text: string, t: Translate = translate): string {
  switch (text) {
    case 'Drafting a response':
      return t('components.native-chat.status.activity.draftingResponse', 'Responding…')
    case 'Updating the plan':
      return t('components.native-chat.status.activity.updatingPlan', 'Updating the plan')
    case 'Thinking through the request':
      return t('components.native-chat.status.activity.thinkingRequest', 'Thinking…')
    case 'Running a command':
      return t('components.native-chat.status.activity.runningCommand', 'Running a command')
    case 'Editing files':
      return t('components.native-chat.status.activity.editingFiles', 'Editing files')
    case 'Using an external tool':
      return t('components.native-chat.status.activity.usingExternalTool', 'Running tool…')
    case 'Reviewing tool results':
      return t(
        'components.native-chat.status.activity.reviewingToolResults',
        'Reviewing tool results'
      )
    case 'Coordinating with another agent':
      return t(
        'components.native-chat.status.activity.coordinatingAgent',
        'Coordinating with another agent'
      )
    case 'Searching the web':
      return t('components.native-chat.status.activity.searchingWeb', 'Searching the web')
    case 'Inspecting an image':
      return t('components.native-chat.status.activity.inspectingImage', 'Inspecting an image')
    case 'Generating an image':
      return t('components.native-chat.status.activity.generatingImage', 'Generating an image')
    case 'Reviewing changes':
      return t('components.native-chat.status.activity.reviewingChanges', 'Reviewing changes')
    case 'Compacting the conversation':
      return t(
        'components.native-chat.status.activity.compactingConversation',
        'Compacting context…'
      )
    case 'Retrying':
    case 'Retrying…':
      return t('components.native-chat.status.activity.retrying', 'Retrying…')
    case 'Processing workspace guidance':
      return t(
        'components.native-chat.status.activity.processingGuidance',
        'Processing workspace guidance'
      )
    case 'Connecting':
      return t('components.native-chat.status.activity.connecting', 'Connecting…')
    case 'Starting':
      return t('components.native-chat.status.activity.starting', 'Starting…')
    case 'Idle':
      return t('components.native-chat.status.activity.idle', 'Idle')
    case 'Waiting':
      return t('components.native-chat.status.activity.waiting', 'Waiting…')
    default:
      if (text.startsWith(WAITING_FOR_PREFIX)) {
        return t('components.native-chat.status.activity.waitingFor', 'Waiting for {{value0}}', {
          value0: text.slice(WAITING_FOR_PREFIX.length)
        })
      }
      return text
  }
}

export function antigravityActiveLabel(
  resolved: NativeChatActiveTurnLabel,
  activityPhase: NativeChatActivityPhase | null,
  hasReasoning: boolean,
  hasActiveTool: boolean,
  t: Translate = translate
): string {
  if (resolved.source === 'status' && resolved.key === 'stopping') {
    return nativeChatTurnStatusLabel('stopping', t)
  }
  if (resolved.source === 'activity' && activityPhase === 'compacting') {
    return nativeChatProviderActivityLabel(resolved.text, t)
  }
  if (hasReasoning) {
    return t('components.native-chat.status.antigravityDeepThinking', 'Thinking deeply…')
  }
  if (resolved.source === 'status' && resolved.key === 'thinking') {
    return t('components.native-chat.status.antigravityThinking', 'Thinking…')
  }
  if (resolved.source === 'activity') {
    return nativeChatProviderActivityLabel(resolved.text, t)
  }
  return hasActiveTool
    ? t('components.native-chat.status.antigravityRunningTool', 'Running tool…')
    : t('components.native-chat.status.antigravityWaiting', 'Thinking…')
}
