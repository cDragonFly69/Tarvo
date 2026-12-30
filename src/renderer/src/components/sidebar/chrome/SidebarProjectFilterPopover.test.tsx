// @vitest-environment happy-dom

import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import { setRendererUiLanguage } from '@/i18n/i18n'
import { useAppStore } from '@/store'
import { getDefaultSettings } from '../../../../../shared/tavro-profiles/constants'
import type { Repo } from '../../../../../shared/repository/repo-types'
import SidebarHeader from './SidebarHeader'
import { SidebarProjectFilterButton } from './SidebarProjectFilterPopover'

function makeRepo(id: string, displayName: string, path: string): Repo {
  return {
    id,
    path,
    displayName,
    badgeColor: '',
    addedAt: 1,
    kind: 'git',
    executionHostId: 'local'
  }
}

const alpha = makeRepo('alpha', 'Alpha', '/projects/alpha')
const beta = makeRepo('beta', 'Beta', '/projects/beta')

beforeEach(async () => {
  useAppStore.setState(useAppStore.getInitialState(), true)
  useAppStore.setState({
    settings: getDefaultSettings('/tmp/tavro-project-popover-test'),
    repos: [alpha, beta],
    filterRepoIds: [],
    groupBy: 'repo',
    sortBy: 'recent',
    showSleepingWorkspaces: true,
    visibleWorkspaceHostIds: null,
    workspaceHostScope: 'all',
    sshTargetLabels: new Map()
  })
  await setRendererUiLanguage('en')
})

afterEach(async () => {
  cleanup()
  useAppStore.setState(useAppStore.getInitialState(), true)
  await setRendererUiLanguage('en')
})

async function openProjectPopover(): Promise<HTMLInputElement> {
  fireEvent.click(screen.getByRole('button', { name: 'Filter by project' }))
  return await screen.findByPlaceholderText<HTMLInputElement>('Search projects...')
}

describe('Projects header and popover', () => {
  it('keeps project creation and filtering visible in compact mode', () => {
    const { container } = render(
      <TooltipProvider>
        <SidebarHeader />
      </TooltipProvider>
    )

    const actions = container.querySelector<HTMLElement>('[data-sidebar-header-actions]')
    expect(actions).not.toBeNull()
    expect(actions?.querySelector('[data-sidebar-project-filter]')).not.toBeNull()
    expect(actions?.querySelector('[data-sidebar-add-project]')).not.toBeNull()
    expect(actions?.querySelector('.lucide-sliders-horizontal')).toBeNull()
    expect(screen.queryByRole('button', { name: /workspace options/i })).toBeNull()
    expect(screen.getByRole('button', { name: 'View activity' }).closest('.hidden')).not.toBeNull()
  })

  it('switches to activity and closes the project popover', async () => {
    render(<SidebarProjectFilterButton />)
    await openProjectPopover()
    expect(useAppStore.getState().sidebarBody).toBe('workspaces')

    fireEvent.click(screen.getByRole('button', { name: 'View activity' }))

    expect(useAppStore.getState().sidebarBody).toBe('agents')
    expect(screen.queryByPlaceholderText('Search projects...')).toBeNull()
  })

  it('applies sort and sleeping changes from the projects popover to the store', async () => {
    render(<SidebarProjectFilterButton />)
    await openProjectPopover()

    const sortGroup = screen.getByRole('radiogroup', { name: 'Sort' })
    fireEvent.click(within(sortGroup).getByText('Name'))
    expect(useAppStore.getState().sortBy).toBe('name')

    const hideSleeping = screen.getByRole('switch', { name: 'Hide sleeping' })
    expect(hideSleeping.getAttribute('aria-checked')).toBe('false')
    fireEvent.click(hideSleeping)
    expect(useAppStore.getState().showSleepingWorkspaces).toBe(false)
    expect(screen.getByRole('switch', { name: 'Hide sleeping' }).getAttribute('aria-checked')).toBe(
      'true'
    )
  })

  it('hides the host filter when only the local host is available', async () => {
    render(<SidebarProjectFilterButton />)
    await openProjectPopover()

    expect(screen.queryByRole('group', { name: 'Hosts' })).toBeNull()
  })

  it('shows the host filter with multiple hosts and filters visible hosts', async () => {
    useAppStore.setState({ sshTargetLabels: new Map([['nas', 'NAS']]) })
    render(<SidebarProjectFilterButton />)
    await openProjectPopover()

    const hostGroup = screen.getByRole('group', { name: 'Hosts' })
    const allHosts = within(hostGroup).getByRole('button', { name: 'All hosts' })
    const nas = hostGroup.querySelector<HTMLButtonElement>('[data-project-host-option="ssh:nas"]')
    expect(nas?.textContent).toBe('NAS')
    expect(allHosts.getAttribute('aria-pressed')).toBe('true')
    expect(nas?.getAttribute('aria-pressed')).toBe('true')

    fireEvent.click(nas!)
    expect(useAppStore.getState().visibleWorkspaceHostIds).toEqual(['local'])
    expect(nas?.getAttribute('aria-pressed')).toBe('false')
    expect(allHosts.getAttribute('aria-pressed')).toBe('false')

    fireEvent.click(allHosts)
    expect(useAppStore.getState().visibleWorkspaceHostIds).toBeNull()
  })

  it('keeps project search and selection working inside the popover', async () => {
    render(<SidebarProjectFilterButton />)
    await openProjectPopover()

    expect(screen.getByRole('button', { name: 'Add project' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'All projects' })).toBeTruthy()

    const search = screen.getByPlaceholderText('Search projects...')
    fireEvent.change(search, { target: { value: 'beta' } })
    expect(screen.queryByRole('button', { name: 'Alpha' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Beta' }))
    expect(useAppStore.getState().filterRepoIds).toEqual(['beta'])

    await openProjectPopover()
    fireEvent.click(screen.getByRole('button', { name: 'All projects' }))
    expect(useAppStore.getState().filterRepoIds).toEqual([])
  })
})
