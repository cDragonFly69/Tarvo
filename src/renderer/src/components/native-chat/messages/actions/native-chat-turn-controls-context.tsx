import { createContext, useMemo, type ReactNode } from 'react'
import type { NativeChatComposerResume } from '../../composer/native-chat-composer-types'

/** The composer's own Stop and Continue, offered again beside the turn they act on. */
export type NativeChatTurnControls = {
  stop?: () => void
  resume?: NativeChatComposerResume
}

const NONE: NativeChatTurnControls = {}

export const NativeChatTurnControlsContext = createContext<NativeChatTurnControls>(NONE)

export function NativeChatTurnControlsProvider({
  composer: { onStop, resume },
  children
}: {
  composer: { onStop?: () => void; resume?: NativeChatComposerResume }
  children: ReactNode
}): React.JSX.Element {
  const controls = useMemo(() => ({ stop: onStop, resume }), [onStop, resume])
  return (
    <NativeChatTurnControlsContext.Provider value={controls}>
      {children}
    </NativeChatTurnControlsContext.Provider>
  )
}
