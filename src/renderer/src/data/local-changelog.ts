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
    id: 'release-1.4.265-ui-declutter-and-claude-stability',
    date: '2026-12-29',
    version: '1.4.265',
    title: '近期更新',
    summary:
      '界面更清爽、左下角更新状态更精致，同时强化 Claude 线路波动时的自动保护、代理防自动切节点提醒与加密域名解析兜底。',
    groups: [
      {
        kind: 'features',
        title: '界面减负与更新交互',
        entries: [
          {
            lead: '左下角三态额度环与精致更新按钮',
            text: '平时额度环正常并排显示；新版本下载中或准备重启时，额度环会自动优雅叠放，右侧展示清晰小巧的下载进度或一键重启更新按钮，不再挤占空间。'
          },
          {
            lead: '聊天区与侧栏全面减负',
            text: '连续多条后台协作日志会自动折叠成一条汇总，点一下就能展开细看；顶部重复的任务计数合并为一枚运行胶囊，左侧栏与右侧网络面板也更清爽聚焦。'
          }
        ]
      },
      {
        kind: 'features',
        title: 'Claude 线路保护与代理体检',
        entries: [
          {
            lead: '频繁跳 IP 自动硬截断与稳定恢复保护',
            text: '代理出口短时间内频繁切换节点或跨地区跳动时，会自动切断异常连接，等线路连续稳定一段时间后再放行；也可以在确认已固定好节点后一键手动恢复，环境体检里能直观看到近期跳变轨迹和已稳定时长。'
          },
          {
            lead: '代理防自动切节点提醒与加密域名解析兜底',
            text: '联网体检新增本机代理策略检查，能及时提醒你关闭后台自动切节点并支持一键切回锁定节点；当常规域名解析受阻时，会通过代理通道自动走加密解析兜底，避免断连或走回本机明文查询。'
          }
        ]
      }
    ]
  },
  {
    id: 'release-1.4.264-chat-sidebar-network',
    date: '2026-12-29',
    version: '1.4.264',
    title: '近期更新',
    summary: '翻译时保留代码和链接，切换右侧标签时宽度不变，Claude 账号也能单独设置代理了。',
    groups: [
      {
        kind: 'features',
        title: '聊天、侧栏和网络',
        entries: [
          {
            text: '聊天翻译会把长代码段和附件单独留好，原样放回。遇到代码或链接不再轻易误报「改变了保留标记」，有问题会在后台自动重试一次。'
          },
          {
            text: '右侧网络面板查不到出口 IP 详情时，会同时向多家权威服务查询，互相核对并补齐地区、运营商、网段和跨国广播信息，减少「未知」。'
          },
          {
            text: '右侧栏默认宽 360 像素。切换主页、连接器、聊天、文件或网络等标签时宽度保持不变，只有拖动或双击边缘才会调整。'
          },
          {
            text: '在网络与代理设置里，可以给每个 Claude 账号单独指定网络出口或前置代理，也能开启机房 IP 自动拦截（默认关闭）。同一个 IP 下切换账号会有提醒，联网体检还会检查官方客户端、终端配置和系统时间。'
          },
          {
            text: '住宅 IP 在多个国家广播时，登记地和使用地不同不再误报「DNS 地区不一致」。同一个 IP 的地区标注变了，也不会误报「地区跳变」。'
          }
        ]
      }
    ]
  },
  {
    id: 'release-1.4.263-claude-guard-footer-and-proxy-sync',
    date: '2026-12-29',
    version: '1.4.263',
    title: '近期更新',
    summary: 'Claude 网络防护、左下角底栏排版与本机代理切换同步全面升级，使用更稳、界面更清爽。',
    groups: [
      {
        kind: 'features',
        title: '功能与体验升级',
        entries: [
          {
            lead: 'Claude 网络防护升级',
            text: '支持锁定出口 IP 与地区防漂移，电脑休眠唤醒后自动复检，自动拦截后台日志上报，代理断线时支持一键切换系统代理。'
          },
          {
            lead: '左下角底栏清爽升级',
            text: '改为上下两层布局，上排固定单行额度环与更新进度、下排保留头像与设置入口，窄宽下不再挤成一团，账号切换浮层新增右上角关闭按钮。'
          },
          {
            lead: '切换代理端口自动同步',
            text: '在网络设置里修改本机代理端口（如 1082）时自动同步到「网络与隔离」防护节点，避免切换代理后开启透明观测误拦截正常会话。'
          }
        ]
      }
    ]
  },
  {
    id: 'release-1.4.262-claude-block-details-entry',
    date: '2026-12-29',
    version: '1.4.262',
    title: '近期更新',
    summary:
      '代理断开或停流触发 Claude 隐私保护拦截时，顶部提醒新增「查看拦截明细」按钮与实时条数，点开弹窗即可查看每条被拦截连接的域名、时间与原因。',
    groups: [
      {
        kind: 'features',
        title: '隐私保护体验升级',
        entries: [
          {
            lead: '顶部拦截提醒新增「查看拦截明细」入口',
            text: '当代理断开或停流触发 Claude 隐私保护拦截时，顶部提醒新增「查看拦截明细」按钮并显示实时拦截条数。'
          },
          {
            lead: '展开详情浮层清晰排查与快捷操作',
            text: '点击可展开明细弹窗，清晰查看每一条被拦截或切断连接的域名、时间、动作与大白话原因，支持一键重新检测代理、清空记录，以及右上角关闭按钮、点击外部和 Esc 键快速关闭。'
          }
        ]
      }
    ]
  },
  {
    id: 'release-1.4.261-right-sidebar-network-refresh',
    date: '2026-12-29',
    version: '1.4.261',
    title: '近期更新',
    summary:
      '右侧边栏顶栏全面焕新，网络面板视觉细节与实时波形曲线同步升级，切换更清晰、滚动更顺滑、后台更省资源。',
    groups: [
      {
        kind: 'features',
        title: '体验优化与升级',
        entries: [
          {
            lead: '右侧边栏顶栏全面焕新',
            text: '每个标签页展示清晰的图标与中文名称，搭配细腻竖向分隔线、明暗自适应圆角选中卡片与整合收起按钮，侧边栏拉窄时自动精简不换行不遮挡。'
          },
          {
            lead: '网络面板视觉细节升级',
            text: '统一服务列表圆角图标底框、三列核心指标排版与泄漏检测展示，整体层次更清爽利落。'
          },
          {
            lead: '网络实时波形曲线全面提速',
            text: '升级为满帧连续平滑滚动动效，彻底告别顿挫跳帧，切到后台或不可见时自动暂停省资源。'
          }
        ]
      }
    ]
  },
  {
    id: 'release-1.4.260-statusbar-clock-date',
    date: '2026-12-29',
    version: '1.4.260',
    title: '近期更新',
    summary:
      '右侧边栏底栏时钟新增完整「年-月-日」日期显示，随所选时区实时跨日联动，并在侧边栏拉窄时自动分级精简保持单行清爽。',
    groups: [
      {
        kind: 'features',
        title: '体验优化',
        entries: [
          { text: '右侧边栏底栏时钟新增完整「年-月-日」日期显示，与当前所选时区实时跨日联动。' },
          {
            text: '侧边栏拉窄时时钟自动分级精简（先隐藏时区偏移，再隐藏年份与月日），保持单行不遮挡左侧图标。'
          },
          { text: '时区切换浮层与悬停提示同步展示完整的本机与所选时区日期对比。' }
        ]
      }
    ]
  },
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
  ...LOCAL_CHANGELOG_ARCHIVE_BATCHES
]

export const DEFAULT_LOCAL_CHANGELOG_VERSION = LOCAL_CHANGELOG_BATCHES[0]?.version ?? '1.4.265'
