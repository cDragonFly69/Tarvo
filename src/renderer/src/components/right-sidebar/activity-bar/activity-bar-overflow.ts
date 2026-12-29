import type { ActiveRightSidebarTab } from '../../../../../shared/ui-chrome/ui-chrome-types'

const ICON_SLOT = 30 // 28px button + 2px gap
const MORE_WIDTH = 32
const LABEL_CHROME = 32 // 14px icon, 4px gap, 12px padding, 2px between buttons

type TopActivityItem = {
  id: ActiveRightSidebarTab
  title: string
  count?: number
}

export type MeasureTabTitle = (title: string) => number | null

function estimateTitle(title: string): number {
  return Array.from(title).reduce((width, char) => width + (char.charCodeAt(0) > 255 ? 12 : 7), 0)
}

export type TopActivityBarLayout<T> = {
  visibleItems: T[]
  overflowItems: T[]
  /** Labeled tabs drawn as their icon alone. */
  compactIds: ReadonlySet<ActiveRightSidebarTab>
}

// Reserve the open label and every icon before spending spare space on other labels.
export function getTopActivityBarLayout<T extends TopActivityItem>(
  items: readonly T[],
  availableWidth: number | null,
  activeId: ActiveRightSidebarTab,
  stripPadding = 0,
  measureTitle: MeasureTabTitle = () => null,
  reserveMore = false
): TopActivityBarLayout<T> {
  const measure = (text: string): number => measureTitle(text) ?? estimateTitle(text)
  const labelCost = (item: T): number => {
    const badge = item.count ? 4 + Math.max(16, measure(String(item.count)) + 8) : 0
    return LABEL_CHROME + measure(item.title) + badge - ICON_SLOT
  }
  const compactIds = new Set(items.map((item) => item.id))
  const active = items.find((item) => item.id === activeId)
  if (!availableWidth || !Number.isFinite(availableWidth)) {
    compactIds.delete(activeId)
    return { visibleItems: [...items], overflowItems: [], compactIds }
  }
  const space = availableWidth - stripPadding
  const activeCost = active ? labelCost(active) : 0
  const needsMore = reserveMore || items.length * ICON_SLOT + activeCost > space
  let remaining = space - (needsMore ? MORE_WIDTH : 0)
  const visibleIds = new Set<ActiveRightSidebarTab>()
  if (active) {
    visibleIds.add(activeId)
    remaining -= ICON_SLOT
    if (activeCost <= remaining) {
      compactIds.delete(activeId)
      remaining -= activeCost
    }
  }
  for (const item of items) {
    if (item !== active && remaining >= ICON_SLOT) {
      visibleIds.add(item.id)
      remaining -= ICON_SLOT
    }
  }
  const visibleItems = items.filter((item) => visibleIds.has(item.id))
  for (const item of visibleItems) {
    if (item === active) {
      continue
    }
    const cost = labelCost(item)
    if (cost <= remaining) {
      compactIds.delete(item.id)
      remaining -= cost
    }
  }
  return {
    visibleItems,
    overflowItems: items.filter((item) => !visibleIds.has(item.id)),
    compactIds
  }
}
