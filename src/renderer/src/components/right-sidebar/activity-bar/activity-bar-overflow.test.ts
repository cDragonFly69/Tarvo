import { expect, it } from 'vitest'
import { getTopActivityBarLayout } from './activity-bar-overflow'

it('holds room for a More button that carries a hidden active tab', () => {
  const items = [
    { id: 'explorer' as const, title: 'Explorer' },
    { id: 'checks' as const, title: 'Checks' },
    { id: 'vault' as const, title: 'Agents' }
  ]
  const fits = getTopActivityBarLayout(items, 110, 'plugin:test/panel', 0)
  expect(fits.overflowItems).toEqual([])
  const reserved = getTopActivityBarLayout(items, 110, 'plugin:test/panel', 0, undefined, true)
  expect(reserved.visibleItems.map((item) => item.id)).toEqual(['explorer', 'checks'])
  expect(reserved.overflowItems.map((item) => item.id)).toEqual(['vault'])
})

it('keeps the More slot for a hidden active tab in a six-icon 219px strip', () => {
  const items = [
    { id: 'explorer' as const, title: 'Explorer' },
    { id: 'vault' as const, title: 'Agents' },
    { id: 'workspaces' as const, title: 'Worktrees' },
    { id: 'pr-checks' as const, title: 'PR Checks' },
    { id: 'source-control' as const, title: 'Source Control' },
    { id: 'checks' as const, title: 'Checks' }
  ]
  const allFit = getTopActivityBarLayout(items, 219, 'plugin:test/panel', 8)
  expect(allFit.visibleItems.map((item) => item.id)).toHaveLength(6)
  const withMore = getTopActivityBarLayout(items, 219, 'plugin:test/panel', 8, undefined, true)
  expect(withMore.visibleItems.map((item) => item.id)).toEqual([
    'explorer',
    'vault',
    'workspaces',
    'pr-checks',
    'source-control'
  ])
  expect(withMore.overflowItems.map((item) => item.id)).toEqual(['checks'])
})

const FIVE_ICONS = [
  { id: 'explorer' as const, title: 'Explorer' },
  { id: 'vault' as const, title: 'Agents' },
  { id: 'workspaces' as const, title: 'Worktrees' },
  { id: 'pr-checks' as const, title: 'PR Checks' },
  { id: 'source-control' as const, title: 'Source Control' }
]

it('reserves the strip padding with More when a hidden active tab forces it at the boundary', () => {
  // Five 30px slots + 32px More + 8px padding need 190px.
  const fitsWithMore = getTopActivityBarLayout(
    FIVE_ICONS,
    190,
    'plugin:test/panel',
    8,
    undefined,
    true
  )
  expect(fitsWithMore.visibleItems).toHaveLength(5)
  expect(fitsWithMore.overflowItems).toEqual([])
  const tooNarrow = getTopActivityBarLayout(
    FIVE_ICONS,
    189,
    'plugin:test/panel',
    8,
    undefined,
    true
  )
  expect(tooNarrow.visibleItems.length).toBeLessThan(5)
  expect(tooNarrow.overflowItems.length).toBeGreaterThan(0)
})

it('reserves the strip padding and the open tab title in the ordinary overflow allocation', () => {
  const six = [...FIVE_ICONS, { id: 'checks' as const, title: 'Checks' }]
  const tight = getTopActivityBarLayout(six, 217, 'explorer', 8)
  expect(tight.visibleItems.length).toBe(3)
  expect(tight.overflowItems.length).toBe(3)
  const fourFit = getTopActivityBarLayout(six, 218, 'explorer', 8)
  expect(fourFit.visibleItems.length).toBe(4)
  expect(fourFit.overflowItems.map((item) => item.id)).toEqual(['source-control', 'checks'])
})

it('fits five two-character labels on a normal strip and prioritizes the selected one at 300px', () => {
  const items = FIVE_ICONS.map((item) => ({ ...item, title: '文件' }))
  expect(getTopActivityBarLayout(items, 310, 'checks', 8).compactIds.size).toBe(0)
  const narrow = getTopActivityBarLayout(items, 260, 'source-control', 8)
  expect(narrow.visibleItems).toHaveLength(5)
  expect(narrow.compactIds.has('source-control')).toBe(false)
  expect(narrow.compactIds.size).toBe(2)
})
