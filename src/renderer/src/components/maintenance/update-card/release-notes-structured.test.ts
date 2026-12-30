import { describe, expect, it } from 'vitest'
import {
  buildStructuredReleaseNotes,
  classifyReleaseCategory,
  groupReleaseItemsByArea,
  inferReleaseArea,
  tokenizeInlineReleaseText
} from './release-notes-structured'

describe('release-notes-structured', () => {
  it('classifies added, improved, and fixed items accurately', () => {
    expect(classifyReleaseCategory('features', '新增用量页面', '支持按账号与 API 渠道筛选')).toBe(
      'added'
    )
    expect(classifyReleaseCategory('features', '侧栏排版优化', '收紧间距与视觉层次')).toBe(
      'improved'
    )
    expect(classifyReleaseCategory('fixes', '代理断连处理', '恢复后重新检测')).toBe('fixed')
    expect(classifyReleaseCategory('release', 'DeepSeek 状态栏修复', '避免空白显示')).toBe('fixed')
  })

  it('infers module areas and groups multiple items under the same area', () => {
    expect(inferReleaseArea('左侧栏用量页', '按账号与 API 渠道筛选 Token', '')).toBe('usage')
    expect(inferReleaseArea('频繁跳 IP 截断', '出口代理波动时自动保护', '')).toBe('proxy')
    expect(inferReleaseArea('翻译保留代码', '不再误报保留标记', '')).toBe('translation')

    const batch = buildStructuredReleaseNotes({
      id: 'v1.4.265',
      date: '2026-12-30',
      version: '1.4.265',
      title: '近期更新',
      summary: '优雅升级更新日志与用量统计。',
      source: 'local',
      groups: [
        {
          kind: 'features',
          title: '核心更新',
          entries: [
            { lead: '新增用量统计页', text: '支持按账号筛选 Token 用量' },
            { lead: '新增套餐额度视图', text: '直观查看 5 小时和 7 天额度窗口' },
            { lead: '修复翻译代码块误报', text: '保留原始代码块标记' }
          ]
        }
      ]
    })

    expect(batch.highlight).toEqual({
      title: '核心更新',
      line: '优雅升级更新日志与用量统计。'
    })
    expect(batch.added).toHaveLength(2)
    expect(batch.fixed).toHaveLength(1)
    const groupedAdded = groupReleaseItemsByArea(batch.added)
    expect(groupedAdded).toHaveLength(1)
    expect(groupedAdded[0]?.areaId).toBe('usage')
    expect(groupedAdded[0]?.items).toHaveLength(2)
  })

  it('tokenizes inline code, bold text, and safe http links while rejecting unsafe urls', () => {
    const tokens = tokenizeInlineReleaseText(
      'Run `pnpm check` and see **details** at [notes](https://example.com/rn) or [bad](javascript:alert(1)).'
    )
    expect(tokens.map(({ key: _key, ...rest }) => rest)).toEqual([
      { kind: 'text', text: 'Run ' },
      { kind: 'code', text: 'pnpm check' },
      { kind: 'text', text: ' and see ' },
      { kind: 'strong', text: 'details' },
      { kind: 'text', text: ' at ' },
      { kind: 'link', text: 'notes', url: 'https://example.com/rn' },
      { kind: 'text', text: ' or [bad](javascript:alert(1)).' }
    ])
  })
})
