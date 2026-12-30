// @vitest-environment happy-dom

import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import { setRendererUiLanguage } from '@/i18n/i18n'
import { useAppStore } from '@/store'
import { SettingsHomeTop } from './SettingsHomeTop'

function installUpdaterApi() {
  const check = vi.fn().mockResolvedValue(undefined)
  Object.assign(window, {
    api: {
      preflight: {},
      updater: {
        getVersion: vi.fn().mockResolvedValue('1.5.0'),
        check,
        download: vi.fn().mockResolvedValue(undefined),
        quitAndInstall: vi.fn().mockResolvedValue(undefined)
      }
    }
  })
  return { check }
}

function countOccurrences(text: string, needle: string): number {
  return text.split(needle).length - 1
}

beforeEach(() => {
  installUpdaterApi()
  useAppStore.setState({
    tavroProfileAuthStatus: {
      activeProfileId: 'local-default',
      configured: true,
      state: 'local',
      persistence: 'none'
    },
    fetchTavroProfileAuthStatus: vi.fn().mockResolvedValue(undefined),
    forceCheckAgentCliUpdates: vi.fn().mockResolvedValue(undefined)
  } as never)
})

afterEach(async () => {
  cleanup()
  await setRendererUiLanguage('en')
  useAppStore.setState(useAppStore.getInitialState(), true)
})

describe('SettingsHomeTop update center', () => {
  it('opens the update center inline on the page without a modal overlay or duplicate title', async () => {
    const { check } = installUpdaterApi()
    const forceCheckAgentCliUpdates = vi.fn().mockResolvedValue(undefined)
    useAppStore.setState({ forceCheckAgentCliUpdates } as never)
    const { container } = render(
      <TooltipProvider>
        <SettingsHomeTop />
      </TooltipProvider>
    )
    const entry = Array.from(
      container.querySelectorAll<HTMLButtonElement>('[data-settings-row]')
    ).find((row) => row.textContent?.includes('Downloads & updates'))
    expect(entry).toBeDefined()

    await act(async () => {
      fireEvent.click(entry!)
    })
    await waitFor(() =>
      expect(
        document.querySelector('[data-settings-update-center-card] [data-agent-cli-update-center]')
      ).not.toBeNull()
    )
    expect(document.querySelector('[role="dialog"]')).toBeNull()
    expect(document.querySelector('[data-slot="dialog-content"]')).toBeNull()
    expect(document.querySelector('[data-slot="dialog-overlay"]')).toBeNull()
    const center = document.querySelector('[data-agent-cli-update-center]')!
    expect(countOccurrences(center.textContent ?? '', '更新中心')).toBe(1)
    expect(check).toHaveBeenCalledWith({})
    expect(forceCheckAgentCliUpdates).toHaveBeenCalledWith({ kind: 'local' })

    await act(async () => {
      fireEvent.click(entry!)
    })
    expect(document.querySelector('[data-settings-update-center-card]')).toBeNull()
  })

  it('keeps the General quick actions free of the account card and main-view actions', () => {
    const { container } = render(
      <TooltipProvider>
        <SettingsHomeTop />
      </TooltipProvider>
    )
    expect(container.querySelector('[data-settings-home-account]')).toBeNull()
    const rows = Array.from(
      container.querySelectorAll<HTMLButtonElement>('[data-settings-row]')
    ).map((row) => row.textContent ?? '')
    expect(rows.some((text) => text.includes('Plugins & extensions'))).toBe(true)
    expect(rows.some((text) => text.includes('Downloads & updates'))).toBe(true)
    expect(rows.some((text) => text.includes('Privacy & local diagnostics'))).toBe(true)
    expect(rows.some((text) => text.includes('Workspace board'))).toBe(false)
    expect(rows.some((text) => text.includes('Reveal current workspace'))).toBe(false)
    expect(container.textContent ?? '').not.toContain('Tavro account sign-in')
  })

  it('mirrors the pending update dot on Downloads & updates and shows the restart bar when a bundle awaits restart', async () => {
    let notifyUpdated: (() => void) | null = null
    Object.assign(window, {
      api: {
        ...window.api,
        app: {
          onAppBundleUpdated: (cb: () => void) => {
            notifyUpdated = cb
            return () => {
              notifyUpdated = null
            }
          },
          getAppBundleUpdatedState: async () => false,
          relaunchForUpdatedBundle: vi.fn().mockResolvedValue(undefined)
        }
      }
    })

    const { container } = render(
      <TooltipProvider>
        <SettingsHomeTop />
      </TooltipProvider>
    )
    expect(container.querySelector('[data-settings-updates-row-dot]')).toBeNull()
    expect(container.querySelector('[data-settings-bundle-restart-row]')).toBeNull()

    await act(async () => {
      notifyUpdated?.()
    })

    expect(container.querySelector('[data-settings-updates-row-dot]')).not.toBeNull()
    expect(container.querySelector('[data-settings-bundle-restart-row]')).not.toBeNull()

    // Also mirrors auto-updater available updates without a local bundle replacement.
    cleanup()
    useAppStore.setState({
      updateStatus: { state: 'available', version: '2.4.0', changelog: null }
    })
    const availableView = render(
      <TooltipProvider>
        <SettingsHomeTop />
      </TooltipProvider>
    )
    expect(availableView.container.querySelector('[data-settings-updates-row-dot]')).not.toBeNull()
    expect(availableView.container.textContent).toContain('v2.4.0')
  })
})
