import { NodeViewWrapper, type NodeViewProps } from '@tiptap/react'
import { Cpu } from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'
import { NativeChatPromptPill } from './NativeChatPromptPill'

export function NativeChatWorkerMentionPill({ node, selected }: NodeViewProps): React.JSX.Element {
  const t = useTranslate()
  const name = String(node.attrs.name)
  const id = String(node.attrs.id)
  const label = t('components.native-chat.composer.workerMentionPill', 'Worker {{name}}', { name })
  return (
    <NodeViewWrapper as="span" className="inline" contentEditable={false}>
      <NativeChatPromptPill
        icon={Cpu}
        label={label}
        spokenLabel={t(
          'components.native-chat.composer.workerMentionPillLabel',
          'Mentioned worker: {{name}}',
          { name }
        )}
        selected={selected}
        title={label}
        data-native-chat-worker-mention={id}
      />
    </NodeViewWrapper>
  )
}
