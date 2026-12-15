import { useAppStore } from '@/store'
import { useCodeMode } from './code-project-session'
import { isCodeConversationWorkspaceActive } from './code-conversation-ownership'

export { isCodeConversationWorkspaceActive } from './code-conversation-ownership'

export function useCodeConversationDock(): {
  target: HTMLDivElement | null
  visible: boolean
} {
  const session = useCodeMode((state) => state.session)
  const dock = useCodeMode((state) => state.conversationDock)
  const visible = useCodeMode(
    (state) => state.visible && !state.switchingProject && state.conversationsOpen
  )
  const active = useAppStore((state) =>
    session ? isCodeConversationWorkspaceActive(state, session) : false
  )
  const shown = visible && active
  return {
    target: shown && session?.id === dock?.sessionId ? (dock?.element ?? null) : null,
    visible: shown
  }
}
