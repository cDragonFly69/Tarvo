// @vitest-environment happy-dom

import { beforeEach, describe, expect, it } from 'vitest'
import {
  CHANGELOG_POLICY_STORAGE_KEY,
  DEFAULT_CHANGELOG_DISPLAY_POLICY,
  readChangelogDisplayPolicy,
  shouldAutoPresentStartupChangelog,
  writeChangelogDisplayPolicy
} from './startup-changelog-policy'

beforeEach(() => {
  window.localStorage.clear()
})

describe('startup changelog display policy storage', () => {
  it('defaults to on-update when nothing is stored and round-trips all three states', () => {
    expect(DEFAULT_CHANGELOG_DISPLAY_POLICY).toBe('on-update')
    expect(readChangelogDisplayPolicy()).toBe('on-update')
    for (const policy of ['always', 'off', 'on-update'] as const) {
      writeChangelogDisplayPolicy(policy)
      expect(window.localStorage.getItem(CHANGELOG_POLICY_STORAGE_KEY)).toBe(policy)
      expect(readChangelogDisplayPolicy()).toBe(policy)
    }
  })

  it('falls back to on-update when stored data is invalid', () => {
    window.localStorage.setItem(CHANGELOG_POLICY_STORAGE_KEY, 'sometimes')
    expect(readChangelogDisplayPolicy()).toBe('on-update')
  })
})

describe('shouldAutoPresentStartupChangelog', () => {
  it('shows every launch when policy is always', () => {
    expect(
      shouldAutoPresentStartupChangelog({
        policy: 'always',
        currentVersion: '1.4.217',
        lastSeenVersion: '1.4.217',
        hasPendingNotes: false
      })
    ).toBe(true)
  })

  it('never auto-shows when policy is off', () => {
    expect(
      shouldAutoPresentStartupChangelog({
        policy: 'off',
        currentVersion: '1.4.217',
        lastSeenVersion: '1.4.216',
        hasPendingNotes: true
      })
    ).toBe(false)
  })

  it('shows once on a new version and never repeats for the same version when policy is on-update', () => {
    expect(
      shouldAutoPresentStartupChangelog({
        policy: 'on-update',
        currentVersion: '1.4.217',
        lastSeenVersion: '1.4.217',
        hasPendingNotes: false
      })
    ).toBe(false)
    expect(
      shouldAutoPresentStartupChangelog({
        policy: 'on-update',
        currentVersion: '1.4.217',
        lastSeenVersion: '1.4.216',
        hasPendingNotes: false
      })
    ).toBe(true)
    expect(
      shouldAutoPresentStartupChangelog({
        policy: 'on-update',
        currentVersion: '1.4.217',
        lastSeenVersion: null,
        hasPendingNotes: false
      })
    ).toBe(true)
    expect(
      shouldAutoPresentStartupChangelog({
        policy: 'on-update',
        currentVersion: '1.4.217',
        lastSeenVersion: '1.4.217',
        hasPendingNotes: true
      })
    ).toBe(true)
  })

  it('treats a changed local build for the same base version as an update', () => {
    expect(
      shouldAutoPresentStartupChangelog({
        policy: 'on-update',
        currentVersion: '1.4.217-local.1797824303767.854651f3f545',
        lastSeenVersion: '1.4.217-local.1797818688563.60af26189dfe',
        hasPendingNotes: false
      })
    ).toBe(true)
    expect(
      shouldAutoPresentStartupChangelog({
        policy: 'on-update',
        currentVersion: '1.4.217-local.1797824303767.854651f3f545',
        lastSeenVersion: '1.4.217-local.1797824303767.854651f3f545',
        hasPendingNotes: false
      })
    ).toBe(false)
  })

  it('skips missing or web versions', () => {
    expect(
      shouldAutoPresentStartupChangelog({
        policy: 'always',
        currentVersion: 'web',
        lastSeenVersion: null,
        hasPendingNotes: false
      })
    ).toBe(false)
    expect(
      shouldAutoPresentStartupChangelog({
        policy: 'always',
        currentVersion: null,
        lastSeenVersion: null,
        hasPendingNotes: false
      })
    ).toBe(false)
  })
})
