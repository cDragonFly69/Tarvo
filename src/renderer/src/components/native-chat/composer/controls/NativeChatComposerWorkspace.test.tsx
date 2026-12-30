// @vitest-environment happy-dom

import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import type { NativeChatContextUsageSummary } from '../../../../../../shared/native-chat/native-chat-context-usage-summary'

const workspace = vi.hoisted(() => ({
  value: {
    worktreeId: 'worktree-1',
    repoId: 'repo-1',
    hostId: 'ssh:build-mac',
    machine: 'Build Mac',
    kind: 'worktree' as 'folder' | 'main' | 'worktree',
    path: '/srv/Tavro',
    branch: 'main',
    head: 'abcdef1234567890'
  }
}))

vi.mock('./native-chat-composer-workspace', () => ({
  createNativeChatComposerWorkspaceSelector: () => () => workspace.value
}))

vi.mock('../../slack-mirror/NativeChatSlackMirrorItem', () => ({
  NativeChatSlackMirrorItem: () => null
}))

vi.mock('../../antigravity-auth/NativeChatAntigravityAuthChip', () => ({
  NativeChatAntigravityAuthChip: () => null
}))

import {
  NativeChatComposerContextUsageFooter,
  NativeChatComposerWorkspace
} from './NativeChatComposerWorkspace'

const contextUsage: NativeChatContextUsageSummary = {
  usedTokens: 98_000,
  windowTokens: 258_400,
  percentage: 38,
  estimated: false,
  rows: []
}

const writeClipboardText = vi.fn()

beforeEach(() => {
  writeClipboardText.mockReset().mockResolvedValue(undefined)
  Object.assign(window, { api: { ui: { writeClipboardText } } })
})

afterEach(() => {
  cleanup()
  workspace.value = {
    worktreeId: 'worktree-1',
    repoId: 'repo-1',
    hostId: 'ssh:build-mac',
    machine: 'Build Mac',
    kind: 'worktree',
    path: '/srv/Tavro',
    branch: 'main',
    head: 'abcdef1234567890'
  }
})

function renderWorkspace() {
  return render(
    <TooltipProvider delayDuration={0}>
      <NativeChatComposerWorkspace
        terminalTabId="tab-1"
        contextUsage={contextUsage}
        structuredTransport={{
          worktreeId: 'worktree-1',
          runtimeEnvironmentId: null
        }}
      />
    </TooltipProvider>
  )
}

describe('NativeChatComposerWorkspace micro-metrics row', () => {
  it('keeps the full local machine name in the footer hover title instead of a visible label', () => {
    workspace.value = {
      worktreeId: 'worktree-1',
      repoId: 'repo-1',
      hostId: 'local',
      machine: 'DragonFly的MacBook Pro',
      kind: 'main',
      path: '/Users/dragonfly/codeproject/Tavro',
      branch: 'main',
      head: 'abcdef1234567890'
    }
    const { container } = renderWorkspace()

    const row = container.querySelector<HTMLElement>('[data-composer-workspace-footer]')!
    expect(row.getAttribute('title')).toBe('DragonFly的MacBook Pro')
    expect(screen.queryByText('DragonFly的MacBook Pro')).toBeNull()
    expect(row.className).not.toMatch(/max-w-/)
    expect(
      screen.getByRole('button', { name: 'Copy project folder path' }).textContent?.trim()
    ).toBe('main')
  })

  it('shows only the folder name with its path on hover for plain folders', async () => {
    workspace.value = {
      worktreeId: 'worktree-folder',
      repoId: 'repo-folder',
      hostId: 'local',
      machine: 'DragonFly的MacBook Pro',
      kind: 'folder',
      path: '/Users/dragonfly/notes',
      branch: '',
      head: ''
    }
    renderWorkspace()

    const identity = screen.getByRole('button', { name: 'Copy project folder path' })
    expect(identity.textContent?.trim()).toBe('notes')
    expect(identity.hasAttribute('title')).toBe(false)
    expect(document.querySelectorAll('[data-project-folder-indicator]')).toHaveLength(1)
    expect(document.querySelector('[data-git-pipeline-trigger]')).toBeNull()
    expect(screen.queryByRole('button', { name: /Copy |Switch branch/ })).toBe(identity)
    expect(screen.queryByText('/Users/dragonfly/notes')).toBeNull()
    fireEvent.pointerMove(identity, { pointerType: 'mouse' })
    expect(await screen.findByText('/Users/dragonfly/notes')).toBeTruthy()
  })

  it('keeps the context ring visible alone when only the context footer is shown', () => {
    const usage = {
      usedTokens: 25000,
      windowTokens: 100000,
      percentage: 25,
      estimated: false,
      rows: []
    }
    const { rerender } = render(
      <TooltipProvider>
        <NativeChatComposerContextUsageFooter contextUsage={usage} />
      </TooltipProvider>
    )
    expect(
      document
        .querySelector('[data-native-chat-context-usage]')
        ?.closest('[data-composer-context-footer]')
    ).not.toBeNull()

    rerender(
      <TooltipProvider>
        <NativeChatComposerContextUsageFooter contextUsage={null} />
      </TooltipProvider>
    )
    expect(document.querySelector('[data-composer-context-footer]')).toBeNull()
  })

  it('copies the merged workspace path from the micro-metrics row', async () => {
    renderWorkspace()

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Copy project folder path' }))
      await Promise.resolve()
    })
    expect(writeClipboardText).toHaveBeenLastCalledWith('/srv/Tavro')
  })

  it('copies the commit hash when a detached workspace has no folder path', async () => {
    workspace.value = {
      worktreeId: 'worktree-detached',
      repoId: 'repo-detached',
      hostId: 'local',
      machine: 'DragonFly的MacBook Pro',
      kind: 'main',
      path: '',
      branch: '',
      head: 'abcdef1234567890'
    }
    renderWorkspace()

    const identity = screen.getByRole('button', { name: 'Copy project folder path' })
    expect(identity.textContent?.trim()).toBe('Commit abcdef1 (not a branch)')
    await act(async () => {
      fireEvent.click(identity)
      await Promise.resolve()
    })
    expect(writeClipboardText).toHaveBeenLastCalledWith('abcdef1234567890')
  })
})
