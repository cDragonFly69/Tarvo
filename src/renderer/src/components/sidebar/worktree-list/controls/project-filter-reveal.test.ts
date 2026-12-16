import { expect, it } from 'vitest'
import type { VisibleWorkspaceHostIds } from '../../../../../../shared/ui-chrome/ui-chrome-types'
import { indexHiddenProjects } from '../../../../../../shared/project/catalog/hidden-projects'
import { getEmptyProjectPlaceholderRepoIds } from '../../../../../../shared/sidebar-list/catalog/empty-project-placeholder-repos'
import { revealAddedProject } from './project-filter-reveal'

it('keeps earlier selections and reveals an added project before its first workspace loads', () => {
  const repo = {
    id: 'app',
    path: '/app',
    displayName: 'app',
    kind: 'folder' as const,
    addedAt: 1,
    badgeColor: '#737373'
  }
  let filterRepoIds: readonly string[] = ['parent']
  let sidebarBody: 'agents' | 'workspaces' = 'agents'
  let sidebarOpen = false
  let visibleWorkspaceHostIds: VisibleWorkspaceHostIds = ['runtime:other']
  const reveal = () =>
    revealAddedProject(
      {
        filterRepoIds,
        sidebarBody,
        sidebarOpen,
        setSidebarBody: (body) => {
          sidebarBody = body
        },
        setSidebarOpen: (open) => {
          sidebarOpen = open
        },
        visibleWorkspaceHostIds,
        workspaceHostScope: 'all',
        setFilterRepoIds: (ids) => {
          filterRepoIds = ids
        },
        setVisibleWorkspaceHostIds: (ids) => {
          visibleWorkspaceHostIds = ids
        }
      },
      'app',
      'local'
    )
  reveal()
  reveal()
  expect(visibleWorkspaceHostIds).toEqual(['runtime:other', 'local'])
  expect(sidebarBody).toBe('workspaces')
  expect(sidebarOpen).toBe(true)
  expect(filterRepoIds).toEqual(['parent', 'app'])
  expect(
    getEmptyProjectPlaceholderRepoIds({
      groupBy: 'repo',
      repos: [repo],
      worktreesByRepo: {},
      visibleWorktrees: [],
      filterRepoIds,
      hiddenProjects: indexHiddenProjects([repo], 'local')
    })
  ).toEqual(new Set(['app']))
})
