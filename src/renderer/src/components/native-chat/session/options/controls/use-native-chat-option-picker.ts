import { useCallback, useState } from 'react'
import type { SessionOptionDescriptor } from '../../../../../../../shared/native-chat/input/native-chat-session-options'
import type { NativeChatOptionPickerRequest } from './native-chat-option-picker-request'

export function useNativeChatOptionPicker(snapshot: readonly SessionOptionDescriptor[]) {
  const [request, setRequest] = useState<NativeChatOptionPickerRequest | null>(null)
  const model = snapshot.find((option) => option.category === 'model')
  const modelId = model?.id ?? 'model'
  const currentModel =
    model?.fallbackModel ??
    model?.activeValue ??
    (model?.kind.type === 'select' ? model.kind.currentValue : undefined)
  const switchModel = useCallback(
    (target?: NativeChatOptionPickerRequest['target']) => {
      setRequest({ id: modelId, target, consume: () => setRequest(null) })
    },
    [modelId]
  )
  return { request, setRequest, switchModel, currentModel }
}
