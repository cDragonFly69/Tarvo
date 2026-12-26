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
    id: 'release-1.4.244-faster-first-reply',
    date: '2026-12-26',
    version: '1.4.244',
    title: '近期更新',
    summary:
      '大幅加快发消息后看到 AI 第一行字回复的速度，减少发消息前的多余等待与重复检测，整体对话响应更跟手。',
    groups: [
      {
        kind: 'features',
        title: '体验优化',
        entries: [
          {
            lead: '发消息后更快看到第一行回复',
            text: 'AI 一开始吐字就会立刻显示在对话里，不再先等一小会儿才一起出现，聊起来更即时顺滑。'
          },
          {
            lead: '减少提问前的多余等待与重复读取',
            text: '新开对话或连续发问时，省去不必要的重复设置确认和本地配置反复读取，发出消息后响应更快。'
          },
          {
            lead: '代理通道回复更即时、网络检测更省时',
            text: '开启网络保护与代理通道时，AI 回复会边收边显示，同时减少重复的网络环境检查；修改代理或防护设置后也会立刻重新核验。'
          }
        ]
      }
    ]
  },
  {
    id: 'release-1.4.243-deepseek-provider-send-fix',
    date: '2026-12-26',
    version: '1.4.243',
    title: '近期更新',
    summary:
      '修复切换 DeepSeek 第三方服务商后发送消息立即报错、无法对话的问题，现在选好服务商和模型就能直接正常聊天。',
    groups: [
      {
        kind: 'fixes',
        title: '问题修复',
        entries: [
          {
            lead: '修复切换 DeepSeek 第三方服务商后无法发送消息的问题',
            text: '选中 DeepSeek 的第三方服务商和模型发送消息时，不再突然弹出准备失败的红字提示，发出的消息会直接正常送达并获得回复。'
          }
        ]
      }
    ]
  },
  {
    id: 'release-1.4.242-model-and-provider-picker-fixes',
    date: '2026-12-26',
    version: '1.4.242',
    title: '近期更新',
    summary:
      '修复切换模型和选择服务商时容易弹回原选项、已有对话里切换不生效以及列表顶部第一项被遮挡裁切的问题，让选模型与切渠道一次点准、立刻生效。',
    groups: [
      {
        kind: 'fixes',
        title: '问题修复',
        entries: [
          {
            lead: '修复切换服务商后自动弹回原选项的问题',
            text: '在模型菜单里把 DeepSeek 切换到不同的第三方服务商或切回「客户端当前配置」时，现在会稳稳停留在你选中的渠道上，不会再切完又自己跳回去。'
          },
          {
            lead: '修复已有对话中切换服务商不生效的问题',
            text: '在已经聊起来的对话里更换 DeepSeek 服务商或切回默认配置后，下一条消息就会立刻按新选的服务商发送，不再继续沿用旧渠道。'
          },
          {
            lead: '修复模型与服务商列表顶部第一项被裁切的问题',
            text: '展开「选择提供商」和模型列表时，最顶部的第一项现在完整清晰可见，不再被上方边缘挡住一半；左侧品牌栏也会随当前选中的模型同步高亮。'
          }
        ]
      }
    ]
  },
  {
    id: 'release-1.4.241-deepseek-relay-call-and-label-fixes',
    date: '2026-12-26',
    version: '1.4.241',
    title: '近期更新',
    summary:
      '修复切换 DeepSeek 第三方中转渠道后发送消息立即失败的问题，并让模型名称、切换提示以及开启安全防护时的连接体验都更加顺畅可靠。',
    groups: [
      {
        kind: 'fixes',
        title: '问题修复',
        entries: [
          {
            lead: '修复切换 DeepSeek 第三方中转渠道后发消息立即失败',
            text: '在 CC Switch 里切换到自定义 DeepSeek 中转服务后，现在可以直接顺畅对话，不再刚发消息就立刻中断；开启安全防护模式时也会正确带上接口密钥，不再误报验证失败。'
          },
          {
            lead: '修复模型名称与切换提示出现多余编码的问题',
            text: '底部按钮、模型选择列表和对话中的模型切换提示，现在都会统一展示干净直观的模型名称，不再把带括号或带斜杠的原始标识直接露在界面上。'
          },
          {
            lead: '启动中断时自动清理临时配置文件',
            text: '切换服务商过程中若遇到启动失败或被安全防护拦截，临时生成的配置文件会立刻自动清除，不留多余残留。'
          }
        ]
      }
    ]
  },
  {
    id: 'release-1.4.240-model-picker-single-line',
    date: '2026-12-26',
    version: '1.4.240',
    title: '近期更新',
    summary:
      '输入框底部的模型选择按钮恢复清爽单行样式，界面更紧凑省空间；鼠标移上去或点开列表依然能看到完整的服务商与账号信息。',
    groups: [
      {
        kind: 'fixes',
        title: '体验优化',
        entries: [
          {
            lead: '底部模型选择按钮恢复清爽单行显示',
            text: '隐藏了按钮下方占位置的服务商与账号小字副行，让底部输入区更简洁利落；需要查看当前走的是哪家服务商或哪个账号时，把鼠标移到按钮上或点开选择器即可一眼看全。'
          }
        ]
      }
    ]
  },
  {
    id: 'release-1.4.239-deepseek-provider-picker-fixes',
    date: '2026-12-25',
    version: '1.4.239',
    title: '近期更新',
    summary:
      '修复「选择提供商」弹窗顶部 DeepSeek 图标重复显示的问题，并解决部分 DeepSeek 中转渠道被误判为不可用而无法切换的情况。',
    groups: [
      {
        kind: 'fixes',
        title: '问题修复',
        entries: [
          {
            lead: '修复「选择提供商」顶部 DeepSeek 筛选图标重复',
            text: '打开「选择提供商」弹窗时，顶部筛选栏现在只会显示一个 DeepSeek 图标，不再出现两个一模一样的图标并排占位置。'
          },
          {
            lead: '修复部分 DeepSeek 第三方中转渠道被误判为不可用',
            text: '在 CC Switch 里配好的 DeepSeek 第三方中转渠道（包括采用兼容接口的服务）现在能被正常识别并直接点选切换，不再误报不可用而挡住使用。'
          }
        ]
      }
    ]
  },
  {
    id: 'release-1.4.238-network-proxy-app-icon',
    date: '2026-12-25',
    version: '1.4.238',
    title: '近期更新',
    summary:
      '右侧「网络」面板顶部现在会自动认出你正在用的代理软件并显示它的真实应用图标，一眼就能看清当前走的是哪款代理工具。',
    groups: [
      {
        kind: 'features',
        title: '新增与升级',
        entries: [
          {
            lead: '右侧「网络」面板自动显示当前代理软件真实图标',
            text: '连接本机代理时，面板左上角会自动识别并换上当前代理软件（如 FlClash、Clash Verge、Surge、Shadowrocket 等）的真实图标，鼠标移上去即可看到对应的软件名称；未开启代理或切换直连时自动恢复默认图标。'
          }
        ]
      }
    ]
  },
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
  ...LOCAL_CHANGELOG_ARCHIVE_BATCHES
]

export const DEFAULT_LOCAL_CHANGELOG_VERSION = LOCAL_CHANGELOG_BATCHES[0]?.version ?? '1.4.243'
