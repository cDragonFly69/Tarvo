// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { SkillStatsSnapshot } from '../../../../../shared/skill-stats/skill-stats-types'
import { SkillUsageStatsPane } from './SkillUsageStatsPane'

vi.mock('@/i18n/use-translate', () => ({
  useTranslate: () => (key: string, fallback: string, options?: Record<string, unknown>) => {
    if (typeof fallback !== 'string') {
      return key
    }
    return fallback.replace(/\{\{(\w+)\}\}/g, (_, name: string) => String(options?.[name] ?? ''))
  },
  useIntlLocale: () => 'en-US'
}))

const NOW = Date.now()
const DAY_MS = 24 * 60 * 60 * 1000

const SNAPSHOT: SkillStatsSnapshot = {
  scannedAt: NOW,
  cached: false,
  inventory: [
    {
      id: 'personal:brainstorming',
      name: 'brainstorming',
      description: 'Explore design options',
      sourceGroup: 'personal',
      dirPath: '/Users/dev/.claude/skills/brainstorming',
      filePath: '/Users/dev/.claude/skills/brainstorming/SKILL.md'
    },
    {
      id: 'plugin:pilah',
      name: 'pilah',
      description: 'Cross-file verification',
      sourceGroup: 'plugin',
      dirPath: '/Users/dev/.gemini/config/plugins/pilah/skills/pilah',
      filePath: '/Users/dev/.gemini/config/plugins/pilah/skills/pilah/SKILL.md'
    },
    {
      id: 'builtin:agy-help',
      name: 'agy-help',
      description: 'Built-in help',
      sourceGroup: 'builtin',
      dirPath: '/Users/dev/.gemini/antigravity-cli/builtin/skills/agy-help',
      filePath: '/Users/dev/.gemini/antigravity-cli/builtin/skills/agy-help/SKILL.md'
    }
  ],
  events: [
    {
      skillName: 'brainstorming',
      engine: 'claude',
      trigger: 'manual',
      timestamp: NOW - 30_000,
      sessionId: 'sess-1',
      sessionTitle: 'Design skill stats pane'
    },
    {
      skillName: 'brainstorming',
      engine: 'codex',
      trigger: 'auto',
      timestamp: NOW - 2 * DAY_MS,
      sessionId: 'sess-2',
      sessionTitle: 'Refactor parser'
    }
  ]
}

describe('SkillUsageStatsPane', () => {
  const openInFileManagerMock = vi.fn(async () => ({ ok: true as const }))
  const writeTextMock = vi.fn(async () => {})

  beforeEach(() => {
    openInFileManagerMock.mockClear()
    writeTextMock.mockClear()
    Object.defineProperty(window, 'api', {
      configurable: true,
      writable: true,
      value: {
        skills: {
          getUsageStats: vi.fn(async () => SNAPSHOT)
        },
        shell: {
          openInFileManager: openInFileManagerMock
        }
      }
    })
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      writable: true,
      value: {
        writeText: writeTextMock
      }
    })
  })

  afterEach(() => {
    cleanup()
  })

  it('renders KPIs, leaderboard, and unused skill groups and supports filtering, search, copy, and reveal', async () => {
    render(<SkillUsageStatsPane />)

    await waitFor(() => {
      expect(screen.getByText('brainstorming')).toBeTruthy()
    })

    const summarySection = screen.getByLabelText('Skill usage summary')
    expect(within(summarySection).getAllByText('2')).toHaveLength(2)
    expect(within(summarySection).getByText('50.0% / 50.0%')).toBeTruthy()

    // Expand brainstorming row to inspect recent sessions
    fireEvent.click(screen.getByText('brainstorming').closest('button')!)
    expect(screen.getByText('Design skill stats pane')).toBeTruthy()

    // Copy $skill command
    fireEvent.click(screen.getByRole('button', { name: 'Copy $brainstorming' }))
    await waitFor(() => {
      expect(writeTextMock).toHaveBeenCalledWith('$brainstorming')
    })

    // Reveal unused plugin skill folder
    const unusedSection = screen.getByLabelText('Unused skills')
    expect(within(unusedSection).getByText('pilah')).toBeTruthy()
    fireEvent.click(within(unusedSection).getByRole('button', { name: 'Reveal folder' }))
    await waitFor(() => {
      expect(openInFileManagerMock).toHaveBeenCalledWith(
        '/Users/dev/.gemini/config/plugins/pilah/skills/pilah',
        expect.anything()
      )
    })

    // Filter by Manual trigger -> 1 invocation
    fireEvent.click(screen.getByRole('radio', { name: 'Manual' }))
    expect(within(summarySection).getAllByText('1').length).toBeGreaterThanOrEqual(1)

    // Focus search via '/' and clear via 'Escape'
    fireEvent.keyDown(window, { key: '/' })
    const searchInput = screen.getByLabelText('Search skills') as HTMLInputElement
    expect(document.activeElement).toBe(searchInput)
    fireEvent.change(searchInput, { target: { value: 'pilah' } })
    expect(screen.getByText('No matching skill invocations in this window.')).toBeTruthy()
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(searchInput.value).toBe('')
  })
})
