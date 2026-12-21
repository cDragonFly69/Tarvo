// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, renderHook, screen } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { getRuntimeGitIgnoredPaths } from '@/runtime/source-control/git/runtime-git-status-client'
import { buildIgnoredSet } from '../../../../../../shared/git/status/git-path-decoration'
import type { DirCache, TreeNode } from './file-explorer-types'
import {
  createVisibleFileExplorerRowProjection,
  useFileExplorerVisibleRowProjection
} from './useFileExplorerVisibleRowProjection'
import { FileExplorerHiddenEntriesRow } from '../panel/FileExplorerHiddenEntriesRow'

vi.mock('@/i18n/use-translate', () => ({
  useTranslate: () => (key: string, fallback: string, options?: Record<string, unknown>) => {
    void key
    return fallback.replace(/\{\{(\w+)\}\}/g, (_, token) => String(options?.[token] ?? ''))
  }
}))
vi.mock('@/runtime/source-control/git/runtime-git-status-client', () => ({
  getRuntimeGitIgnoredPaths: vi.fn()
}))
vi.mock('../../source-control/sync/worktree-git-owner-target', () => ({
  getWorktreeGitOwnerTarget: () => ({ kind: 'local' })
}))

const WORKTREE = '/repo'

const ROOT_CHILDREN: TreeNode[] = [
  { name: '.cache', path: '/repo/.cache', relativePath: '.cache', isDirectory: true, depth: 1 },
  { name: '.claude', path: '/repo/.claude', relativePath: '.claude', isDirectory: true, depth: 1 },
  { name: '.github', path: '/repo/.github', relativePath: '.github', isDirectory: true, depth: 1 },
  { name: 'dist', path: '/repo/dist', relativePath: 'dist', isDirectory: true, depth: 1 },
  { name: 'docs', path: '/repo/docs', relativePath: 'docs', isDirectory: true, depth: 1 },
  { name: 'out', path: '/repo/out', relativePath: 'out', isDirectory: true, depth: 1 },
  { name: 'src', path: '/repo/src', relativePath: 'src', isDirectory: true, depth: 1 },
  {
    name: '.gitignore',
    path: '/repo/.gitignore',
    relativePath: '.gitignore',
    isDirectory: false,
    depth: 1
  },
  {
    name: 'package.json',
    path: '/repo/package.json',
    relativePath: 'package.json',
    isDirectory: false,
    depth: 1
  }
]

const DIR_CACHE: Record<string, DirCache> = {
  [WORKTREE]: { children: ROOT_CHILDREN }
}

const INPUT = {
  dirCache: DIR_CACHE,
  expanded: new Set<string>(),
  worktreePath: WORKTREE,
  displayRootPath: WORKTREE
}

const BASE_OPTIONS = {
  ignoredSet: buildIgnoredSet(['dist', 'out']),
  showDotfiles: true,
  showGitIgnoredFiles: true
}

const visibleNames = (
  projection: ReturnType<typeof createVisibleFileExplorerRowProjection>
): string[] => projection.getOrderedPaths().map((path) => path.slice(WORKTREE.length + 1))

afterEach(() => {
  cleanup()
})

