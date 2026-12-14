import { createHash } from 'node:crypto'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  rustClampWindowRectToDisplay,
  rustRectHasVisibleAreaOnAnyDisplay,
  rustResolveWindowBounds,
  rustValidatePersistedWindowBounds,
  WindowBoundsRustUnavailableError
} from './rust-window-bounds-client'
import {
  rustApplyEmergencyUpdateFloor,
  rustApplyReleaseDelay,
  rustCompareVersions,
  rustReleaseSelectionPolicy,
  UpdaterPolicyRustUnavailableError
} from '../../updater/rust-updater-policy-client'
import {
  rustClassifyUpdateFailure,
  rustDecideUpdateCheckAction,
  rustGetPlatformManifestName,
  rustParseUpdateManifest,
  rustResolveExpectedSha512,
  rustVerifyFileSha512
} from '../../updater/rust-updater-manifest-client'

describe('Domain 10.1 Rust real-binary regression', () => {
  it('validates, clamps, and resolves multi-display window bounds via tavro-rust', () => {
    const primary = { x: 0, y: 25, width: 1920, height: 1055 }
    const secondary = { x: 1920, y: 0, width: 2560, height: 1440 }
    const displays = [primary, secondary]

    // One-pixel sliver on primary display must be rejected.
    expect(
      rustRectHasVisibleAreaOnAnyDisplay({ x: 1919, y: 100, width: 800, height: 600 }, 200, 150, [
        primary
      ])
    ).toBe(false)

    // Bounds on secondary display are visible when secondary is attached.
    expect(
      rustRectHasVisibleAreaOnAnyDisplay(
        { x: 2100, y: 100, width: 1000, height: 700 },
        200,
        150,
        displays
      )
    ).toBe(true)

    // Oversized window is clamped to primary workArea.
    const clamped = rustClampWindowRectToDisplay(
      { x: -200, y: 0, width: 2400, height: 1200 },
      400,
      300,
      [primary]
    )
    expect(clamped).toEqual({
      clampedRect: { x: 0, y: 25, width: 1920, height: 1055 },
      clamped: true
    })

    // Near-minimum teardown shrink is rejected from persistence.
    expect(
      rustValidatePersistedWindowBounds({ x: 100, y: 100, width: 400, height: 600 }, 400, 300, true)
    ).toEqual({
      valid: false,
      reason: 'near_minimum_bounds'
    })

    // Off-screen saved bounds fall back to primary workArea.
    const resolved = rustResolveWindowBounds({
      savedBounds: { x: 5000, y: 100, width: 1000, height: 700 },
      displays: [primary],
      primaryWorkArea: primary,
      minWidth: 400,
      minHeight: 300,
      strictAboveMin: true
    })
    expect(resolved).toEqual({
      bounds: primary,
      usedSavedBounds: false,
      clamped: false,
      discardedReason: 'off_screen_or_insufficient_visible_area'
    })
  })

  it('evaluates updater semver, team policy, manifest parsing, and SHA-512 verification via tavro-rust', () => {
    expect(rustCompareVersions('2.1.0-rc.a.9', '2.1.0-rc.A.10')).toBe(1)
    expect(rustCompareVersions('v1.4.273', '1.4.272')).toBe(1)
    expect(rustCompareVersions('1.4.272-rc.1', '1.4.272')).toBe(-1)

    expect(rustGetPlatformManifestName('darwin', 'arm64')).toBe('latest-mac.yml')
    expect(rustGetPlatformManifestName('linux', 'x64')).toBe('latest-linux.yml')
    expect(rustGetPlatformManifestName('linux', 'arm64')).toBe('latest-linux-arm64.yml')
    expect(rustGetPlatformManifestName('win32', 'x64')).toBe('latest.yml')

    const team = {
      orgIds: ['org_a'],
      updateChannel: 'rc' as const,
      updateDelayDays: 30,
      minimumVersion: '3.0.0',
      forceUpdates: true,
      forceUpdateDelayDays: 21
    }
    const emergency = rustApplyEmergencyUpdateFloor(team, '2.0.0', '1.9.0')
    expect(emergency?.emergency).toBe(true)
    expect(emergency?.updateDelayDays).toBe(0)
    expect(emergency?.updateChannel).toBe('stable')

    const selection = rustReleaseSelectionPolicy({
      team: emergency,
      variant: 'default',
      version: '1.9.0',
      includePrerelease: true,
      memberChannel: 'rc',
      ignoreDelay: false,
      memberDelayDays: 7
    })
    expect(selection).toEqual({
      isPerfCheck: false,
      includePrerelease: false,
      delayDays: 0,
      minimumVersion: '2.0.0'
    })

    const now = 1_700_000_000_000
    const delayResult = rustApplyReleaseDelay(
      [
        { tag: 'v1.4.274', version: '1.4.274', releasedAt: now - 1000 },
        { tag: 'v1.4.273', version: '1.4.273', releasedAt: now - 100_000 }
      ],
      [
        { tag: 'v1.4.274', version: '1.4.274', releasedAt: now - 1000 },
        { tag: 'v1.4.273', version: '1.4.273', releasedAt: now - 100_000 }
      ],
      '1.4.272',
      50_000,
      now
    )
    expect(delayResult.heldRelease?.tag).toBe('v1.4.274')
    expect(delayResult.eligibleTags).toEqual(['v1.4.273'])

    expect(rustClassifyUpdateFailure('404 cannot find channel latest-mac.yml')).toEqual({
      missingManifest: true,
      releaseTransition: true,
      assetsPublishing: false,
      benign: true
    })

    expect(
      rustDecideUpdateCheckAction({
        updatesEnabled: true,
        isPackaged: true,
        hasLocalBuild: false,
        hasPinnedBuild: false
      })
    ).toBe('check-feed')

    const payload = Buffer.from('tavro-desktop-release-artifact')
    const digest = createHash('sha512').update(payload).digest('base64')
    const manifest = rustParseUpdateManifest(
      `version: 1.4.273\nfiles:\n  - url: Tavro%20Setup%201.4.273.deb\n    sha512: ${digest}\n`
    )
    expect(manifest.version).toBe('1.4.273')
    expect(manifest.assetNames).toEqual(['Tavro%20Setup%201.4.273.deb'])
    expect(rustResolveExpectedSha512(manifest.files, '/tmp/Tavro Setup 1.4.273.deb', 'deb')).toBe(
      digest
    )

    const dir = mkdtempSync(join(tmpdir(), 'tavro-desktop-sha512-'))
    try {
      const filePath = join(dir, 'Tavro Setup 1.4.273.deb')
      writeFileSync(filePath, payload)
      expect(rustVerifyFileSha512(filePath, digest)).toBe(true)
      expect(
        rustVerifyFileSha512(filePath, createHash('sha512').update('tampered').digest('base64'))
      ).toBe(false)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('throws explicit errors when tavro-rust binary is missing (no silent TS fallback)', () => {
    const missingBinary = '/tmp/nonexistent-tavro-rust-binary-10-1'
    expect(() =>
      rustRectHasVisibleAreaOnAnyDisplay(
        { x: 0, y: 0, width: 800, height: 600 },
        100,
        100,
        [{ x: 0, y: 0, width: 1920, height: 1080 }],
        missingBinary
      )
    ).toThrow(WindowBoundsRustUnavailableError)

    expect(() => rustCompareVersions('1.0.0', '2.0.0', missingBinary)).toThrow(
      UpdaterPolicyRustUnavailableError
    )
  })
})
