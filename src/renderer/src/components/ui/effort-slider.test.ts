import { describe, expect, it } from 'vitest'
import { resolveEffortSliderSelection } from './effort-slider-selection'

const levels = [
  { value: 'low', label: 'Low' },
  { value: 'medium', label: 'Medium' },
  { value: 'high', label: 'High' }
]

describe('resolveEffortSliderSelection', () => {
  it.each([
    [undefined, 0, 'Low'],
    ['', 0, 'Low'],
    ['   ', 0, 'Low'],
    ['HIGH', 2, 'High'],
    ['medium', 1, 'Medium'],
    ['custom-level', -1, 'custom-level']
  ])('maps %j to an aligned index and readable label', (value, confirmed, shownValue) => {
    expect(resolveEffortSliderSelection(levels, value)).toEqual({ confirmed, shownValue })
  })

  it('uses the explicit default stop for blank values when one is offered', () => {
    expect(
      resolveEffortSliderSelection(
        [
          { value: 'low', label: 'Low' },
          { value: 'default', label: 'Default' },
          { value: 'high', label: 'High' }
        ],
        undefined
      )
    ).toEqual({ confirmed: 1, shownValue: 'Default' })
  })

  it('falls back to the level value when a label is blank', () => {
    expect(resolveEffortSliderSelection([{ value: 'low', label: '  ' }], 'low')).toEqual({
      confirmed: 0,
      shownValue: 'low'
    })
  })
})
