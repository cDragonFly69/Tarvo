import type { LocalChangelogBatch } from './local-changelog'

export const LOCAL_CHANGELOG_NETWORK_PANEL_ARCHIVE_BATCHES: readonly LocalChangelogBatch[] = [
  {
    id: 'release-1.4.220-network-panel-polish',
    date: '2026-12-23',
    version: '1.4.220',
    title: '近期更新',
    summary: '本次更新改进了右侧「网络」面板的使用体验。',
    groups: [
      {
        kind: 'fixes',
        title: '问题修复',
        entries: [
          {
            lead: '「完全隔离」开关点击后立刻生效',
            text: '在「高级隔离设置」里打开或关闭「完全隔离」时，开关会马上跟着变，并提示是否已开启、下次对话生效；如果保存失败会自动恢复原样并提示重试。'
          },
          {
            lead: '顶部标签只展开当前选中的一项',
            text: '右侧栏顶部只有当前激活的标签显示「图标 + 名字」（例如「🌐 网络」），其余标签保持干净的纯图标，不再被挤成省略号，看起来更清爽。'
          },
          {
            lead: '更准确地识别各家智能体的流量',
            text: 'Antigravity 等智能体的请求会被归到对应的服务名下，不再混进「其他服务」里。'
          },
          {
            lead: '最新连接的出口地区自动显示',
            text: '通过代理的连接会自动带上当前出口地区，最新连接列表里不再大片显示「--」。'
          },
          {
            lead: '连接统计更稳定',
            text: '走同一个出口的连接，次数和流量会继续累计而不会被清零；代理切换时偶尔卡住的情况也一并修好了。'
          }
        ]
      }
    ]
  }
]
