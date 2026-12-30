import { expect, it } from 'vitest'
import { showCompactTab } from './quiet-activity-items'

it('keeps files and changes visible and only offers checks for a review', () => {
  const tabs = ['explorer', 'source-control', 'checks', 'network', 'vault'] as const
  expect(tabs.filter((id) => showCompactTab(id, 'checks', false))).toEqual([
    'explorer',
    'source-control'
  ])
  expect(tabs.filter((id) => showCompactTab(id, 'network', true))).toEqual([
    'explorer',
    'source-control',
    'checks',
    'network'
  ])
  expect(showCompactTab('vault', 'vault', false)).toBe(true)
})
