import { translate } from '@/i18n/i18n'
import type { Translate } from '@/i18n/use-translate'

const WAITING_FOR_PREFIX = 'Waiting for '

// Literal keys with literal fallbacks: a dynamic key registers no catalog reference.
/** A provider activity Tavro has words for; null for one it only passes through. */
export function nativeChatKnownActivityLabel(
  text: string,
  t: Translate = translate
): string | null {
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
      return null
  }
}
