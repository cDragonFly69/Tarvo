// @vitest-environment happy-dom

import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { LOCAL_CHANGELOG_BATCHES } from '@/data/local-changelog'
import { StartupChangelogCard } from './StartupChangelogCard'
import {
  CHANGELOG_POLICY_STORAGE_KEY,
  writeChangelogDisplayPolicy
} from './startup-changelog-policy'
import {
  openStartupChangelogCard,
  resetStartupChangelogSessionForTests
} from './startup-changelog-store'
import {
  readLastSeenAppVersion,
  savePendingPostUpdateNotes,
  writeLastSeenAppVersion
} from './post-update-changelog-storage'

const LOCAL_VERSION = '1.4.217-local.1797824303767.854651f3f545'

function installUpdaterApi(
  options: {
    version?: string | null
    releaseNotes?: Record<string, unknown> | null
  } = {}
) {
  const getVersion = vi
    .fn()
    .mockResolvedValue(options.version === undefined ? LOCAL_VERSION : options.version)
  const getReleaseNotes = vi.fn().mockResolvedValue(options.releaseNotes ?? null)
  Object.assign(window, { api: { updater: { getVersion, getReleaseNotes } } })
  return { getVersion, getReleaseNotes }
}

beforeEach(() => {
  window.localStorage.clear()
  resetStartupChangelogSessionForTests()
})

afterEach(() => {
  cleanup()
  resetStartupChangelogSessionForTests()
  window.localStorage.clear()
})

