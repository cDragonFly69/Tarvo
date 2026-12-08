import { expect, test } from 'vitest'
import { bindCcSwitchCliRoute, resolveBoundCcSwitchCliRoute } from './cc-switch-session-route'
import { ccSwitchSubscriptionHome } from './cc-switch-subscription-home'
import { isCcSwitchRoute, isCcSwitchRouteBinding } from '../../shared/cc-switch/cc-switch-types'

test('subscription routing persists only account identity and literal model, never an API credential or arbitrary path', async () => {
  const route = {
    app: 'codex' as const,
    providerId: 'account:missing-account',
    model: 'vendor/custom-model'
  }
  const binding = bindCcSwitchCliRoute(route)
  expect(binding.source).toBe('official')
  expect(isCcSwitchRouteBinding(JSON.parse(JSON.stringify(binding)), 'codex')).toBe(true)
  expect(resolveBoundCcSwitchCliRoute(binding)).toMatchObject({
    authentication: 'official',
    model: 'vendor/custom-model'
  })
  expect(resolveBoundCcSwitchCliRoute(binding)).not.toHaveProperty('key')
  expect(isCcSwitchRoute({ ...route, providerId: 'account:../../other' })).toBe(false)
  expect(isCcSwitchRoute({ ...route, home: '/arbitrary' })).toBe(false)
  await expect(
    ccSwitchSubscriptionHome({ provider: 'codex', ccSwitch: binding }, { codexManagedAccounts: [] })
  ).rejects.toThrow('no longer available')
  expect(() => resolveBoundCcSwitchCliRoute({ ...binding, source: undefined })).toThrow('changed')
})
