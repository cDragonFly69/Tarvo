import type { ActiveRightSidebarTab } from '../../../../../shared/ui-chrome/ui-chrome-types'

const UNDER_MORE: ReadonlySet<ActiveRightSidebarTab> = new Set([
  'ports',
  'bot-chats',
  'bot-connectors'
])

/** Tabs that wait under More until they are open or have something to say. */
export function isQuietActivityItem(
  item: { id: ActiveRightSidebarTab; count?: number },
  activeId: ActiveRightSidebarTab
): boolean {
  if (item.id === activeId || item.count) {
    return false
  }
  return UNDER_MORE.has(item.id)
}

export function showCompactTab(
  id: ActiveRightSidebarTab,
  requested: ActiveRightSidebarTab,
  hasReview: boolean
): boolean {
  if (id === 'checks') {
    return hasReview
  }
  return id === requested || (id !== 'network' && id !== 'vault')
}
