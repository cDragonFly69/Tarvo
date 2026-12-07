import { afterEach, expect, it, vi } from 'vitest'
import { getDefaultSettings } from '../../shared/tavro-profiles/constants'
import type { Store } from '../persistence/loading-store/store'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.resetModules()
})

it('never starts publisher telemetry even with official build credentials and legacy opt-in', async () => {
  vi.stubGlobal('TAVRO_BUILD_IDENTITY', 'stable')
  vi.stubGlobal('TAVRO_POSTHOG_WRITE_KEY', 'test-public-write-key')
  const client = await import('./client')
  const settings = {
    ...getDefaultSettings('/test-home'),
    telemetry: {
      optedIn: true,
      installId: 'test-install',
      existedBeforeTelemetryRelease: false,
      sharingWasOff: false
    }
  }
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the disabled transport only reads settings; any unexpected store operation fails this test.
  const store = { getSettings: () => settings } as Store
  let transportScheduled = false
  client.initTelemetry(store, () => {
    transportScheduled = true
  })
  expect(transportScheduled).toBe(false)
  expect(client.isTelemetryEnabled()).toBe(false)
  expect(client.track('telemetry_opted_in', { via: 'settings' })).toBe(false)
  await expect(client.setOptIn('settings', true)).rejects.toThrow(
    'Publisher telemetry is disabled in Tavro.'
  )
  await expect(client.persistBannerAcknowledgeWithoutEmitting()).rejects.toThrow(
    'Publisher telemetry is disabled in Tavro.'
  )
  await client.shutdownTelemetry()
})
