import { useCallback, useState } from 'react'
import type { SessionOptionDescriptor } from '../../../../../../../shared/native-chat/input/native-chat-session-options'
import type { NativeChatOptionPickerRequest } from './native-chat-option-picker-request'

export function useNativeChatOptionPicker(snapshot: readonly SessionOptionDescriptor[]) {
  const [request, setRequest] = useState<NativeChatOptionPickerRequest | null>(null)
  const modelId = snapshot.find((option) => option.category === 'model')?.id ?? 'model'
  const switchModel = useCallback(
    (target?: NativeChatOptionPickerRequest['target']) => {
      setRequest({ id: modelId, target, consume: () => setRequest(null) })
    },
    [modelId]
  )
  return { request, setRequest, switchModel }
}
