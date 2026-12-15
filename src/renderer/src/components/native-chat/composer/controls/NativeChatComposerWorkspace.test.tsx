// @vitest-environment happy-dom

import { act, cleanup, fireEvent, render } from '@testing-library/react'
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

import { NativeChatComposerWorkspace } from './NativeChatComposerWorkspace'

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
        structuredTransport={{
          worktreeId: 'worktree-1',
          runtimeEnvironmentId: null,
          turnTelemetry: telemetry
        }}
      />
    </TooltipProvider>
  )
}

describe('NativeChatComposerWorkspace centered micro-metrics row', () => {
  it('centers host, workspace, branch, cache and speed in one muted micro row', () => {
    const { container } = renderWorkspace()
    const row = container.firstElementChild as HTMLElement
    expect(row.className).toContain('@container')
    expect(row.className).toContain('justify-center')
    expect(row.className).toContain('text-2xs')
    expect(row.className).toContain('text-chat-foreground-faint')
    expect(row.className).not.toContain('border-t')
    expect(row.className).not.toContain('bg-')

    const group = row.firstElementChild as HTMLElement
    expect(group.className).toContain('justify-center')
    expect(row.textContent).toContain('Build Mac')
    expect(row.textContent).toContain('Tavro')
    expect(row.textContent).toContain('main')
    expect(row.textContent).toContain('Cache 24.8k (92%)')
    expect(row.textContent).toContain('68.4 tok/s')

    const host = Array.from(row.querySelectorAll('span')).find((node) =>
      node.className.includes('@md:flex')
    )
    expect(host?.textContent).toContain('Build Mac')
    expect(host?.querySelector('svg')).not.toBeNull()
  })

  it('keeps folder and branch copy interactions inside the centered row', async () => {
    const { container } = renderWorkspace()
    const folder = container.querySelector<HTMLButtonElement>('[data-project-folder-indicator]')
    expect(folder?.getAttribute('aria-label')).toBe('Copy project folder path')
    const branch = container.querySelector<HTMLButtonElement>('button[aria-label="Copy main"]')
    expect(branch).not.toBeNull()

    await act(async () => {
      fireEvent.click(folder!)
      await Promise.resolve()
    })
    expect(writeClipboardText).toHaveBeenLastCalledWith('/srv/Tavro')

    await act(async () => {
      fireEvent.click(branch!)
      await Promise.resolve()
    })
    expect(writeClipboardText).toHaveBeenLastCalledWith('main')
  })
})
