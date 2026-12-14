// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render } from '@testing-library/react'
import type { BotItemActivityEntry } from '../../../../../shared/bots/bot-item-activity'
import {
  isNoisySystemStatusEntry,
  partitionActivityEntriesWithNoiseFolding
} from './bot-item-activity-noise'
import { BotItemAcceptanceSummary } from './BotItemAcceptanceSummary'

vi.mock('@/i18n/use-translate', () => ({
  useTranslate: () => (_k: string, d?: string) => d ?? _k
}))

vi.mock('./BotItemMarkdown', () => ({
  BotItemMarkdown: ({ text }: { text: string }) => <div data-testid="markdown-body">{text}</div>
}))

describe('Bot item work-group UX optimizations', () => {
  it('collapses long description and doneMeans by default with a 1-line preview and expands on click', () => {
    const { container, queryByTestId } = render(
      <BotItemAcceptanceSummary
        description={'Line 1 summary\nLine 2 detailed acceptance steps\nLine 3 more details'}
        doneMeans="All unit tests and typechecks pass cleanly"
      />
    )

    expect(container.querySelector('[data-bot-item-acceptance-preview]')).not.toBeNull()
    expect(container.querySelector('[data-bot-item-acceptance-body]')).toBeNull()
    expect(queryByTestId('markdown-body')).toBeNull()

    const toggle = container.querySelector<HTMLButtonElement>('[data-bot-item-acceptance-toggle]')!
    expect(toggle.getAttribute('aria-expanded')).toBe('false')

    fireEvent.click(toggle)
    expect(toggle.getAttribute('aria-expanded')).toBe('true')
    expect(container.querySelector('[data-bot-item-acceptance-body]')).not.toBeNull()
    expect(queryByTestId('markdown-body')).not.toBeNull()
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
        actor: 'bot',
        data: { from: 'in_progress', to: 'in_progress', note: 'Setup failed for worker ctx_abc123' }
      }
    } as unknown as BotItemActivityEntry

    const noise2: BotItemActivityEntry = {
      kind: 'event',
      key: 'e2',
      at: 110,
      event: {
        id: 'e2',
        kind: 'status',
        at: 110,
        actor: 'bot',
        data: { from: 'in_progress', to: 'in_progress', note: 'Setup script warning: cache miss' }
      }
    } as unknown as BotItemActivityEntry

    const needsYou: BotItemActivityEntry = {
      kind: 'event',
      key: 'e3',
      at: 120,
      event: {
        id: 'e3',
        kind: 'status',
        at: 120,
        actor: 'bot',
        data: { from: 'in_progress', to: 'needs_you', note: 'Setup failed for worker ctx_abc123' }
      }
    } as unknown as BotItemActivityEntry

    const comment: BotItemActivityEntry = {
      kind: 'comment',
      key: 'c1',
      at: 130,
      event: {
        id: 'c1',
        kind: 'commented',
        at: 130,
        actor: 'owner',
        data: { text: 'Proceed with fallback' }
      }
    } as unknown as BotItemActivityEntry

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
