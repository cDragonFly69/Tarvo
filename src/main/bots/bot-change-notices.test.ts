import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  botItemsChangeScope,
  readBotChangeScope,
  type BotChangeScope
} from '../../shared/bots/bot-change-scope'
import { BotChangeNotices, followAgentPhasesForBots } from './bot-change-notices'

describe('BotChangeNotices urgent Needs you flushing', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('flushes urgent needs_you item changes immediately instead of waiting for the quiet window', () => {
    const emitted: BotChangeScope[] = []
    const notices = new BotChangeNotices({
      emit: (scope) => emitted.push(scope),
      hasBots: () => true,
      delayMs: 500
    })

    // First notice emits on next tick and starts the 500ms quiet window.
    notices.changed({ botIds: ['b1'], kinds: ['workers'] })
    vi.advanceTimersByTime(0)
    expect(emitted).toHaveLength(1)

    // Non-urgent change during quiet window waits for the quiet window.
    notices.changed({ botIds: ['b1'], kinds: ['status'] })
    vi.advanceTimersByTime(100)
    expect(emitted).toHaveLength(1)

    // Urgent needs_you item change cancels the quiet window and flushes on next tick.
    const urgentScope = botItemsChangeScope([
      { uid: 'item-1', ownerBotId: 'b1', status: 'needs_you' }
    ])
    expect(urgentScope?.urgent).toBe(true)
    notices.changed(urgentScope!)
    vi.advanceTimersByTime(0)

    expect(emitted).toHaveLength(2)
    expect(emitted[1]?.urgent).toBe(true)
    expect(emitted[1]?.kinds).toContain('items')
    expect(emitted[1]?.itemUids).toEqual({ b1: ['item-1'] })
    expect(readBotChangeScope(emitted[1])?.urgent).toBe(true)

    notices.dispose()
  })

  it('marks agent phase transitions to needs-you as urgent', () => {
    const listeners = new Set<
      (change: {
        kind: string
        paneKey: string
        workspace: { worktreeId: string } | null
        to?: string
        phase?: string
      }) => void
    >()
    const seen: BotChangeScope[] = []
    const stop = followAgentPhasesForBots(
      {
        subscribe: (listener) => {
          listeners.add(listener)
          return () => listeners.delete(listener)
        }
      },
      { changed: (scope) => seen.push(scope ?? {}) },
      {
        hasBots: () => true,
        botOfWorkspace: () => 'b1',
        botOfPane: () => 'b1',
        groupRoomOf: () => null,
        workerPane: () => false,
        readEveryBot: () => true
      }
    )

    for (const listener of listeners) {
      listener({
        kind: 'moved',
        paneKey: 'pane:1',
        workspace: { worktreeId: 'ws-1' },
        to: 'working'
      })
      listener({
        kind: 'moved',
        paneKey: 'pane:1',
        workspace: { worktreeId: 'ws-1' },
        to: 'needs-you'
      })
    }

    expect(seen).toHaveLength(2)
    expect(seen[0]?.urgent).toBeUndefined()
    expect(seen[1]?.urgent).toBe(true)
    stop()
  })
})
