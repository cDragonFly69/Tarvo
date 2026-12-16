import { expect, it } from 'vitest'
import { selectCodeFolderWorktree } from './code-folder-worktree'

it('selects only the local folder root, never a sibling session, ancestor or archived copy', () => {
  const root = {
    path: '/project/application',
    hostId: 'local',
    isArchived: false,
    isMainWorktree: true
  } as const
  const others = [
    { ...root, path: '/project' },
    { ...root, path: '/project/app' },
    { ...root, hostId: 'runtime:other' as const },
    { ...root, isArchived: true },
    { ...root, isMainWorktree: false }
  ]
  expect(selectCodeFolderWorktree(others, root.path, true)).toBeUndefined()
  expect(selectCodeFolderWorktree([...others, root], '/project/application/', true)).toBe(root)
  expect(selectCodeFolderWorktree(others, root.path, false)).toBe(others[4])
})
