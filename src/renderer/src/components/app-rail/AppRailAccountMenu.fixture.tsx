// The rail's account button and its one flat menu: signed in/out and a long account name.
import React from 'react'
import { defineFixture } from '../../component-fixtures/component-fixture'
import { useHelpMenuController } from '../sidebar/chrome/help-menu-controller'
import type { TavroProfileAuthStatus } from '../../../../shared/tavro-profiles/tavro-profiles'
import { AppRailAccountMenu } from './AppRailAccountMenu'
import { AppRail } from './AppRail'
import { useAppStore } from '@/store'
import { ConfirmationDialogProvider } from '../dismiss/confirmation/confirmation-dialog'
import { APP_RAIL_WIDTH } from './app-rail-layout'

const SIGNED_OUT: TavroProfileAuthStatus = {
  activeProfileId: 'fixture',
  configured: true,
  state: 'local',
  persistence: 'encrypted'
}
const cloudAccount = (displayName: string, email: string): TavroProfileAuthStatus => ({
  ...SIGNED_OUT,
  state: 'connected',
  cloud: { cloudProfileId: 'c1', userId: 'u1', email, displayName, linkedAt: 1 }
})
const ALEX = cloudAccount('Alex Chen', 'alex@example.com')
const AVATAR_ACCOUNT: TavroProfileAuthStatus = {
  ...ALEX,
  cloud: { ...ALEX.cloud!, avatarUrl: 'https://avatars.githubusercontent.com/u/1?v=4' }
}
const LONG = cloudAccount(
  'Alexandra Montgomery-Whitfield',
  'alexandra.montgomery-whitfield@example.com'
)

function RailShell({ height = 600 }: { height?: number }): React.JSX.Element {
  const help = useHelpMenuController()
  return (
    <div className="flex" style={{ height }}>
      <div
        style={{ width: APP_RAIL_WIDTH }}
        className="flex shrink-0 flex-col items-center justify-end border-r border-worktree-sidebar-border bg-worktree-sidebar pb-1"
      >
        <AppRailAccountMenu help={help} settingsActive={false} onOpenSettings={() => {}} tabStop />
      </div>
      <div className="flex-1 bg-background" />
    </div>
  )
}

/** Open the menu the way a keyboard user would. */
function openMenu(frame: HTMLElement): Promise<void> {
  const button = frame.querySelector<HTMLElement>('[data-app-rail-item="account"]')
  button?.focus()
  button?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
  return new Promise((resolve) => setTimeout(resolve, 300))
}

export const signedIn = defineFixture({
  width: 300,
  store: { tavroProfileAuthStatus: ALEX },
  render: () => <RailShell height={120} />
})
export const signedOut = defineFixture({
  width: 300,
  store: { tavroProfileAuthStatus: SIGNED_OUT },
  render: () => <RailShell height={120} />
})

export const signedInOpen = defineFixture({
  width: 300,
  store: { tavroProfileAuthStatus: ALEX },
  render: () => <RailShell />,
  interact: openMenu
})

export const environmentMenu = defineFixture({
  width: 960,
  store: { tavroProfileAuthStatus: ALEX },
  render: () => <RailShell height={760} />,
  interact: async (frame) => {
    await openMenu(frame)
    const item = Array.from(document.querySelectorAll<HTMLElement>('[role="menuitem"]')).find(
      (entry) =>
        entry.textContent?.includes('Environment check') || entry.textContent?.includes('环境检测')
    )
    if (!item) {
      throw new Error('Environment check account menu entry was not rendered')
    }
    item.click()
    await new Promise((resolve) => setTimeout(resolve, 350))
    if (!document.querySelector('[role="dialog"]')) {
      throw new Error('Account menu did not open the environment dialog')
    }
  }
})
export const githubAvatarOpen = defineFixture({
  width: 360,
  store: { tavroProfileAuthStatus: AVATAR_ACCOUNT },
  render: () => <RailShell />,
  interact: openMenu
})

function AvatarChanges(): React.JSX.Element {
  const replaceAvatar = () =>
    useAppStore.setState({
      tavroProfileAuthStatus: {
        ...AVATAR_ACCOUNT,
        cloud: {
          ...AVATAR_ACCOUNT.cloud!,
          avatarUrl: 'https://avatars.githubusercontent.com/u/2?v=4'
        }
      }
    })
  return (
    <div>
      <button onClick={replaceAvatar}>Replace account avatar</button>
      <button onClick={() => useAppStore.setState({ tavroProfileAuthStatus: SIGNED_OUT })}>
        Sign out fixture
      </button>
      <RailShell />
    </div>
  )
}

export const githubAvatarChanges = defineFixture({
  width: 360,
  store: { tavroProfileAuthStatus: AVATAR_ACCOUNT },
  render: () => <AvatarChanges />
})
export const signedOutOpen = defineFixture({
  width: 300,
  store: { tavroProfileAuthStatus: SIGNED_OUT },
  render: () => <RailShell />,
  interact: openMenu
})
export const longNameOpen = defineFixture({
  width: 300,
  store: { tavroProfileAuthStatus: LONG },
  render: () => <RailShell />,
  interact: openMenu
})
/** A short window: the menu scrolls within it instead of running off screen. */
export const shortWindowOpen = defineFixture({
  width: 300,
  store: { tavroProfileAuthStatus: ALEX },
  render: () => <RailShell height={320} />,
  interact: openMenu
})

/** The whole rail: the account button is pinned at the bottom; a short window folds destinations into More. */
function FullRail({ height }: { height: number }): React.JSX.Element {
  return (
    <div className="flex" style={{ height }}>
      {/* The app's left column is a fixed-width flex column; the rail fills its height. */}
      <div style={{ width: APP_RAIL_WIDTH }} className="flex shrink-0 flex-col">
        <AppRail listVisible />
      </div>
      <div className="flex-1 bg-background" />
    </div>
  )
}
export const railTall = defineFixture({
  width: 300,
  store: { tavroProfileAuthStatus: ALEX },
  render: () => <FullRail height={420} />
})
export const railShort = defineFixture({
  width: 300,
  store: { tavroProfileAuthStatus: SIGNED_OUT },
  render: () => <FullRail height={170} />
})

const SettingsPage = React.lazy(() => import('../settings/Settings'))

/** The rail next to the page area, mounting the real Settings page the way the app shell does. */
function RailWithPage(): React.JSX.Element {
  const activeView = useAppStore((s) => s.activeView)
  return (
    <div className="flex" style={{ height: 640 }}>
      <div style={{ width: APP_RAIL_WIDTH }} className="flex shrink-0 flex-col">
        <AppRail listVisible />
      </div>
      <div data-fixture-active-view={activeView} className="flex min-w-0 flex-1 flex-col">
        {activeView === 'settings' ? (
          // The app shell provides the confirmation dialog Settings uses for unsaved changes.
          <ConfirmationDialogProvider>
            <React.Suspense fallback={null}>
              <SettingsPage />
            </React.Suspense>
          </ConfirmationDialogProvider>
        ) : (
          <div className="p-4 text-sm text-muted-foreground">Workspaces</div>
        )}
      </div>
    </div>
  )
}
/** Signed in; Sign out's IPC is stubbed to sign the window out, the only thing faked here. */
export const railWithPage = defineFixture({
  width: 900,
  store: {
    tavroProfileAuthStatus: ALEX,
    signOutCurrentTavroProfile: async () => {
      useAppStore.setState({ tavroProfileAuthStatus: SIGNED_OUT })
      return { status: 'signed-out', auth: SIGNED_OUT, activeProfileId: 'fixture', profiles: [] }
    }
  },
  render: () => <RailWithPage />
})