describe('right file tree hidden root group', () => {
  it('folds root dotfiles and ignored entries by default through the projection hook', async () => {
    vi.mocked(getRuntimeGitIgnoredPaths).mockResolvedValue(['dist', 'out'])
    const { result } = renderHook(() =>
      useFileExplorerVisibleRowProjection(
        'wt-default',
        WORKTREE,
        DIR_CACHE,
        new Set<string>(),
        true,
        true,
        null,
        null,
        WORKTREE,
        false
      )
    )
    await act(async () => {})

    expect(result.current.expandHiddenEntries).toBe(false)
    expect(result.current.rowProjection.hiddenRootEntryCount).toBe(6)
    expect(result.current.rowProjection.hiddenRootEntriesFolded).toBe(true)
    expect(visibleNames(result.current.rowProjection)).toEqual(['docs', 'src', 'package.json'])
  })

  it('folds root dotfiles and git-ignored entries into the bottom group by default', () => {
    const projection = createVisibleFileExplorerRowProjection(INPUT, {
      ...BASE_OPTIONS,
      foldHiddenRootEntries: true
    })

    expect(visibleNames(projection)).toEqual(['docs', 'src', 'package.json'])
    expect(projection.hiddenRootEntryCount).toBe(6)
    expect(projection.hiddenRootEntriesFolded).toBe(true)
    expect(projection.hasPath('/repo/dist')).toBe(false)
    expect(projection.hasPath('/repo/.gitignore')).toBe(false)
  })

  it('reveals hidden entries inline when the bottom group is expanded or expand-all is on', () => {
    const projection = createVisibleFileExplorerRowProjection(INPUT, {
      ...BASE_OPTIONS,
      foldHiddenRootEntries: false
    })

    expect(visibleNames(projection)).toEqual([
      '.cache',
      '.claude',
      '.github',
      'dist',
      'docs',
      'out',
      'src',
      '.gitignore',
      'package.json'
    ])
    expect(projection.hiddenRootEntryCount).toBe(6)
    expect(projection.hiddenRootEntriesFolded).toBe(false)
  })

  it('expands and collapses the bottom group when its row is clicked', () => {
    function Harness(): React.JSX.Element {
      const [expanded, setExpanded] = useState(false)
      const projection = createVisibleFileExplorerRowProjection(INPUT, {
        ...BASE_OPTIONS,
        foldHiddenRootEntries: !expanded
      })
      return (
        <>
          <ul>
            {visibleNames(projection).map((name) => (
              <li key={name}>{name}</li>
            ))}
          </ul>
          <FileExplorerHiddenEntriesRow
            count={projection.hiddenRootEntryCount}
            expanded={expanded}
            onToggle={() => setExpanded((current) => !current)}
          />
        </>
      )
    }

    render(<Harness />)
    expect(screen.queryByText('.cache')).toBeNull()
    expect(screen.queryByText('dist')).toBeNull()

    const toggle = screen.getByRole('button', { name: 'Hidden files and folders (6)' })
    expect(toggle.getAttribute('aria-expanded')).toBe('false')

    fireEvent.click(toggle)
    expect(screen.getByText('.cache')).not.toBeNull()
    expect(screen.getByText('dist')).not.toBeNull()
    expect(screen.getByText('.gitignore')).not.toBeNull()
    expect(toggle.getAttribute('aria-expanded')).toBe('true')

    fireEvent.click(toggle)
    expect(screen.queryByText('.cache')).toBeNull()
    expect(screen.queryByText('dist')).toBeNull()
  })

  it('still matches folded dotfiles and ignored entries when searching files by name', () => {
    const nameFilter = {
      query: '.git',
      relativePaths: [
        '.gitignore',
        '.github/workflows/ci.yml',
        'dist/out.js',
        'src/index.ts',
        'package.json'
      ]
    }
    const hiddenResult = createVisibleFileExplorerRowProjection(INPUT, {
      ...BASE_OPTIONS,
      foldHiddenRootEntries: true,
      nameFilter
    })

    expect(visibleNames(hiddenResult)).toContain('.gitignore')
    expect(visibleNames(hiddenResult)).toContain('.github')
    expect(hiddenResult.hiddenRootEntryCount).toBe(0)
    expect(hiddenResult.hiddenRootEntriesFolded).toBe(false)

    const ignoredResult = createVisibleFileExplorerRowProjection(INPUT, {
      ...BASE_OPTIONS,
      foldHiddenRootEntries: true,
      nameFilter: { query: 'dist', relativePaths: ['dist/out.js', 'src/index.ts'] }
    })

    expect(visibleNames(ignoredResult)).toContain('dist')
  })
})
