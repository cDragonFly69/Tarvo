// @vitest-environment happy-dom

import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { GitPipelineSnapshot } from '../../../../../../shared/git/pipeline/git-pipeline-types'
import { GitPipelinePopover } from './GitPipelinePopover'
import { gitPipelineDiffCells } from './git-pipeline-diff-bar'

vi.mock('@/i18n/use-translate', () => ({
  useTranslate: () => (key: string, fallback?: string, options?: Record<string, unknown>) => {
    const template = fallback ?? key
    return template.replace(/\{\{(\w+)\}\}/g, (_, name) => String(options?.[name] ?? ''))
  },
  useIntlLocale: () => 'en-US'
}))

function snapshot(): GitPipelineSnapshot {
  return {
    branch: 'tavro-main',
    baseBranch: 'main',
    upstream: 'origin/main',
    remoteName: 'origin',
    lastFetchedAtMs: Date.parse('2026-12-12T00:00:00Z'),
    uncommittedFiles: 2,
    insertions: 24,
    deletions: 6,
    unpushedCommits: 12,
    behindCommits: 27,
    remainingCount: 3,
    localOnlyCount: 12,
    pullRequest: {
      number: 5,
      title: 'Tavro main',
      state: 'merged',
      review: 'approved',
      url: 'https://github.com/example/tavro/pull/5',
      updatedAtMs: Date.parse('2026-12-10T00:00:00Z')
    },
    changes: [
      {
        path: 'docs/AGENTS.md',
        fileName: 'AGENTS.md',
        dirPath: 'docs',
        status: 'M',
        insertions: 24,
        deletions: 0
      },
      {
        path: 'src/app.ts',
        fileName: 'app.ts',
        dirPath: 'src',
        status: 'M',
        insertions: 20,
        deletions: 6
      }
    ],
    commits: [
      {
        sha: 'abc1234def',
        shortSha: 'abc1234',
        subject: 'feat: checkpoint',
        committedAtMs: Date.parse('2026-12-13T00:00:00Z'),
        isLocalOnly: true
      }
    ]
  }
}

function renderPopover(onOpenChange = vi.fn()): HTMLButtonElement {
  const anchor = document.createElement('button')
  anchor.textContent = 'anchor'
  document.body.append(anchor)
  render(
    <div>
      <button type="button">outside</button>
      <GitPipelinePopover
        open
        anchorRef={{ current: anchor }}
        snapshot={snapshot()}
        loading={false}
        error={null}
        onOpenChange={onOpenChange}
        onRefresh={vi.fn()}
        onViewAll={vi.fn()}
        onCommit={vi.fn()}
        onCommitAndPush={vi.fn()}
        onPull={vi.fn()}
        onOpenPullRequest={vi.fn()}
      />
    </div>
  )
  return anchor
}

function textIncludes(element: HTMLElement, value: string): void {
  expect(element.textContent ?? '').toContain(value)
}

describe('git pipeline popover', () => {
  afterEach(() => {
    cleanup()
    document.body.replaceChildren()
  })

  it('shows five nodes, the diff bars, the pull request, and local commits', () => {
    renderPopover()
    const dialog = screen.getByRole('dialog', { name: 'Git branch status' })
    expect(dialog.querySelectorAll('[data-git-pipeline-node]')).toHaveLength(5)
    textIncludes(dialog, 'tavro-main')
    textIncludes(dialog, 'Uncommitted')
    textIncludes(dialog, 'Not pushed')
    textIncludes(dialog, 'To pull')
    textIncludes(dialog, 'PR #5')
    textIncludes(dialog, 'Approved')
    textIncludes(dialog, 'Merged')
    textIncludes(dialog, 'Tavro main')
    textIncludes(dialog, 'feat: checkpoint')
    textIncludes(dialog, 'origin has 27 new commits')
    textIncludes(dialog, '12 above are only on this computer')
    const fileBars = dialog.querySelectorAll('[data-diff-cell]')
    expect(fileBars).toHaveLength(10)
    const firstFile = Array.from(fileBars).slice(0, 5)
    expect(firstFile.every((cell) => cell.getAttribute('data-diff-cell') === 'add')).toBe(true)
    const mixed = Array.from(fileBars).slice(5)
    expect(
      mixed.filter((cell) => cell.getAttribute('data-diff-cell') === 'add').length
    ).toBeGreaterThan(0)
    expect(
      mixed.filter((cell) => cell.getAttribute('data-diff-cell') === 'del').length
    ).toBeGreaterThan(0)
    expect(screen.getByRole('button', { name: 'Close' })).toBeTruthy()
  })

  it('closes from the close button, Escape, and a press outside', () => {
    const onOpenChange = vi.fn()
    renderPopover(onOpenChange)
    fireEvent.click(screen.getByRole('button', { name: 'Close' }))
    fireEvent.keyDown(document, { key: 'Escape' })
    fireEvent.pointerDown(screen.getByRole('button', { name: 'outside' }))
    expect(onOpenChange).toHaveBeenCalledWith(false)
    expect(onOpenChange.mock.calls.length).toBeGreaterThanOrEqual(3)
  })

  it('splits five diff cells between additions and deletions', () => {
    expect(gitPipelineDiffCells(24, 0)).toEqual(['add', 'add', 'add', 'add', 'add'])
    expect(gitPipelineDiffCells(0, 4)).toEqual(['del', 'del', 'del', 'del', 'del'])
    expect(gitPipelineDiffCells(0, 0)).toEqual(['none', 'none', 'none', 'none', 'none'])
    const mixed = gitPipelineDiffCells(20, 6)
    expect(mixed).toHaveLength(5)
    expect(mixed.filter((cell) => cell === 'add').length).toBeGreaterThan(0)
    expect(mixed.filter((cell) => cell === 'del').length).toBeGreaterThan(0)
  })
})
