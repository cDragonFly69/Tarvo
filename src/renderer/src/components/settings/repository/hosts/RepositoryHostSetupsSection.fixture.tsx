import { useEffect } from 'react'
import type { ProjectHostSetup } from '../../../../../../shared/project/project-types'
import type { Repo } from '../../../../../../shared/repository/repo-types'
import { useAppStore } from '@/store/index'
import { defineFixture } from '../../../../component-fixtures/component-fixture'
import { RepositoryHostSetupsSection } from './RepositoryHostSetupsSection'

const repo: Repo = {
  id: 'repo-local-1',
  path: '/Users/dev/codeproject/Tavro',
  displayName: 'Tavro',
  badgeColor: '#3b82f6',
  addedAt: 1,
  kind: 'git'
}

const setups: ProjectHostSetup[] = [
  {
    id: 'repo-local-1',
    projectId: 'repo:repo-local-1',
    hostId: 'local',
    repoId: 'repo-local-1',
    path: '/Users/dev/codeproject/Tavro',
    displayName: 'Tavro',
    setupState: 'ready',
    setupMethod: 'imported-existing-folder',
    createdAt: 1,
    updatedAt: 1
  }
]

function HostSetupsFixtureHarness(): React.JSX.Element {
  useEffect(() => {
    const previous = useAppStore.getState()
    useAppStore.setState({
      repos: [repo],
      projectHostSetups: setups,
      projects: [
        {
          id: 'repo:repo-local-1',
          displayName: 'Tavro',
          badgeColor: '#3b82f6',
          sourceRepoIds: [repo.id],
          createdAt: 1,
          updatedAt: 1
        }
      ],
      updateProjectHostSetup: async (args) => ({
        project: {
          id: 'repo:repo-local-1',
          displayName: args.updates.displayName ?? 'Tavro',
          badgeColor: '#3b82f6',
          sourceRepoIds: [repo.id],
          createdAt: 1,
          updatedAt: 2
        },
        setup: {
          ...setups[0],
          ...(args.updates.displayName ? { displayName: args.updates.displayName } : {}),
          ...(args.updates.path ? { path: args.updates.path } : {})
        },
        repo: {
          ...repo,
          ...(args.updates.displayName ? { displayName: args.updates.displayName } : {}),
          ...(args.updates.path ? { path: args.updates.path } : {})
        }
      })
    })
    return () => {
      useAppStore.setState({
        repos: previous.repos,
        projectHostSetups: previous.projectHostSetups,
        projects: previous.projects,
        updateProjectHostSetup: previous.updateProjectHostSetup
      })
    }
  }, [])

  return (
    <RepositoryHostSetupsSection
      repo={repo}
      selectedProjectSetupId={setups[0].id}
      forceVisible
      searchQuery=""
      searchEntries={[]}
    />
  )
}

export const defaultView = defineFixture({
  width: 720,
  render: () => <HostSetupsFixtureHarness />
})

export const editingLocalHost = defineFixture({
  ...defaultView,
  interact: (frame) => {
    ;[...frame.querySelectorAll<HTMLButtonElement>('button')]
      .find(
        (button) => button.textContent?.trim() === 'Edit' || button.textContent?.trim() === '编辑'
      )
      ?.click()
  }
})
