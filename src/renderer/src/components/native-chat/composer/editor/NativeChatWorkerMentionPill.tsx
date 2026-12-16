import { NodeViewWrapper, type NodeViewProps } from '@tiptap/react'
import { useTranslate } from '@/i18n/use-translate'
import { WorkerMentionChip } from '../../WorkerMentionChip'

export function NativeChatWorkerMentionPill({ node, selected }: NodeViewProps): React.JSX.Element {
  const t = useTranslate()
  const name = String(node.attrs.name)
  const id = String(node.attrs.id)
  return (
    <NodeViewWrapper as="span" className="inline" contentEditable={false}>
      <WorkerMentionChip
        name={name}
        id={id}
        spokenLabel={t(
          'components.native-chat.composer.workerMentionPillLabel',
          'Mentioned worker: {{name}}',
          { name }
        )}
        selected={selected}
      />
    </NodeViewWrapper>
  )
}
