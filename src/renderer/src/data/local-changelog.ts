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
  {
    id: 'release-1.4.248-all-agents-quota-limits',
    date: '2026-12-27',
    version: '1.4.248',
    title: '近期更新',
    summary:
      '全部智能体统一支持查看账号额度与限额状态，额度快用完时自动提醒并支持切换备用账号，走自定义密钥或中转渠道时不再被官方订阅限额误拦。',
    groups: [
      {
        kind: 'features',
        title: '新增与修复',
        entries: [
          {
            lead: '全部智能体统一支持查看额度与重置时间',
            text: '输入 /usage 或在状态栏与模型菜单中，现在除 Codex 外，也支持查看 Claude、Antigravity、Grok、DeepSeek、OpenCode、MiniMax、ZCode、Cursor、Kimi 的剩余额度、重置倒计时与按量计费状态，并在额度耗尽时推荐有余量的备用账号。'
          },
          {
            lead: '走自定义密钥或中转渠道时不再被官方限额误拦',
            text: '使用自定义密钥或中转按量计费聊天时，不会再因为官方订阅额度用完而误锁续聊，查看用量时也会直接显示为按量计费；同时修复短暂刷新失败或重启后部分额度与余额显示丢失的问题。'
          }
        ]
      }
    ]
  },
  {
    id: 'release-1.4.247-token-savings-faster-prewarm-and-computer-use',
    date: '2026-12-27',
    version: '1.4.247',
    title: '近期更新',
    summary:
      '大幅节省连续对话时的额度消耗，让切回旧标签页与群聊发消息响应更快、等待提示更自然，同时修复桌面操控插件找不到程序或无法正常启用的问题。',
    groups: [
      {
        kind: 'fixes',
        title: '问题修复',
        entries: [
          {
            lead: '大幅节省 Codex 与 Antigravity 连续聊天的额度消耗',
            text: '聊多轮时不再把同一份项目背景每句话重复发给模型，没有新内容就不额外附加，并避免单人对话反复回传自己的旧记录，明显减少长对话的额度浪费。'
          },
          {
            lead: '修复桌面操控插件（Cua Driver / Computer Use）找不到程序或无法启用',
            text: '安装 CuaDriver 应用后无需手动配置系统路径即可直接识别并启用，同时优先尊重你自己配置好的自定义启动脚本，并在开启代理或安全隔离时保持本机控制连接畅通。'
          }
        ]
      },
      {
        kind: 'features',
        title: '体验优化',
        entries: [
          {
            lead: '切回旧标签页、点击输入框与机器人群聊发消息更跟手',
            text: '切换回已打开的对话标签页、点击输入框或打字时，后台会按你当前选好的模型和思考档位提前做好准备，减少切回来发消息时的等待卡顿。'
          },
          {
            lead: '等待与思考提示文案更自然顺眼',
            text: '全面打磨各智能体等待、思考、回复与执行步骤的提示语，去掉生硬的「等待模型响应」等字样，中英文界面显示更加一致顺畅。'
          }
        ]
      }
    ]
  },
  {
    id: 'release-1.4.246-claude-account-safety-and-stability',
    date: '2026-12-27',
    version: '1.4.246',
    title: '近期更新',
    summary:
      '全面升级 Claude 账号稳号保护与长对话稳定体验：默认开启轻守护减少多余上报，支持一键锁定固定代理节点与电脑休眠后自动重检，并为多账号提供独立干净环境、本机残留一键备份清理和实时风险提醒。',
    groups: [
      {
        kind: 'features',
        title: '新增与升级',
        entries: [
          {
            lead: '默认开启账号轻守护，减少多余上报与频繁查额度',
            text: '不再每隔一分钟在后台主动查一次额度，改为在正常聊天时顺带更新；开启托管代理时默认自动拦截多余的数据上报，并同步出口时区与语言，不用开重隔离也能稳用账号。'
          },
          {
            lead: '支持一键锁定代理节点，电脑休眠唤醒与切号更稳',
            text: '右侧「网络」面板可自动识别本机代理软件，一键把自动切换的线路固定在当前节点，减少聊到一半掉线；电脑合盖休眠、唤醒恢复或切换 Claude 账号时，会自动清理旧连接并重新核验出口线路。'
          },
          {
            lead: '多账号独立干净环境、一键清理本机残留与实时风险提醒',
            text: '每个 Claude 账号默认使用彼此隔离的干净配置目录，不会把本机旧账号痕迹混在一起；「网络」面板设置里新增本机残留体检，清理前先自动备份，同时在对话期间持续留意直连漏网和同线路多号并发并及时给出提醒。'
          }
        ]
      }
    ]
  },
  {
    id: 'release-1.4.245-faster-reply-and-live-thinking',
    date: '2026-12-27',
    version: '1.4.245',
    title: '近期更新',
    summary:
      '进一步缩短发消息后看到 AI 开始回应的等待时间：打字时提前做好对话准备、思考过程实时展示最新进展，并让连续对话复用连接的同时严格隔离不同账号与代理线路。',
    groups: [
      {
        kind: 'features',
        title: '体验优化',
        entries: [
          {
            lead: '打字时提前准备对话，发消息响应更快',
            text: '在输入框开始打字时，后台会自动做好对话准备并记住本地工具版本，发出消息后能更快看到 AI 回应；本地工具升级后也会自动重新识别，不会沿用旧结果。'
          },
          {
            lead: '思考过程实时预览，不再对着空白干等',
            text: 'AI 正在思考整理思路时，页面上会实时滚动显示最新的思考进展，不用等整段回复出来才看到动静。'
          },
          {
            lead: '连续请求复用连接，多账号与切换代理更安全',
            text: '开启托管网络通道时，连续对话可复用已建好的连接以减少重复等待；不同账号和不同代理线路之间完全隔离，更换代理设置后会立刻清理旧连接并准确更新右侧网络记录。'
          }
        ]
      }
    ]
  },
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
  ...LOCAL_CHANGELOG_ARCHIVE_BATCHES
]

export const DEFAULT_LOCAL_CHANGELOG_VERSION = LOCAL_CHANGELOG_BATCHES[0]?.version ?? '1.4.250'
