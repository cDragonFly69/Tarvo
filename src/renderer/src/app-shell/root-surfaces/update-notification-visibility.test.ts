import { describe, expect, it } from 'vitest'
import { shouldMountUpdateCardForStatus } from './update-notification-visibility'

describe('shouldMountUpdateCardForStatus', () => {
  it('suppresses floating card duplication when the left app rail handles updates', () => {
    expect(shouldMountUpdateCardForStatus({ state: 'checking', userInitiated: true }, true)).toBe(
      false
    )
    expect(
      shouldMountUpdateCardForStatus({ state: 'not-available', userInitiated: true }, true)
    ).toBe(false)
    expect(
      shouldMountUpdateCardForStatus(
        { state: 'available', version: '1.4.216', changelog: null },
        true
      )
    ).toBe(false)
    expect(
      shouldMountUpdateCardForStatus(
        { state: 'downloading', version: '1.4.216', percent: 42 },
        true
      )
    ).toBe(false)
    expect(shouldMountUpdateCardForStatus({ state: 'downloaded', version: '1.4.216' }, true)).toBe(
      false
    )
    expect(
      shouldMountUpdateCardForStatus(
        {
          state: 'error',
          message: 'check failed',
          messageCode: 'releaseNotReady',
          userInitiated: true
        },
        true
      )
    ).toBe(false)
    expect(
      shouldMountUpdateCardForStatus(
        { state: 'error', message: 'download failed', version: '1.4.216', retryable: true },
        true
      )
    ).toBe(false)
  })

  it('keeps the card mounted for managed, recovery, and non-rail update flows', () => {
    expect(
      shouldMountUpdateCardForStatus(
        { state: 'available', version: '1.4.216', changelog: null, requiredByTeam: true },
        true
      )
    ).toBe(true)
    expect(
      shouldMountUpdateCardForStatus(
        { state: 'downloaded', version: '1.4.216', installOnQuit: true },
        true
      )
    ).toBe(true)
    expect(
      shouldMountUpdateCardForStatus(
        { state: 'error', message: 'fatal', version: '1.4.216', retryable: false },
        true
      )
    ).toBe(true)
    expect(
      shouldMountUpdateCardForStatus(
        {
          state: 'not-available',
          userInitiated: true,
          unsupportedSystemUpdate: { version: '1.5.0', minimumMacosVersion: '15' }
        },
        true
      )
    ).toBe(true)
    expect(shouldMountUpdateCardForStatus({ state: 'checking', userInitiated: true }, false)).toBe(
      true
    )
  })
})
