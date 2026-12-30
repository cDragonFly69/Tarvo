import { describe, expect, it } from 'vitest'
import { dropOrcaEnvironment, withoutOrcaEnvironment } from './product-environment'

describe('environment inherited from an Orca shell', () => {
  it("never points Tavro at Orca's profile", () => {
    expect(
      withoutOrcaEnvironment({ ORCA_USER_DATA_PATH: '/orca/profile', PATH: '/usr/bin' })
    ).toEqual({ PATH: '/usr/bin' })
  })

  it('keeps Tavro values when dropping them in place', () => {
    const environment = { ORCA_PANE_KEY: 'pane', TAVRO_USER_DATA_PATH: '/tavro/profile' }
    dropOrcaEnvironment(environment)
    expect(environment).toEqual({ TAVRO_USER_DATA_PATH: '/tavro/profile' })
  })
})