describe('StartupChangelogCard', () => {
  it('auto-opens once for a new version by default and stays closed after dismiss', async () => {
    const { getVersion, getReleaseNotes } = installUpdaterApi()
    render(<StartupChangelogCard />)

    await waitFor(() =>
      expect(document.querySelector('[data-startup-changelog-card]')).not.toBeNull()
    )
    const card = document.querySelector('[data-startup-changelog-card]')!
    expect(card.getAttribute('role')).toBe('region')
    expect(card.className).toContain('fixed')
    expect(card.className).toContain('bottom-4')
    expect(card.className).toContain('left-4')
    expect(document.querySelector('[role="dialog"]')).toBeNull()
    expect(document.querySelector('[data-slot="dialog-overlay"]')).toBeNull()
    expect(card.textContent).toContain('v1.4.217')
    expect(card.textContent).toContain('2026-12-21')
    expect(card.textContent).not.toContain('854651f')
    expect(card.textContent).not.toMatch(/Wave\s*\d|WAVE\s*\d|BUG-\d+/)
    expect(card.textContent).toContain('新增功能')
    expect(card.textContent).toContain('问题修复')
    expect(card.querySelectorAll('[data-changelog-batch]')).toHaveLength(
      LOCAL_CHANGELOG_BATCHES.length
    )
    expect(card.querySelectorAll('[data-changelog-group="features"]')).toHaveLength(1)
    expect(card.querySelectorAll('[data-changelog-group="fixes"]')).toHaveLength(1)
    const expectedEntries = LOCAL_CHANGELOG_BATCHES.flatMap((batch) =>
      batch.groups.flatMap((group) => group.entries)
    )
    expect(card.querySelectorAll('[data-changelog-entry]')).toHaveLength(expectedEntries.length)
    expect(
      card
        .querySelector('[data-startup-changelog-policy-option="on-update"]')
        ?.getAttribute('aria-pressed')
    ).toBe('true')
    expect(
      card
        .querySelector('[data-startup-changelog-policy-option="always"]')
        ?.getAttribute('aria-pressed')
    ).toBe('false')
    expect(getVersion).toHaveBeenCalled()
    expect(getReleaseNotes).toHaveBeenCalledWith('1.4.217')

    fireEvent.click(document.querySelector('[data-startup-changelog-dismiss]')!)
    expect(document.querySelector('[data-startup-changelog-card]')).toBeNull()
    expect(readLastSeenAppVersion()).toBe(LOCAL_VERSION)

    cleanup()
    resetStartupChangelogSessionForTests()
    render(<StartupChangelogCard />)
    await waitFor(() => expect(getVersion).toHaveBeenCalledTimes(2))
    await act(async () => {})
    expect(document.querySelector('[data-startup-changelog-card]')).toBeNull()
  })

  it('closes on Escape without blocking the rest of the app', async () => {
    installUpdaterApi()
    render(<StartupChangelogCard />)
    await waitFor(() =>
      expect(document.querySelector('[data-startup-changelog-card]')).not.toBeNull()
    )

    fireEvent.keyDown(window, { key: 'Escape' })
    expect(document.querySelector('[data-startup-changelog-card]')).toBeNull()
  })

  it('does not auto-open when policy is off, but can still be opened manually', async () => {
    writeChangelogDisplayPolicy('off')
    installUpdaterApi()
    render(<StartupChangelogCard />)
    await act(async () => {})

    expect(document.querySelector('[data-startup-changelog-card]')).toBeNull()

    act(() => {
      openStartupChangelogCard()
    })
    await waitFor(() =>
      expect(document.querySelector('[data-startup-changelog-card]')).not.toBeNull()
    )
    expect(
      document
        .querySelector('[data-startup-changelog-policy-option="off"]')
        ?.getAttribute('aria-pressed')
    ).toBe('true')
  })

  it('only auto-opens on a newer version when policy is on-update', async () => {
    writeChangelogDisplayPolicy('on-update')
    writeLastSeenAppVersion(LOCAL_VERSION)
    installUpdaterApi()
    render(<StartupChangelogCard />)
    await act(async () => {})

    expect(document.querySelector('[data-startup-changelog-card]')).toBeNull()
    cleanup()
    resetStartupChangelogSessionForTests()

    writeChangelogDisplayPolicy('on-update')
    writeLastSeenAppVersion('1.4.217-local.1797818688563.60af26189dfe')
    render(<StartupChangelogCard />)
    await waitFor(() =>
      expect(document.querySelector('[data-startup-changelog-card]')).not.toBeNull()
    )
  })

  it('persists policy switches from the footer segmented control', async () => {
    installUpdaterApi()
    render(<StartupChangelogCard />)
    await waitFor(() =>
      expect(document.querySelector('[data-startup-changelog-card]')).not.toBeNull()
    )

    fireEvent.click(document.querySelector('[data-startup-changelog-policy-option="always"]')!)
    expect(window.localStorage.getItem(CHANGELOG_POLICY_STORAGE_KEY)).toBe('always')
    expect(
      document
        .querySelector('[data-startup-changelog-policy-option="always"]')
        ?.getAttribute('aria-pressed')
    ).toBe('true')
    expect(
      document
        .querySelector('[data-startup-changelog-policy-option="on-update"]')
        ?.getAttribute('aria-pressed')
    ).toBe('false')

    fireEvent.click(document.querySelector('[data-startup-changelog-policy-option="off"]')!)
    expect(window.localStorage.getItem(CHANGELOG_POLICY_STORAGE_KEY)).toBe('off')
  })

  it('shows remote release notes above the built-in batches when available', async () => {
    installUpdaterApi({
      releaseNotes: {
        title: 'Tavro v1.4.217',
        description: '- **DeepSeek** 状态栏修复\n- 代理登录保护',
        releaseNotesUrl: 'https://github.com/example/releases/tag/v1.4.217'
      }
    })
    render(<StartupChangelogCard />)
    await waitFor(() =>
      expect(document.querySelector('[data-changelog-source="remote"]')).not.toBeNull()
    )
    const batches = Array.from(document.querySelectorAll('[data-changelog-batch]'))
    expect(batches[0]?.getAttribute('data-changelog-batch')).toBe('remote:1.4.217')
    expect(batches[0]?.textContent).toContain('Tavro v1.4.217')
    expect(batches[0]?.textContent).toContain('DeepSeek')
    expect(batches[1]?.getAttribute('data-changelog-batch')).toBe('release-1.4.217')
  })

  it('uses pending post-update notes when the release API is offline', async () => {
    savePendingPostUpdateNotes({
      version: LOCAL_VERSION,
      title: '待显示更新',
      description: '- **离线说明** 来自更新器缓存'
    })
    installUpdaterApi({ releaseNotes: null })
    render(<StartupChangelogCard />)
    await waitFor(() =>
      expect(document.querySelector('[data-changelog-source="remote"]')).not.toBeNull()
    )
    expect(document.querySelector('[data-changelog-source="remote"]')?.textContent).toContain(
      '离线说明'
    )
  })
})
