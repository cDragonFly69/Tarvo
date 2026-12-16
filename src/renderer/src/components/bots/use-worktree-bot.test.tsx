// @vitest-environment happy-dom
import { cleanup, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Bot } from '../../../../shared/bot-types'
import { botOfTag, useWorktreeBot } from './use-worktree-bot'

const { mockBots } = vi.hoisted(() => ({
  mockBots: [
    { id: 'bot-1', name: 'Release Bot', hostId: 'local', folderWorkspaceId: 'fw-bot-1' },
    { id: 'bot-2', name: 'QA Bot', hostId: 'local', folderWorkspaceId: 'fw-bot-2' }
  ] as unknown as Bot[]
}))

vi.mock('@/lib/bot-catalog', () => ({
  useBots: (enabled = true) => (enabled ? mockBots : [])
}))

afterEach(() => {
  cleanup()
})

describe('useWorktreeBot worktree.bot tag coverage', () => {
  it('resolves a bot by worktree.bot name when there are no folder ancestors', () => {
    const { result } = renderHook(() =>
      useWorktreeBot({ id: 'wt-tag-name', hostId: 'local', bot: 'release bot' }, true)
    )
    expect(result.current?.id).toBe('bot-1')
  })

  it('resolves a bot by worktree.bot id and ignores unknown tags', () => {
    const byId = renderHook(() =>
      useWorktreeBot({ id: 'wt-tag-id', hostId: 'local', bot: 'bot-2' }, true)
    )
    expect(byId.result.current?.id).toBe('bot-2')
    const unknown = renderHook(() =>
      useWorktreeBot({ id: 'wt-tag-unknown', hostId: 'local', bot: 'deleted-bot' }, true)
    )
    expect(unknown.result.current).toBeNull()
  })

  it('returns no bot when bots are disabled and matches tags case-insensitively', () => {
    const disabled = renderHook(() =>
      useWorktreeBot({ id: 'wt-tag-disabled', hostId: 'local', bot: 'Release Bot' }, false)
    )
    expect(disabled.result.current).toBeNull()
    expect(botOfTag(mockBots, '  qa bot ')).toBe(mockBots[1])
    expect(botOfTag(mockBots, 'missing')).toBeNull()
  })
})
