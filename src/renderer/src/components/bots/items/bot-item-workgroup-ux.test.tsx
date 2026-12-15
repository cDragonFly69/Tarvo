import { describe, it, expect } from 'vitest'
import type { BotItemActivityEntry } from '../../../../../shared/bots/bot-item-activity'
import {
  isNoisySystemStatusEntry,
  partitionActivityEntriesWithNoiseFolding
} from './bot-item-activity-noise'
describe('Bot item activity', () => {
  it('merges adjacent setup entries without crossing a question or a closure', () => {
    const status = (id: string, to: string): BotItemActivityEntry => ({
      kind: 'event',
      key: id,
      at: 1,
      event: { id, kind: 'status', at: 1, actor: { kind: 'owner' }, data: { to } }
    })
    const entries = ['working', 'working', 'needs_you', 'done', 'working'].map((to, i) =>
      status(String(i), to)
    )
    const segments = partitionActivityEntriesWithNoiseFolding(entries)
    expect(
      segments.map((segment) =>
        segment.kind === 'entry' ? segment.entry.key : segment.entries.map((entry) => entry.key)
      )
    ).toEqual([['0', '1'], '2', '3', '4'])
  })
  it('folds non-fatal setup status noise while preserving comments, needs_you, and done closures', () => {
    const noise1: BotItemActivityEntry = {
      kind: 'event',
      key: 'e1',
      at: 100,
      event: {
        id: 'e1',
        kind: 'status',
        at: 100,
        actor: { kind: 'bot', botId: 'bot', chatId: 'home' },
        data: { from: 'working', to: 'working', note: 'Setup failed for worker ctx_abc123' }
      }
    }

    const noise2: BotItemActivityEntry = {
      kind: 'event',
      key: 'e2',
      at: 110,
      event: {
        id: 'e2',
        kind: 'status',
        at: 110,
        actor: { kind: 'bot', botId: 'bot', chatId: 'home' },
        data: { from: 'working', to: 'working', note: 'Setup script warning: cache miss' }
      }
    }

    const needsYou: BotItemActivityEntry = {
      kind: 'event',
      key: 'e3',
      at: 120,
      event: {
        id: 'e3',
        kind: 'status',
        at: 120,
        actor: { kind: 'bot', botId: 'bot', chatId: 'home' },
        data: { from: 'working', to: 'needs_you', note: 'Setup failed for worker ctx_abc123' }
      }
    }

    const comment: BotItemActivityEntry = {
      kind: 'comment',
      waiting: false,
      key: 'c1',
      at: 130,
      event: {
        id: 'c1',
        kind: 'commented',
        at: 130,
        actor: { kind: 'owner' },
        data: { text: 'Proceed with fallback' }
      }
    }

    expect(isNoisySystemStatusEntry(noise1)).toBe(true)
    expect(isNoisySystemStatusEntry(noise2)).toBe(true)
    expect(isNoisySystemStatusEntry(needsYou)).toBe(false)
    expect(isNoisySystemStatusEntry(comment)).toBe(false)

    const segments = partitionActivityEntriesWithNoiseFolding([noise1, noise2, needsYou, comment])
    expect(segments).toHaveLength(3)
    expect(segments[0]?.kind).toBe('noise-group')
    if (segments[0]?.kind === 'noise-group') {
      expect(segments[0].entries).toHaveLength(2)
    }
    expect(segments[1]?.kind).toBe('entry')
    expect(segments[2]?.kind).toBe('entry')
  })
})
