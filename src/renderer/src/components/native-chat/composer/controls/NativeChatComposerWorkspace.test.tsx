// @vitest-environment happy-dom

import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import type { NativeChatTurnTelemetry } from '../../usage/native-chat-turn-telemetry'

const workspace = vi.hoisted(() => ({
  value: {
    worktreeId: 'worktree-1',
    repoId: 'repo-1',
    hostId: 'ssh:build-mac',
    machine: 'Build Mac',
    kind: 'worktree' as const,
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

const telemetry: NativeChatTurnTelemetry = {
  cacheReadTokens: 24_800,
  cacheHitPercent: 92,
  outputTokens: 684,
  durationMs: 10_000,
  tokensPerSecond: 68.4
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
    <TooltipProvider>
      <NativeChatComposerWorkspace
        terminalTabId="tab-1"
        contextUsage={{
          usedTokens: 25000,
          windowTokens: 100000,
          percentage: 25,
          estimated: false,
          rows: []
        }}
        structuredTransport={{
          worktreeId: 'worktree-1',
          runtimeEnvironmentId: null,
          turnTelemetry: telemetry
        }}
      />
    </TooltipProvider>
  )
}

describe('NativeChatComposerWorkspace micro-metrics row', () => {
  it('shows host, workspace, branch, cache and speed together in one row', () => {
    renderWorkspace()

    expect(
      document
        .querySelector('[data-native-chat-context-usage]')
        ?.closest('[data-composer-workspace]')
    ).not.toBeNull()
    expect(screen.getByTitle('Build Mac')).toBeTruthy()
    expect(screen.getByText('Build Mac')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Copy project folder path' })).toBeTruthy()
    expect(screen.getByText('Tavro')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Copy main' })).toBeTruthy()
    expect(screen.getByText('main')).toBeTruthy()
    expect(screen.getByText('Cache 24.8k (92%)')).toBeTruthy()
    expect(screen.getByText('68.4 tok/s')).toBeTruthy()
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

  it('copies the project folder path and branch from the micro-metrics row', async () => {
    renderWorkspace()

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Copy project folder path' }))
      await Promise.resolve()
    })
    expect(writeClipboardText).toHaveBeenLastCalledWith('/srv/Tavro')

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Copy main' }))
      await Promise.resolve()
    })
    expect(writeClipboardText).toHaveBeenLastCalledWith('main')
  })
})
