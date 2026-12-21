import { describe, expect, it } from 'vitest'
import { LOCAL_CHANGELOG_BATCHES } from '@/data/local-changelog'
import {
  baseVersionOf,
  buildStartupChangelogBatches,
  isLocalBuildVersion,
  localBuildBadge,
  parseChangelogEntries
} from './startup-changelog-model'

describe('local changelog data', () => {
  it('lists batches newest first and covers waves 10 through 19', () => {
    expect(LOCAL_CHANGELOG_BATCHES.map((batch) => batch.id)).toEqual([
      'wave-19',
      'wave-18',
      'wave-17',
      'wave-16',
      'wave-15',
      'wave-14',
      'wave-13',
      'wave-12',
      'wave-11',
      'wave-10'
    ])
    expect(LOCAL_CHANGELOG_BATCHES.every((batch) => batch.entries.length > 0)).toBe(true)
  })

  it('falls back to the built-in changelog for local builds without a remote release', () => {
    const batches = buildStartupChangelogBatches({
      currentVersion: '1.4.217-local.1797824303767.854651f3f545',
      remoteRelease: null
    })
    expect(batches.every((batch) => batch.source === 'local')).toBe(true)
    expect(batches).toHaveLength(LOCAL_CHANGELOG_BATCHES.length)
    expect(batches[0]?.id).toBe('wave-19')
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
    expect(batches[0]?.entries).toEqual([
      { lead: 'DeepSeek', text: '修复状态栏配色' },
      { text: '更新 Antigravity 槽位' }
    ])
    expect(batches[1]?.id).toBe('wave-19')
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
