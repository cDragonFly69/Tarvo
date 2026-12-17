import { create } from 'zustand'
import type { Documents } from './openidea-documents'

type CodeNavigation = {
  canGoBack: boolean
  canGoForward: boolean
  navigate: Documents['navigate']
}

export const useCodeNavigation = create<CodeNavigation | null>(() => null)

export function bindCodeNavigation(documents: Documents): () => void {
  function sync(): void {
    const { canGoBack, canGoForward } = documents.store.getState()
    const previous = useCodeNavigation.getState()
    if (
      previous?.navigate !== documents.navigate ||
      previous.canGoBack !== canGoBack ||
      previous.canGoForward !== canGoForward
    ) {
      useCodeNavigation.setState({ canGoBack, canGoForward, navigate: documents.navigate }, true)
    }
  }
  sync()
  const unsubscribe = documents.store.subscribe(sync)
  return () => {
    unsubscribe()
    useCodeNavigation.setState(null, true)
  }
}

const MAX_VISITS = 50

export function createFileHistory(initialPath?: string) {
  const visits = initialPath ? [initialPath] : []
  let cursor = 0
  return {
    visit(path?: string) {
      if (!path) {
        // Closing the final tab leaves Back pointing at the last file.
        visits.splice(cursor + 1)
        cursor = visits.length
      } else if (cursor === visits.length && visits[cursor - 1] === path) {
        cursor--
      } else if (path !== visits[cursor]) {
        visits.splice(cursor + 1, Infinity, path)
        if (visits.length > MAX_VISITS) {
          visits.shift()
        }
        cursor = visits.length - 1
      }
      return { canGoBack: cursor > 0, canGoForward: cursor < visits.length - 1 }
    },
    move(direction: 'back' | 'forward') {
      const next = cursor + (direction === 'back' ? -1 : 1)
      const path = visits[next]
      if (path) {
        cursor = next
      }
      return path
    }
  }
}
