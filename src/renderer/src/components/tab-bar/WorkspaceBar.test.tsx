// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, within, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, it, expect, vi } from 'vitest'
import { useAppStore } from '@/store'
import { getDefaultSettings } from '../../../../shared/tavro-profiles/constants'
import { TooltipProvider } from '../ui/tooltip'
import { TopBarStyleSetting } from '../settings/appearance/TopBarStyleSetting'
import { getTopBarStyleEntry } from '../settings/appearance/appearance-sidebar-search'
import { getAppearancePaneSearchEntries } from '../settings/appearance/appearance-search'
import { matchesSettingsSearch } from '../settings/search/settings-search'
import { workspace } from './WorkspaceBar.fixture'
import { installWebPreloadApi } from '@/web/web-preload-api'
import { I18nProvider } from '@/i18n/I18nProvider'

const initial = useAppStore.getState()
const openPath = vi.fn(async () => {})
beforeEach(() => {
  installWebPreloadApi()
  Reflect.deleteProperty(window, '__TAVRO_WEB_CLIENT__')
  window.api.shell.openPath = openPath
  Reflect.set(window.api, 'ccSwitch', {
    officialModels: async () => ({ models: [], error: null, nextCheckAt: 0 })
  })
  useAppStore.setState({ ...workspace.store, settings: getDefaultSettings('/home/fixture') })
  workspace.setup?.()
})
afterEach(() => {
  cleanup()
  useAppStore.setState(initial, true)
  vi.restoreAllMocks()
})
function mount() {
  return render(
    <I18nProvider>
      <TooltipProvider>{workspace.render()}</TooltipProvider>
    </I18nProvider>
  )
}

it('indexes the top bar and both styles in appearance search', () => {
  const entry = getTopBarStyleEntry()
  expect(getAppearancePaneSearchEntries()).toContain(entry)
  for (const query of ['Top bar', 'Tab strip', 'Compact', 'tabs']) {
    expect(matchesSettingsSearch(query, entry)).toBe(true)
  }
})

it('switches and closes a group tab and hands off to the create menu', async () => {
  const create = vi
    .spyOn(useAppStore.getState(), 'openNewTerminalTabInActiveWorkspace')
    .mockResolvedValue(undefined)
  mount()
  fireEvent.click(screen.getAllByTitle('Switch tabs')[0])
  const dialog = await screen.findByRole('dialog')
  fireEvent.click(within(dialog).getByText('Search across workspaces'))
  await waitFor(() =>
    expect(screen.getAllByTitle('Switch tabs')[0].textContent).toContain('Search across workspaces')
  )
  fireEvent.click(screen.getAllByTitle('Switch tabs')[0])
  fireEvent.click((await screen.findAllByLabelText('Close tab'))[5])
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  fireEvent.click(screen.getAllByTitle('Switch tabs')[0])
  await waitFor(() => expect(screen.getAllByLabelText('Close tab')).toHaveLength(5))
  fireEvent.click(await screen.findByText('New chat or tab'))
  const menu = await screen.findByRole('menu')
  fireEvent.click(within(menu).getByLabelText('New Terminal'))
  expect(create).toHaveBeenCalledWith('g')
})
it('opens the local folder, shortcuts and the right sidebar', async () => {
  mount()
  const more = async (row: string): Promise<void> => {
    fireEvent.keyDown(screen.getByLabelText('More'), { key: 'Enter' })
    fireEvent.click(within(await screen.findByRole('menu')).getByText(row))
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull())
  }
  await more('Open workspace folder')
  expect(openPath).toHaveBeenCalledWith('/repos/atlas', 'local')
  fireEvent.click(screen.getByLabelText('Toggle right sidebar'))
  expect(useAppStore.getState().rightSidebarOpen).toBe(true)
  await more('Keyboard shortcuts')
  expect(useAppStore.getState().settingsNavigationTarget?.pane).toBe('shortcuts')
  expect(useAppStore.getState().activeView).toBe('settings')
})
it('switches appearance in both directions without losing tabs', async () => {
  mount()
  const settings = useAppStore.getState().settings!
  const updateSettings = vi.fn((updates: Partial<typeof settings>) =>
    useAppStore.setState({ settings: { ...settings, ...updates } })
  )
  function Setting() {
    const current = useAppStore((s) => s.settings)
    return current ? (
      <TopBarStyleSetting settings={current} updateSettings={updateSettings} />
    ) : null
  }
  render(
    <I18nProvider>
      <TooltipProvider>
        <Setting />
      </TooltipProvider>
    </I18nProvider>
  )
  fireEvent.click(screen.getByText('Tab strip'))
  expect(screen.queryByLabelText('More')).toBeNull()
  expect(document.querySelector('[data-status-bar-clock]')).toBeNull()
  expect(document.querySelector('[data-tab-strip-quick-commands]')).not.toBeNull()
  fireEvent.click(screen.getByText('Compact (default)'))
  expect(screen.getByLabelText('More')).toBeTruthy()
  expect(document.querySelectorAll('[data-status-bar-clock]')).toHaveLength(1)
})
it.each([true, false])(
  'dispatches the four actions on a workspace row (%s) or session',
  async (single) => {
    const state = useAppStore.getState()
    const draft = vi.spyOn(state, 'beginPendingWorktreeCreation').mockImplementation(() => {})
    const pin = vi.spyOn(state, 'setWorktreesPinnedAndReveal').mockImplementation(() => {})
    const modal = vi.spyOn(state, 'openModal').mockImplementation(() => {})
    const { container } = mount()
    const rows = container.querySelectorAll<HTMLElement>('[data-workspace-agent-row]')
    const row = within(rows[single ? rows.length - 1 : 0])
    const branch = row.getByLabelText('Create a child branch workspace')
    expect(branch.querySelector('svg')?.classList.contains('text-callout-important')).toBe(true)
    fireEvent.click(branch)
    expect(draft).toHaveBeenCalledWith(
      expect.objectContaining({
        codeMode: 'new-child-workspace',
        request: expect.objectContaining({
          parentWorktreeId: single ? 'repo-1::/repos/release' : 'repo-1::/repos/atlas'
        })
      })
    )
    const more = row.getByLabelText('More actions')
    fireEvent.click(more)
    const menu = await screen.findByRole('menu')
    expect(within(menu).getByText('Add collaborator to workspace')).toBeTruthy()
    expect(within(menu).queryByText('Rename workspace')).toBeNull()
    fireEvent.click(more)
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull())
    fireEvent.click(more)
    await screen.findByRole('menu')
    fireEvent.click(row.getByLabelText('Pin'))
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull())
    expect(pin).toHaveBeenCalledOnce()
    fireEvent.click(row.getByLabelText(single ? 'Remove workspace…' : 'Close session'))
    if (single) {
      expect(modal).toHaveBeenCalledWith(
        'delete-worktree',
        expect.objectContaining({ worktreeId: 'repo-1::/repos/release' })
      )
    } else {
      expect(modal).not.toHaveBeenCalled()
      await waitFor(() =>
        expect(container.querySelectorAll('[data-workspace-agent-row]')).toHaveLength(6)
      )
    }
  }
)
