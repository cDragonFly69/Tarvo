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

const LOCAL_VERSION = '1.4.265-local.1798635508184.afa31fbdb72e'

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

describe('StartupChangelogCard (Kettu-style release notes flow)', () => {
  it('shows a quiet post-update pill on a new version, opens the centered dialog on click, and persists dismiss', async () => {
    const { getVersion, getReleaseNotes } = installUpdaterApi()
    render(<StartupChangelogCard />)

    await waitFor(() =>
      expect(document.querySelector('[data-post-update-notice-pill]')).not.toBeNull()
    )
    // Never auto-pop a giant floating card or blocking dialog on cold start.
    expect(document.querySelector('[data-startup-changelog-dialog]')).toBeNull()
    const pill = document.querySelector('[data-post-update-notice-pill]')!
    expect(pill.textContent).toContain('v1.4.265')
    expect(getVersion).toHaveBeenCalled()
    expect(getReleaseNotes).toHaveBeenCalledWith('1.4.265')

    fireEvent.click(document.querySelector('[data-post-update-open-notes]')!)
    await waitFor(() =>
      expect(document.querySelector('[data-startup-changelog-dialog]')).not.toBeNull()
    )
    expect(document.querySelector('[data-post-update-notice-pill]')).toBeNull()

    const dialog = document.querySelector('[data-startup-changelog-dialog]')!
    expect(dialog.textContent).toContain('v1.4.265')
    expect(dialog.textContent).toContain(LOCAL_CHANGELOG_BATCHES[0]!.date)
    expect(dialog.textContent).not.toContain('afa31fb')
    expect(dialog.querySelectorAll('[data-changelog-entry]').length).toBeGreaterThan(0)
    expect(dialog.querySelectorAll('[data-release-notes-version-tab]').length).toBeGreaterThan(1)

    fireEvent.click(document.querySelector('[data-startup-changelog-dismiss]')!)
    await waitFor(() =>
      expect(document.querySelector('[data-startup-changelog-dialog]')).toBeNull()
    )
    expect(readLastSeenAppVersion()).toBe(LOCAL_VERSION)

    cleanup()
    resetStartupChangelogSessionForTests()
    render(<StartupChangelogCard />)
    await waitFor(() => expect(getVersion).toHaveBeenCalledTimes(2))
    await act(async () => {})
    expect(document.querySelector('[data-post-update-notice-pill]')).toBeNull()
    expect(document.querySelector('[data-startup-changelog-dialog]')).toBeNull()
  })

  it('dismisses the quiet pill directly and marks the version seen', async () => {
    installUpdaterApi()
    render(<StartupChangelogCard />)
    await waitFor(() =>
      expect(document.querySelector('[data-post-update-notice-pill]')).not.toBeNull()
    )

    fireEvent.click(document.querySelector('[data-post-update-dismiss]')!)
    expect(document.querySelector('[data-post-update-notice-pill]')).toBeNull()
    expect(readLastSeenAppVersion()).toBe(LOCAL_VERSION)
  })

  it('does not show the pill when policy is off, and manual open shows the centered dialog directly', async () => {
    writeChangelogDisplayPolicy('off')
    installUpdaterApi()
    render(<StartupChangelogCard />)
    await act(async () => {})

    expect(document.querySelector('[data-post-update-notice-pill]')).toBeNull()
    expect(document.querySelector('[data-startup-changelog-dialog]')).toBeNull()

    act(() => {
      openStartupChangelogCard()
    })
    await waitFor(() =>
      expect(document.querySelector('[data-startup-changelog-dialog]')).not.toBeNull()
    )
    expect(
      document
        .querySelector('[data-startup-changelog-policy-option="off"]')
        ?.getAttribute('aria-pressed')
    ).toBe('true')
  })

  it('switches between release version tabs and persists display policy changes', async () => {
    installUpdaterApi()
    render(<StartupChangelogCard />)
    act(() => {
      openStartupChangelogCard()
    })
    await waitFor(() =>
      expect(document.querySelector('[data-startup-changelog-dialog]')).not.toBeNull()
    )

    const secondTab = document.querySelectorAll<HTMLButtonElement>(
      '[data-release-notes-version-tab]'
    )[1]!
    fireEvent.click(secondTab)
    expect(secondTab.getAttribute('aria-selected')).toBe('true')
    expect(
      document.querySelector('[data-changelog-batch]')?.getAttribute('data-changelog-batch')
    ).toBe(LOCAL_CHANGELOG_BATCHES[1]!.id)

    fireEvent.click(document.querySelector('[data-startup-changelog-policy-option="always"]')!)
    expect(window.localStorage.getItem(CHANGELOG_POLICY_STORAGE_KEY)).toBe('always')

    fireEvent.click(document.querySelector('[data-startup-changelog-policy-option="off"]')!)
    expect(window.localStorage.getItem(CHANGELOG_POLICY_STORAGE_KEY)).toBe('off')
  })

  it('leads with remote or pending offline release notes when available', async () => {
    savePendingPostUpdateNotes({
      version: LOCAL_VERSION,
      title: 'Tavro v1.4.265',
      description: '- **DeepSeek** 状态栏修复\n- **用量** 新增账号与 API 渠道筛选'
    })
    installUpdaterApi({ releaseNotes: null })
    render(<StartupChangelogCard />)
    act(() => {
      openStartupChangelogCard()
    })
    await waitFor(() =>
      expect(document.querySelector('[data-changelog-source="remote"]')).not.toBeNull()
    )
    expect(document.querySelector('[data-changelog-source="remote"]')?.textContent).toContain(
      'DeepSeek'
    )
    expect(document.querySelector('[data-changelog-source="remote"]')?.textContent).toContain(
      '用量'
    )
  })

  it('only auto-shows the quiet pill on a newer version when policy is on-update', async () => {
    writeChangelogDisplayPolicy('on-update')
    writeLastSeenAppVersion(LOCAL_VERSION)
    installUpdaterApi()
    render(<StartupChangelogCard />)
    await act(async () => {})
    expect(document.querySelector('[data-post-update-notice-pill]')).toBeNull()

    cleanup()
    resetStartupChangelogSessionForTests()
    writeChangelogDisplayPolicy('on-update')
    writeLastSeenAppVersion('1.4.264-local.1798600000000.60af26189dfe')
    render(<StartupChangelogCard />)
    await waitFor(() =>
      expect(document.querySelector('[data-post-update-notice-pill]')).not.toBeNull()
    )
  })
})
