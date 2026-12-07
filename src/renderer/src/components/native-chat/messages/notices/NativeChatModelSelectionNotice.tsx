import { useTranslate } from '@/i18n/use-translate'
import {
  agentSessionModelSelectionText,
  type AgentSessionModelSelection
} from '../../../../../../shared/agent-session/options/agent-session-model-selection'
import { NativeChatDividerRow } from '../../NativeChatDividerRow'

export function NativeChatModelSelectionNotice({
  selection
}: {
  selection: AgentSessionModelSelection
}) {
  const t = useTranslate()
  const label = agentSessionModelSelectionText(selection, {
    defaultModel: t('components.native-chat.notices.modelSelectionDefault', 'Client default model'),
    clientSource: t('components.native-chat.notices.modelSelectionClient', 'Client configuration'),
    next: (values) =>
      t(
        'components.native-chat.notices.modelSelectionNext',
        'Next messages use {{model}} · {{provider}}',
        values
      )
  })
  return <NativeChatDividerRow label={label} />
}
