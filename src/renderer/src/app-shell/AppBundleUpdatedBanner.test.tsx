// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import {
  AppBundleUpdatedBanner,
  resetAppBundleUpdatedDismissedForTest
} from './AppBundleUpdatedBanner'
import { TitlebarMainStrip } from './chrome/TitlebarMainStrip'

const appBundle = vi.hoisted(() => ({
  listener: null as null | (() => void),
  restart: vi.fn(),
  getState: vi.fn(),
  unsubscribe: vi.fn()
}))

vi.mock('@/i18n/use-translate', () => ({
  useTranslate: () => (_key: string, fallback: string) => fallback
}))

vi.mock('./chrome/RightSidebarToggle', () => ({
  RightSidebarToggle: () => <button type="button">RightSidebarToggle</button>
}))

vi.mock('../../components/activity/ActivityTitlebarControls', () => ({
  ActivityTitlebarControls: () => <div data-testid="activity-controls" />
}))

function installMockAppApi(initialUpdated = false): void {
  appBundle.getState.mockResolvedValue(initialUpdated)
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
}

afterEach(() => {
  cleanup()
  resetAppBundleUpdatedDismissedForTest()
  appBundle.listener = null
  appBundle.restart.mockReset()
  appBundle.getState.mockReset()
  appBundle.unsubscribe.mockReset()
})

describe('AppBundleUpdatedBanner', () => {
  it('renders nothing when no update is ready, then shows plain-language pill on update, relaunches, and dismisses without triggering restart', () => {
    installMockAppApi(false)
    render(
      <TooltipProvider>
        <AppBundleUpdatedBanner />
      </TooltipProvider>
    )
    expect(screen.queryByRole('status')).toBeNull()

    act(() => appBundle.listener?.())

    const pill = screen.getByTestId('restart-notice-pill')
    expect(pill).toBeTruthy()
    expect(pill.textContent).toContain('Restart to update')
    expect(pill.textContent).not.toMatch(/app\.asar|bundle|IPC|Wave/i)

    fireEvent.click(screen.getByRole('button', { name: 'Restart to update' }))
    expect(appBundle.restart).toHaveBeenCalledOnce()

    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }))
    expect(screen.queryByRole('status')).toBeNull()
    expect(appBundle.restart).toHaveBeenCalledOnce()
  })

  it('keeps the pill hidden for the rest of the session after dismiss', async () => {
    installMockAppApi(true)
    const first = render(
      <TooltipProvider>
        <AppBundleUpdatedBanner />
      </TooltipProvider>
    )
    await act(async () => {})
    expect(screen.getByRole('status')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }))
    expect(screen.queryByRole('status')).toBeNull()
    first.unmount()

    render(
      <TooltipProvider>
        <AppBundleUpdatedBanner />
      </TooltipProvider>
    )
    await act(async () => {})
    expect(screen.queryByRole('status')).toBeNull()
  })

  it('mounts the compact pill inside TitlebarMainStrip right-side actions without taking space when idle', async () => {
    installMockAppApi(false)
    const layout = {
      activeView: 'terminal',
      workspaceChromeActive: true,
      creationLayoutActive: false,
      showTitlebarExpandButton: false,
      activeTabCanExpand: false,
      showRightSidebarControls: true,
      rightSidebarOpen: false
    } as never

    render(
      <TooltipProvider>
        <div className="titlebar">
          <TitlebarMainStrip layout={layout} />
        </div>
      </TooltipProvider>
    )
    await act(async () => {})
    expect(screen.queryByTestId('restart-notice-pill')).toBeNull()

    act(() => appBundle.listener?.())
    expect(screen.getByTestId('restart-notice-pill')).toBeTruthy()
    expect(screen.getByText('RightSidebarToggle')).toBeTruthy()
  })
})
