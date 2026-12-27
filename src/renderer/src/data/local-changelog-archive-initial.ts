import type { LocalChangelogBatch } from './local-changelog'

export const LOCAL_CHANGELOG_INITIAL_ARCHIVE_BATCHES: readonly LocalChangelogBatch[] = [
  {
    id: 'release-1.4.217-sidebar-footer-micro-rings',
    date: '2026-12-22',
    version: '1.4.217',
    title: '近期更新',
    summary: '本次更新带来的新功能。',
    groups: [
      {
        kind: 'features',
        title: '新增功能',
        entries: [
          {
            lead: '左下角额度升级为极简无框品牌微环',
            text: '去掉原有外围胶囊框和 +1 角标，每个已登录服务商独立展示为一枚精致圆形进度微环并内嵌品牌图标；悬停时浮现柔和同色光晕、轻微抬升并置顶速览该服务商额度，点击可直接展开并定位对应账号分组。'
          }
        ]
      }
    ]
  }
]
