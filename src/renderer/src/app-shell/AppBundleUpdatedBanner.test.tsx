// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import SidebarToolbar from '@/components/sidebar/chrome/SidebarToolbar'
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
  useTranslate: () => (_key: string, fallback: string) => fallback,
  useIntlLocale: () => 'en'
}))

vi.mock('@/components/sidebar/chrome/SidebarAccountSwitcher', () => ({
  SidebarAccountSwitcher: () => <div data-testid="account-switcher" />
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
  it('renders nothing when no update is ready, then shows plain-language card on update, relaunches, and dismisses without triggering restart', () => {
    installMockAppApi(false)
    render(<AppBundleUpdatedBanner />)
    expect(screen.queryByRole('status')).toBeNull()

    act(() => appBundle.listener?.())

    const card = screen.getByTestId('restart-notice-card')
    expect(card).toBeTruthy()
    expect(card.textContent).toContain('Update ready')
    expect(card.textContent).toContain('Restart to apply the latest update')
    expect(card.textContent).not.toMatch(/app\.asar|bundle|IPC|Wave/i)

    fireEvent.click(screen.getByRole('button', { name: 'Restart now' }))
    expect(appBundle.restart).toHaveBeenCalledOnce()

    fireEvent.click(screen.getByRole('button', { name: 'Later' }))
    expect(screen.queryByRole('status')).toBeNull()
    expect(appBundle.restart).toHaveBeenCalledOnce()
  })

  it('keeps the card hidden for the rest of the session after clicking Later', async () => {
    installMockAppApi(true)
    const first = render(<AppBundleUpdatedBanner />)
    await act(async () => {})
    expect(screen.getByRole('status')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Later' }))
    expect(screen.queryByRole('status')).toBeNull()
    first.unmount()

    render(<AppBundleUpdatedBanner />)
    await act(async () => {})
    expect(screen.queryByRole('status')).toBeNull()
  })

  it('does not render in TitlebarMainStrip after moving to the bottom-left sidebar card', async () => {
    installMockAppApi(true)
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
    expect(screen.queryByTestId('restart-notice-card')).toBeNull()
    expect(screen.queryByTestId('restart-notice-pill')).toBeNull()
    expect(screen.getByText('RightSidebarToggle')).toBeTruthy()
  })

  it('mounts inside SidebarToolbar above the identity, quota ring, and settings row without displacing them', async () => {
    installMockAppApi(false)
    const { container } = render(
      <TooltipProvider>
        <SidebarToolbar />
      </TooltipProvider>
    )
    await act(async () => {})
    expect(screen.queryByTestId('restart-notice-card')).toBeNull()

    act(() => appBundle.listener?.())

    const layer = container.querySelector('[data-restart-notice-layer]')
    const card = screen.getByTestId('restart-notice-card')
    const statusRow = container.querySelector('[data-sidebar-status-row]')
    const row = container.querySelector('[data-sidebar-settings-row]')
    const identity = container.querySelector('[data-sidebar-tavro-account-button]')
    const switcher = screen.getByTestId('account-switcher')
    const settings = container.querySelector('[data-sidebar-settings-button]')

    expect(layer).not.toBeNull()
    expect(layer?.className).toContain('bottom-full')
    expect(card).toBeTruthy()
    expect(statusRow).not.toBeNull()
    expect(row).not.toBeNull()
    expect(identity).not.toBeNull()
    expect(switcher).toBeTruthy()
    expect(settings).not.toBeNull()
    expect(statusRow?.contains(switcher)).toBe(true)
    expect(identity?.nextElementSibling).toBe(settings)
  })
})
