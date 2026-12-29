import { describe, expect, it } from 'vitest'
import type { CcSwitchProvider } from '../../../shared/cc-switch/cc-switch-types'
import { filterDuplicateOfficialCcSwitchProviders } from './use-cc-switch-providers'

describe('filterDuplicateOfficialCcSwitchProviders', () => {
  const managedAccount: CcSwitchProvider = {
    id: 'account:c48c07c0-3b2d-43e4-b725-3d52d1691f22',
    name: 'c1762035794@gmail.com',
    current: true,
    authentication: 'official',
    subscription: true,
    models: []
  }
  const officialPlaceholder: CcSwitchProvider = {
    id: 'ccs-official-placeholder',
    name: 'OpenAI Official (c1762035794@gmail.com)',
    current: true,
    authentication: 'official',
    models: []
  }
  const apiRelay: CcSwitchProvider = {
    id: 'ccs-api-relay',
    name: 'NBAPI Relay',
    current: false,
    authentication: 'api',
    models: []
  }

  it('filters CC Switch official placeholder when account:* exists while preserving API providers', () => {
    const result = filterDuplicateOfficialCcSwitchProviders('codex', [
      managedAccount,
      officialPlaceholder,
      apiRelay
    ])
    expect(result.map((entry) => entry.id)).toEqual([managedAccount.id, apiRelay.id])
  })

  it('preserves an explicitly selected historical CC Switch official route', () => {
    const result = filterDuplicateOfficialCcSwitchProviders(
      'codex',
      [managedAccount, officialPlaceholder, apiRelay],
      { preserveProviderId: officialPlaceholder.id }
    )
    expect(result.map((entry) => entry.id)).toEqual([
      managedAccount.id,
      officialPlaceholder.id,
      apiRelay.id
    ])
  })

  it('keeps CC Switch official entry when no account:* subscription entry exists', () => {
    const result = filterDuplicateOfficialCcSwitchProviders('claude', [
      officialPlaceholder,
      apiRelay
    ])
    expect(result.map((entry) => entry.id)).toEqual([officialPlaceholder.id, apiRelay.id])
  })
})
