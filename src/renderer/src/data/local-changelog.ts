import { LOCAL_CHANGELOG_ARCHIVE_BATCHES } from './local-changelog-archive'

export type ChangelogEntry = {
  lead?: string
  text: string
}

export type ChangelogGroupKind = 'features' | 'fixes'

export type LocalChangelogGroup = {
  kind: ChangelogGroupKind
  title: string
  entries: readonly ChangelogEntry[]
}

export type LocalChangelogBatch = {
  id: string
  date: string
  version: string
  title: string
  summary: string
  groups: readonly LocalChangelogGroup[]
}

/** Built-in release history, newest first; always available offline and on local builds. */
export const LOCAL_CHANGELOG_BATCHES: readonly LocalChangelogBatch[] = [
  {
    id: 'release-1.4.259-dedupe-account-entries',
    date: '2026-12-29',
    version: '1.4.259',
    title: '近期更新',
    summary:
      '修复同一账号在模型来源与账号切换面板中重复显示的问题，自动合并重复的官方订阅条目，同时完整保留各中转服务商与其他工作区账号。',
    groups: [
      {
        kind: 'fixes',
        title: '问题修复',
        entries: [
          {
            lead: '修复模型来源与账号切换列表重复显示同一账号',
            text: '当同一个 Codex 或 Claude 官方订阅账号同时出现在多处登录来源时，模型来源菜单、侧边栏账号切换与额度环现在会自动合并为一条显示，不再重复占位；同时完整保留你配置好的各第三方中转服务商以及其他工作区账号。'
          }
        ]
      }
    ]
  },
  {
    id: 'release-1.4.258-right-panel-drag-ux',
    date: '2026-12-29',
    version: '1.4.258',
    title: '近期更新',
    summary:
      '全面升级右侧面板拖拽体验，将最小宽度限制、拖过一半自动收起、未松手往回拉立刻恢复展开以及从右边缘直接拖出展开融为一条连续手势，并支持双击分隔线一键恢复默认宽度。',
    groups: [
      {
        kind: 'features',
        title: '体验优化与升级',
        entries: [
          {
            lead: '右侧面板拖拽体验升级',
            text: '将最小宽度限制、拖过一半自动收起、未松手往回拉立刻恢复展开，以及收起后直接从右边缘往左拖出展开，统一到同一条连续拖拽手势中，告别松手突然弹回的割裂感；收起时保留上次展开宽度，双击分隔线即可一键恢复默认宽度。'
          }
        ]
      }
    ]
  },
  {
    id: 'release-1.4.257-quota-ring-dynamic-window-and-claude-proxy-guard',
    date: '2026-12-29',
    version: '1.4.257',
    title: '近期更新',
    summary:
      '额度环现可根据智能体使用状态自动切换 5 小时与每周额度显示，并为 Claude 新增代理断流即时拦截保护，防止异常断连时的网络与 DNS 泄露。',
    groups: [
      {
        kind: 'features',
        title: '体验优化与防护升级',
        entries: [
          {
            lead: '额度环随使用状态自动切换',
            text: '正在使用某个智能体时，额度环会自动显示 5 小时额度，空闲时自动切回每周额度，并在悬停卡片里清晰标注当前状态，单周期账号也能平滑显示。'
          },
          {
            lead: 'Claude 代理断流即时拦截保护',
            text: '使用 Claude 时，如果代理软件突然没有流量、卡死或断开，Tavro 会第一时间在本地拦截请求并断开异常连接，避免本机网络和 DNS 泄露，同时弹出清晰的友好提醒（支持点右上角关闭、点外部或按 Esc 关闭），代理恢复后即可继续使用。'
          }
        ]
      }
    ]
  },
  {
    id: 'release-1.4.256-compact-silent-and-thinking-orbs',
    date: '2026-12-28',
    version: '1.4.256',
    title: '近期更新',
    summary: '优化 /compact 上下文压缩的静默体验，并全面升级各智能体的对话状态与压缩动效。',
    groups: [
      {
        kind: 'features',
        title: '体验优化与升级',
        entries: [
          {
            lead: '优化 /compact 上下文压缩体验',
            text: '触发压缩时自动静默执行，不再刷出多余的 /compact 消息气泡和空白计时行，完成后只留简洁的「上下文已压缩」分隔线。'
          },
          {
            lead: '全面升级对话状态动效',
            text: '为 Codex 1:1 还原全套 ThinkingOrbs 像素级状态动效与压缩图标，并为 Antigravity、Claude、Grok、DeepSeek Harness 分别打造专属丝滑压缩动画（切到后台或滚出视野自动暂停省电）。'
          }
        ]
      }
    ]
  },
  {
    id: 'release-1.4.255-chat-button-clock-dsh-claude-privacy',
    date: '2026-12-28',
    version: '1.4.255',
    title: '近期更新',
    summary:
      '精简聊天区回到底部按钮、新增右侧状态栏实时时钟与时区切换，修复 DeepSeek Harness 第三方服务商 401 报错并加强 Claude 隐私与环境隔离防护。',
    groups: [
      {
        kind: 'features',
        title: '体验优化与新增',
        entries: [
          { text: '聊天区「回到底部」悬浮按钮精简为小巧圆形箭头图标，不遮挡对话视线。' },
          { text: '右侧状态栏底栏新增实时时钟与时区切换，支持对比本机时间与快捷切换时区。' }
        ]
      },
      {
        kind: 'fixes',
        title: '问题修复与防护加强',
        entries: [
          {
            text: '修复 DeepSeek Harness 使用第三方服务商（如 agentrouter）发消息报错 401 的问题。'
          },
          {
            text: '加强 Claude 隐私与环境隔离防护，自动对齐代理出口时区与语言，防止本机系统信息泄露。'
          }
        ]
      }
    ]
  },
  {
    id: 'release-1.4.254-compact-and-changelog-brand',
    date: '2026-12-28',
    version: '1.4.254',
    title: '近期更新',
    summary: '修复压缩对话上下文后偶尔误提示失败的问题，并同步更新左下角更新日志弹窗的品牌标志。',
    groups: [
      {
        kind: 'fixes',
        title: '问题修复',
        entries: [
          {
            lead: '修复压缩上下文后偶尔误提示「失败」',
            text: '修复对话中执行 /compact 压缩上下文后偶尔误提示「失败」的问题，现在压缩完成后会正常显示「上下文已压缩」。'
          }
        ]
      },
      {
        kind: 'features',
        title: '视觉细节',
        entries: [
          {
            lead: '同步更新左下角更新日志弹窗的品牌标志',
            text: '同步更新左下角更新日志弹窗的品牌标志，与应用图标保持一致。'
          }
        ]
      }
    ]
  },
  {
    id: 'release-1.4.253-bot-usage',
    date: '2026-12-28',
    version: '1.4.253',
    title: '近期更新',
    summary: '智能助手（Bot）聊天和处理后台消息时更省额度，整理记忆也更稳定。',
    groups: [
      {
        kind: 'features',
        title: '使用体验',
        entries: [
          {
            lead: '智能助手大幅减少额度消耗',
            text: '重启后接着聊，助手会沿用之前的说明，省去重复发送的大段文字。没开启的工具也不再附上详细用法。'
          },
          {
            lead: '长对话和后台提醒更省心',
            text: '对话很长时，助手会趁空闲整理出重点。短时间内收到的后台通知会合在一起处理，减少反复唤醒。'
          }
        ]
      },
      {
        kind: 'fixes',
        title: '问题修复',
        entries: [{ text: '修复助手在后台整理记忆时反复超时、无法完成的问题。' }]
      }
    ]
  },
  {
    id: 'release-1.4.252-tavro-brand-icon-refresh',
    date: '2026-12-28',
    version: '1.4.252',
    title: '近期更新',
    summary:
      '全新替换 Tavro 桌面应用图标与全应用品牌标志，关于弹窗、首页欢迎区、设置页与窗口图标同步焕新。',
    groups: [
      {
        kind: 'features',
        title: '视觉焕新',
        entries: [
          {
            lead: '全新 Tavro 桌面图标与全应用品牌标志',
            text: '全新替换 Tavro 桌面应用图标与全应用品牌标志，关于弹窗、首页欢迎区、设置页与窗口图标同步焕新，视觉识别更统一清晰。'
          }
        ]
      }
    ]
  },
  {
    id: 'release-1.4.251-gear-button-and-draft-switch',
    date: '2026-12-28',
    version: '1.4.251',
    title: '近期更新',
    summary:
      '左下角恢复独立的设置齿轮按钮，账号卡片更清爽；新建空白对话后切换模型或服务商，对应助手也会自动同步切过去。',
    groups: [
      {
        kind: 'fixes',
        title: '体验优化与修复',
        entries: [
          {
            lead: '恢复左下角独立的设置齿轮按钮',
            text: '左下角最右侧重新放回独立的设置齿轮按钮，点开即可访问偏好设置、添加账号与检查更新；头像弹窗现在只保留账号信息、管理账号与退出登录，界面更干净顺手。'
          },
          {
            lead: '修复新建空白对话切换模型或服务商不同步的问题',
            text: '新建空白对话还没发消息前，在输入框下方切换不同品牌的模型或服务商时，现在会自动同步切换到对应的助手，标签页、左侧栏图标、模型选择器与左下角额度环都会实时跟着更新；已经聊起来的对话则继续留在当前助手里原地换模型。'
          }
        ]
      }
    ]
  },
  {
    id: 'release-1.4.250-quick-chat-and-files',
    date: '2026-12-28',
    version: '1.4.250',
    title: '近期更新',
    summary: '新建聊天后就能直接打字，发出第一条消息前，可以在输入框下方换助手，写好的话还在。',
    groups: [
      {
        kind: 'features',
        title: '聊天和找文件更方便了',
        entries: [
          { text: '点铅笔就能打字，右键或点「⋯」看更多选项。' },
          { text: '发出第一条消息前，可在输入框下方换助手，写好的话还在。' },
          { text: '首页和机器人页面显示全部额度，单聊只看当前助手的额度。' },
          { text: '设置搬到了左下角的头像菜单里，点头像就能找到。' },
          { text: '右侧文件列表更紧凑，图标有了颜色。选「文件」搜文件名，选「内容」搜正文。' }
        ]
      },
      {
        kind: 'fixes',
        title: '问题修复',
        entries: [
          { text: '修复了找不到某个外接工具时，DeepSeek Harness 等助手无法开始聊天的问题。' },
          { text: '换助手时不会误改机器人的设置。在远程电脑上选的模型也不会影响本机的新聊天。' }
        ]
      }
    ]
  },
  {
    id: 'release-1.4.249-right-sidebar-tabs-uniform',
    date: '2026-12-27',
    version: '1.4.249',
    title: '近期更新',
    summary:
      '统一右侧边栏顶部「主页 / 连接器 / 聊天 / 文件 / 网络」五个标签的外观与图标大小，去掉多余的黑色底线，切换起来更整齐顺眼。',
    groups: [
      {
        kind: 'fixes',
        title: '界面优化',
        entries: [
          {
            lead: '右侧栏顶部五个标签样式完全统一',
            text: '无论是普通项目还是机器人界面，点选右侧边栏顶部的「主页」「连接器」「聊天」「文件」「网络」时，当前标签都会统一显示柔和的浅色圆角底块与文字，未选中的标签保持干净的纯图标，去掉了「网络」下方多余的黑色横线，五个图标的大小和深浅也调成一致，视觉更清爽整齐。'
          }
        ]
      }
    ]
  },
  ...LOCAL_CHANGELOG_ARCHIVE_BATCHES
]

export const DEFAULT_LOCAL_CHANGELOG_VERSION = LOCAL_CHANGELOG_BATCHES[0]?.version ?? '1.4.259'
