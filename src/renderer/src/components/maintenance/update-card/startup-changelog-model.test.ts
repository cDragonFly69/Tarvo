import { describe, expect, it } from 'vitest'
import { LOCAL_CHANGELOG_BATCHES } from '@/data/local-changelog'
import {
  baseVersionOf,
  buildStartupChangelogBatches,
  isLocalBuildVersion,
  localBuildBadge,
  parseChangelogEntries
} from './startup-changelog-model'

const INTERNAL_JARGON =
  /Wave\s*\d|WAVE\s*\d|BUG-\d+|Lightbox|Worker\s*句柄|useSyncExternalStore|T3\s*WorkLog|\bactive\b/i

describe('local changelog data', () => {
  it('groups the built-in release into features and fixes with plain copy', () => {
    expect(LOCAL_CHANGELOG_BATCHES.map((batch) => batch.id)).toEqual(['release-1.4.217'])
    const groups = LOCAL_CHANGELOG_BATCHES[0]?.groups ?? []
    expect(groups.map((group) => group.kind)).toEqual(['features', 'fixes'])
    expect(groups.every((group) => group.entries.length > 0)).toBe(true)
    const copy = JSON.stringify(LOCAL_CHANGELOG_BATCHES)
    expect(copy).not.toMatch(INTERNAL_JARGON)
  })

  it('falls back to the built-in changelog for local builds without a remote release', () => {
    const batches = buildStartupChangelogBatches({
      currentVersion: '1.4.217-local.1797824303767.854651f3f545',
      remoteRelease: null
    })
    expect(batches.every((batch) => batch.source === 'local')).toBe(true)
    expect(batches).toHaveLength(LOCAL_CHANGELOG_BATCHES.length)
    expect(batches[0]?.id).toBe('release-1.4.217')
    expect(batches[0]?.groups.map((group) => group.kind)).toEqual(['features', 'fixes'])
  })

  it('keeps built-in history when remote release notes are available', () => {
    const batches = buildStartupChangelogBatches({
      currentVersion: '1.4.217-local.1797824303767.854651f3f545',
      remoteRelease: {
        title: 'Tavro v1.4.217',
        description: '- **DeepSeek** 修复状态栏配色\n- 更新 Antigravity 槽位',
        releaseNotesUrl: 'https://github.com/example/releases/tag/v1.4.217'
      }
    })
    expect(batches[0]).toMatchObject({
      id: 'remote:1.4.217',
      source: 'remote',
      title: 'Tavro v1.4.217',
      releaseNotesUrl: 'https://github.com/example/releases/tag/v1.4.217'
    })
    expect(batches[0]?.groups).toEqual([
      {
        kind: 'release',
        title: '最新发布',
        entries: [{ lead: 'DeepSeek', text: '修复状态栏配色' }, { text: '更新 Antigravity 槽位' }]
      }
    ])
    expect(batches[1]?.id).toBe('release-1.4.217')
    expect(batches.length).toBe(LOCAL_CHANGELOG_BATCHES.length + 1)
  })

  it('ignores an empty remote description and keeps local batches', () => {
    const batches = buildStartupChangelogBatches({
      currentVersion: '1.4.217',
      remoteRelease: {
        title: 'v1.4.217',
        description: '   ',
        releaseNotesUrl: 'https://example.test'
      }
    })
    expect(batches[0]?.source).toBe('local')
  })
})

describe('changelog version helpers', () => {
  it('detects local builds and extracts their base version and badge', () => {
    const version = '1.4.217-local.1797824303767.854651f3f545'
    expect(isLocalBuildVersion(version)).toBe(true)
    expect(baseVersionOf(version)).toBe('1.4.217')
    expect(localBuildBadge(version)).toBe('854651f')
    expect(isLocalBuildVersion('1.4.217')).toBe(false)
    expect(baseVersionOf('1.4.217')).toBe('1.4.217')
    expect(localBuildBadge('1.4.217')).toBeNull()
  })

  it('parses markdown release bullets into lead and text entries', () => {
    expect(parseChangelogEntries('## Notes\n\n- **主题**：同步全界面\n- 普通条目')).toEqual([
      { lead: '主题', text: '同步全界面' },
      { text: '普通条目' }
    ])
  })
})
