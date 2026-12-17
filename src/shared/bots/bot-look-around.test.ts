import { describe, expect, it } from 'vitest'
import { botLookAround, LOOK_AROUND_DEFAULTS, patchLookAround } from './bot-look-around'

describe('Look around opt-in defaults', () => {
  it('keeps a new or untouched bot off until the owner turns it on', () => {
    expect(LOOK_AROUND_DEFAULTS.on).toBe(false)
    expect(botLookAround({}).on).toBe(false)
    expect(botLookAround({ lookAround: undefined }).on).toBe(false)
    expect(patchLookAround(botLookAround({}), { every: 'twice-daily' }, 10)).toEqual({
      on: false,
      every: 'twice-daily',
      weekdaysOnly: true,
      focus: ''
    })
  })

  it('stamps since when explicitly turned on and keeps an explicit on setting running', () => {
    const now = 1_700_000_000_000
    const enabled = patchLookAround(botLookAround({}), { on: true }, now)
    expect(enabled).toMatchObject({ on: true, since: now })
    expect(botLookAround({ lookAround: enabled }).on).toBe(true)
    expect(patchLookAround(enabled, { focus: 'PRs' }, now + 1)).toEqual({
      ...enabled,
      focus: 'PRs'
    })
  })
})
