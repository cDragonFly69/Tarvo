import { useEffect, type RefObject } from 'react'
import {
  CODE_WORKBENCH_THEME_CHANNEL,
  parseCodeWorkbenchTheme,
  type CodeWorkbenchTheme
} from '../../../../shared/code-workbench/code-workbench-theme'
import { useCodeMode } from './code-project-session'
import { observeOwnedCodeFrame } from './observe-owned-code-frame'

export function useActiveCodeWorkbenchTheme(): CodeWorkbenchTheme | null {
  return useCodeMode((state) =>
    state.visible &&
    state.session?.executionHostId === 'local' &&
    state.session.id === state.theme?.sessionId
      ? state.theme.colors
      : null
  )
}

export function useCodeWorkbenchTheme(
  frame: RefObject<HTMLIFrameElement | null>,
  sessionId: string,
  url: string | null
): void {
  useEffect(() => {
    if (!url) {
      return
    }
    return observeOwnedCodeFrame(frame, sessionId, url, CODE_WORKBENCH_THEME_CHANNEL, (event) => {
      const colors = parseCodeWorkbenchTheme(event.data.theme)
      if (colors) {
        useCodeMode.setState({ theme: { sessionId, colors } })
      }
    })
  }, [frame, sessionId, url])
}
