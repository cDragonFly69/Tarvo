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
    id: 'release-1.4.237-dual-geo-proxy-lock-and-polish',
    date: '2026-12-25',
    version: '1.4.237',
    title: '近期更新',
    summary:
      '右侧「网络」面板新增实际位置与地址注册地双对照显示及「强制全部走固定代理」锁定开关，同时修复底部账号额度环图标居中对齐与一次性后台助手完工后侧边栏残留的问题。',
    groups: [
      {
        kind: 'features',
        title: '新增与升级',
        entries: [
          {
            lead: '出口卡片同时展示实际位置与地址注册地',
            text: '右侧「网络」面板现会一并标出当前出口地址的实际所在国家/城市与原始注册国家，一眼就能分辨原生一致还是跨国广播地址，避免因为地址归属不一致触发账号风控。'
          },
          {
            lead: '新增「强制全部走固定代理」锁定开关与全方位防漏连保护',
            text: '在右侧「网络」面板设置中开启「强制全部走固定代理」后，立即生效并锁定所有助手对话、插件工具、终端命令与更新请求的联网路径；即便代理软件重启或切换节点，也绝不会偷偷改走本机直连而暴露真实地址。'
          }
        ]
      },
      {
        kind: 'fixes',
        title: '问题修复',
        entries: [
          {
            lead: '修复底部状态栏账号额度环图标偏心与偏小',
            text: '放大并重新校准了底部状态栏各家账号额度环的尺寸与内嵌图标居中位置，各家图标现在大小协调、与外圈严丝合缝，不再出现上下错位。'
          },
          {
            lead: '修复一次性后台助手完工后左侧边栏不自动关闭',
            text: '没有指定常驻的一次性后台助手在完成任务并释放后，左侧边栏中对应的会话行现在会自动收起关闭，不再一直挂着闲置记录，历史对话内容依然完整保留。'
          }
        ]
      }
    ]
  },
  {
    id: 'release-1.4.236-network-details-and-live-latency',
    date: '2026-12-25',
    version: '1.4.236',
    title: '近期更新',
    summary:
      '右侧「网络」面板升级接入更准确的出口情报源，补齐 8 项完整网络详情与三处同步脱敏，并将「响应」统一改为更直观的实时「延迟」监测。',
    groups: [
      {
        kind: 'features',
        title: '新增与升级',
        entries: [
          {
            lead: '更准确的出口归属地识别与 8 项完整网络详情',
            text: '升级出口情报源，可准确识别跨国广播地址的实际落地国家、城市与地区变化；展开「网络详情」即可查看运营商、运营商网站、网络类型、网络编号、地址段、主机名、出口当地时间与滥用名单 8 项完整信息。'
          },
          {
            lead: '三处地址同步隐私脱敏与实时 5 秒动态测延迟',
            text: '点击眼睛按钮开启隐私保护后，顶部地址、大号出口地址与详情里的地址段会三处同步隐藏；原「响应」统一更名为更直观的「延迟」，面板在前台可见时每 5 秒自动轻量更新真实延迟，切到后台自动暂停省电。'
          }
        ]
      }
    ]
  },
  {
    id: 'release-1.4.235-network-panel-muyu-refresh',
    date: '2026-12-25',
    version: '1.4.235',
    title: '近期更新',
    summary:
      '右侧「网络」面板全面焕新升级：精简顶部结构，提供代理状态与 4 格信号柱、「响应 / 下载 / IP 保持不变」实时指标条及「网站看到的」完整出口卡片，列表补齐示波器折线波形并按主域名智能归并。',
    groups: [
      {
        kind: 'features',
        title: '新增与升级',
        entries: [
          {
            lead: '右侧「网络」面板全新出口状态与实时指标区',
            text: '去掉多余二级标题，顶部直接展示当前代理状态与 4 格信号柱，紧接「响应 / 下载 / IP 保持不变」三列实时指标条与「网站看到的」完整出口卡片——支持机房/住宅类型标签、大号出口 IP 一键复制与眼睛按钮隐私脱敏、国家城市与可展开的网络详情及运营商信息。'
          },
          {
            lead: '连接列表补齐列头、示波器波形与主域名智能归并',
            text: '列表新增「服务 / 实时 / 响应」清晰列头与示波器风格实时折线波形，自动把同一主域名下的多个子域名智能合并展示，并仅呈现真正产生过流量的服务与域名，视图更干净直观。'
          }
        ]
      },
      {
        kind: 'fixes',
        title: '问题修复',
        entries: [
          {
            lead: '响应延迟与 IP 稳定时长更真实、重启不丢失',
            text: '响应时间改为测量真实端到端首包延迟，不再偏小失真；出口 IP 保持不变的累计时长现可跨重启持久保存，展开的域名详情行在实时刷新时也不会意外折叠。'
          }
        ]
      }
    ]
  },
  {
    id: 'release-1.4.234-inspector-non-git-and-sidebar-soft-fade',
    date: '2026-12-25',
    version: '1.4.234',
    title: '近期更新',
    summary:
      '修复 Antigravity 等原生对话点开「上下文」详情全部显示 0 的问题，隐藏普通文件夹与智能体管家工作区里会报错的「分支」按钮，并精调左侧边栏长会话标题的柔和渐隐效果。',
    groups: [
      {
        kind: 'fixes',
        title: '问题修复',
        entries: [
          {
            lead: '修复对话底栏「上下文」详情全部显示 0 的问题',
            text: '在 Antigravity 等原生对话中点击底栏「上下文」查看占用明细时，现在会准确展示当前会话记录的各项占比、累计用量与实时缓存命中率，不再全部显示为 0。'
          },
          {
            lead: '普通文件夹与智能体管家工作区不再显示会报错的「分支」按钮',
            text: '在非 Git 文件夹和智能体管家工作区里，底栏会自动隐藏不适用的「分支」按钮；即使误触也不会弹出英文报错，而是给出清晰友好的提示。'
          }
        ]
      },
      {
        kind: 'features',
        title: '体验优化',
        entries: [
          {
            lead: '精调左侧边栏长会话标题的柔和渐隐效果',
            text: '进一步打磨左侧边栏长会话标题右侧的羽化过渡：平时保持通透自然的渐隐收尾，鼠标移上去露出快捷操作按钮时，羽化范围随之柔和加宽，观感与 Codex 保持一致。'
          }
        ]
      }
    ]
  },
  {
    id: 'release-1.4.233-network-hide-idle-agents',
    date: '2026-12-25',
    version: '1.4.233',
    title: '近期更新',
    summary:
      '右侧「网络」面板现在只会展示真正产生了连接和流量的应用与智能体，彻底隐藏尚未联网的空行，不再出现「还没有联网」占位提示。',
    groups: [
      {
        kind: 'fixes',
        title: '问题修复',
        entries: [
          {
            lead: '右侧「网络」面板隐藏尚未联网的空行',
            text: '右侧「网络」面板现在只会展示真正产生了连接和流量的应用与智能体，彻底隐藏尚未联网的空行，不再出现「还没有联网」占位提示，列表更清爽易读。'
          }
        ]
      }
    ]
  },
  {
    id: 'release-1.4.232-network-panel-overlap-and-sidebar-hover-fade',
    date: '2026-12-25',
    version: '1.4.232',
    title: '近期更新',
    summary:
      '修复右侧「网络」面板展开「高级网络路由」时与顶部状态卡片重叠的问题，并精调左侧边栏长会话标题在悬浮与非悬浮状态下的柔和渐变淡出效果。',
    groups: [
      {
        kind: 'fixes',
        title: '问题修复',
        entries: [
          {
            lead: '修复右侧「网络」面板展开「高级网络路由」重叠',
            text: '修复右侧「网络」面板展开「高级网络路由」时内容与顶部出口状态卡片重叠的问题，现在所有列表在同一滚动区域内清晰排布、零压字。'
          }
        ]
      },
      {
        kind: 'features',
        title: '体验优化',
        entries: [
          {
            lead: '精调左侧边栏长会话标题的悬浮与非悬浮渐隐效果',
            text: '精调左侧边栏长会话标题的柔和渐变淡出效果，区分鼠标悬浮与非悬浮状态——非悬浮时浅显自然淡出，悬浮出现快捷按钮时标题宽度实时收窄并在按钮左侧平滑衔接。'
          }
        ]
      }
    ]
  },
  {
    id: 'release-1.4.231-network-inspector-git-pipeline-sidebar-polish',
    date: '2026-12-25',
    version: '1.4.231',
    title: '近期更新',
    summary:
      '右侧「网络」面板焕新升级，新增「上下文组成透视」与「每次请求」追踪、底部「Git 5 节点流水线」浮层，并优化侧边栏长标题渐变淡出与 Grok 图标。',
    groups: [
      {
        kind: 'features',
        title: '新功能',
        entries: [
          {
            lead: '右侧「网络」面板焕新升级',
            text: '一屏展示实时出口状态、地区跳变提示与出口稳定时长，并带来全量智能体与域名的 12 格实时脉冲波形和延迟表现；「完全隔离」与内存释放选项整齐收纳入右上角「设置」抽屉。'
          },
          {
            lead: '新增「上下文组成透视」与「每次请求」追踪',
            text: '由全新原生引擎实时解析，点开上下文圆环即可看清各类内容占比，并在右侧「每次请求」面板直观查看本会话与上次请求的缓存命中率及每轮工具调用耗时。'
          },
          {
            lead: '新增底部「Git 5 节点流水线」浮层',
            text: '由全新原生引擎实时统计，在底部栏一屏掌握未提交改动、未推送分支、待拉取更新、PR 状态与本地提交记录。'
          },
          {
            lead: '侧边栏长标题柔和渐变淡出与统一 Grok 图标',
            text: '左侧边栏过长的会话标题改用柔和渐变淡出，告别生硬的省略号截断；同时在侧边栏与状态栏统一换上全新 Grok 图标。'
          }
        ]
      }
    ]
  },
  {
    id: 'release-1.4.230-deepseek-relay-in-model-picker',
    date: '2026-12-24',
    version: '1.4.230',
    title: '近期更新',
    summary:
      '在 CC Switch 里给 DeepSeek 配的中转商和模型（例如 NBapi）现在会自动出现在 Tavro 的模型选择器里，DeepSeek 栏和提供商列表都能直接点选切换。',
    groups: [
      {
        kind: 'features',
        title: '新功能',
        entries: [
          {
            lead: 'DeepSeek 的中转商和模型自动同步到模型选择器',
            text: '在 CC Switch 里给 DeepSeek 配好的中转商和模型（例如 NBapi）会显示在模型选择器的 DeepSeek 栏和提供商列表中，可以直接点选切换。支持思考的模型会标出来，思考等级跟着所选模型走。这些条目只留在 DeepSeek，不会混进其他厂商。'
          }
        ]
      }
    ]
  },
  {
    id: 'release-1.4.229-isolation-memory-reclaim',
    date: '2026-12-24',
    version: '1.4.229',
    title: '近期更新',
    summary:
      '关闭「完全隔离」后，会自动清掉这次留下的隔离容器。如果没有其他容器在运行，大约 2 分钟后会暂停虚拟环境并释放内存。防护浮层和右侧网络面板可以开关这项功能，也可以马上释放。还有其他容器在跑时会自动留着。退出应用时也会一起清理并释放。',
    groups: [
      {
        kind: 'features',
        title: '新功能',
        entries: [
          {
            lead: '关闭「完全隔离」后自动清理，并释放虚拟环境占用的内存',
            text: '关闭完全隔离后，系统会清掉残留的隔离容器。确认这台电脑上没有其他容器在运行时，默认大约 2 分钟后暂停虚拟环境，把内存还回来。防护浮层和右侧网络面板都有开关，也可以点「立即释放内存」。只要还有别的容器在运行，就会自动保留，不会误关。退出应用时也会顺手清理并释放。'
          }
        ]
      }
    ]
  },
  ...LOCAL_CHANGELOG_ARCHIVE_BATCHES
]

export const DEFAULT_LOCAL_CHANGELOG_VERSION = LOCAL_CHANGELOG_BATCHES[0]?.version ?? '1.4.237'
