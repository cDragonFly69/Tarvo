// @vitest-environment happy-dom
import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { AppBundleUpdatedBanner } from './AppBundleUpdatedBanner'

const appBundle = vi.hoisted(() => ({
  listener: null as null | (() => void),
  restart: vi.fn(),
  getState: vi.fn(),
  unsubscribe: vi.fn()
}))

vi.mock('@/i18n/use-translate', () => ({
  useTranslate: () => (_key: string, fallback: string) => fallback
}))

afterEach(() => {
  appBundle.listener = null
  appBundle.restart.mockReset()
  appBundle.getState.mockReset()
  appBundle.unsubscribe.mockReset()
})

describe('AppBundleUpdatedBanner', () => {
  it('shows on update, relaunches, and can be dismissed', () => {
    appBundle.getState.mockResolvedValue(false)
    Object.defineProperty(window, 'api', {
      configurable: true,
      value: {
        app: {
          onAppBundleUpdated: (listener: () => void) => {
            appBundle.listener = listener
            return appBundle.unsubscribe
          },
          relaunchForUpdatedBundle: appBundle.restart,
          getAppBundleUpdatedState: appBundle.getState
        }
      }
    })
    render(<AppBundleUpdatedBanner />)
    expect(screen.queryByRole('status')).toBeNull()
    act(() => appBundle.listener?.())
    expect(
      screen.getByText(
        'Tavro app files were updated on disk. Restart to load the new version cleanly.'
      )
    ).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Restart now' }))
    expect(appBundle.restart).toHaveBeenCalledOnce()
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }))
    expect(screen.queryByRole('status')).toBeNull()
  })

  it('shows a persisted update state when mounted after the event', async () => {
    appBundle.getState.mockResolvedValue(true)
    Object.defineProperty(window, 'api', {
      configurable: true,
      value: {
        app: {
          onAppBundleUpdated: () => appBundle.unsubscribe,
          relaunchForUpdatedBundle: appBundle.restart,
          getAppBundleUpdatedState: appBundle.getState
        }
      }
    })
    render(<AppBundleUpdatedBanner />)
    await act(async () => {})
    expect(screen.getByRole('status')).toBeTruthy()
  })
})
