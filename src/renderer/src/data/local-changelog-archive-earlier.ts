import type { LocalChangelogBatch } from './local-changelog'
import { LOCAL_CHANGELOG_EARLIEST_ARCHIVE_BATCHES } from './local-changelog-archive-earliest'

export const LOCAL_CHANGELOG_EARLIER_ARCHIVE_BATCHES: readonly LocalChangelogBatch[] = [
  {
    id: 'release-1.4.226-shield-close-sync-grok-and-host-switch',
    date: '2026-12-24',
    version: '1.4.226',
    title: '近期更新',
    summary:
      '本次更新集中修好了网络与隔离的 5 项使用问题：防护弹窗可以直接关闭、与右侧网络面板实时同步、Grok 输入框补齐防护按钮、开启隔离后 Grok 和 Antigravity 都能正常启动对话，切回本机后已有对话也会自动切回并弹出提示。',
    groups: [
      {
        kind: 'fixes',
        title: '问题修复',
        entries: [
          {
            lead: '防护弹窗可直接关闭，与右侧网络面板实时同步',
            text: '「网络与隔离」弹窗新增直观的「关闭防护」选项和快捷按钮，在右侧网络面板取消「完全隔离」后，底部输入框状态会立刻同步更新，不再残留绿色「已防护」。'
          },
          {
            lead: 'Grok 聊天输入框补齐防护按钮',
            text: 'Grok 聊天页面输入框左下角现在和其他智能体一样显示「网络与隔离」入口，随时可查看或切换防护状态。'
          },
          {
            lead: '修复隔离模式下 Grok 启动失败与 Antigravity 路径报错',
            text: '开启防护或完全隔离后，Grok 不再启动秒退，Antigravity 也能正确访问项目目录，不再报找不到目录。'
          },
          {
            lead: '切回本机或关闭隔离后自动生效并提醒',
            text: '从「完全隔离」切回「透明观测」或关闭防护时，已有对话会自动切回本机运行并弹出提示，无需重启应用或重开对话。'
          }
        ]
      }
    ]
  },
  {
    id: 'release-1.4.225-grok-chat-and-sidebar-fix',
    date: '2026-12-24',
    version: '1.4.225',
    title: '近期更新',
    summary:
      '本次更新把 Grok 聊天换成更简洁的交互：思考时能看到动态进度和实时用时，工具过程也不再套外框。同时修好了顶栏右上角右侧边栏按钮点不动、输入框里的提供商显示，以及设置页里重复出现的提供商。',
    groups: [
      {
        kind: 'features',
        title: '新增功能',
        entries: [
          {
            lead: 'Grok 聊天换成更简洁的交互',
            text: '思考过程会以九宫格一样的动态进度显示，并实时计时。执行过的工具按没有外框的一行行展开，跟着看更直接。'
          }
        ]
      },
      {
        kind: 'fixes',
        title: '问题修复',
        entries: [
          {
            lead: '顶栏右上角的右侧边栏按钮可以点了',
            text: '右上角用来打开或收起右侧边栏的按钮不再被挡住，点一下就会切换。'
          },
          {
            lead: '输入框正确显示当前提供商，长模型名会省略',
            text: '输入框里能看到正在使用的提供商。模型名字太长时会自动省略，不再把这一行撑乱。'
          },
          {
            lead: '设置里不再重复列出 Grok 提供商',
            text: '「AI 提供商账户」里同一个 Grok 不再出现两次，每个提供商只保留一行。'
          }
        ]
      }
    ]
  },
  {
    id: 'release-1.4.224-grok-accounts-network-and-commands',
    date: '2026-12-24',
    version: '1.4.224',
    title: '近期更新',
    summary:
      '本次更新支持 Grok 多账号一键登录和模型选择，右侧网络面板会自动藏起还没联网的智能体，Antigravity 聊天里的执行指令也默认收起，更省空间。',
    groups: [
      {
        kind: 'features',
        title: '新增功能',
        entries: [
          {
            lead: 'Grok 可以一键登录多个账号并切换模型',
            text: '设置里可以添加、重命名、切换和移除多个 Grok 账号，登录一次就能来回使用。聊天时也可以直接挑选要用的 Grok 模型。'
          },
          {
            lead: '右侧网络面板自动隐藏还没联网的智能体',
            text: '还没有产生流量、请求或连接的智能体不再占着列表，只有真正连过网的才会显示。如果一个都还没连上，会看到一句说明。'
          },
          {
            lead: 'Antigravity 聊天里的执行指令默认收起',
            text: 'Antigravity 对话中执行过的指令默认只显示摘要和状态，点开才看完整内容。手动展开或收起后会记住，后面的更新不会把它重新撑开。'
          }
        ]
      }
    ]
  },
  {
    id: 'release-1.4.223-network-connection-detail',
    date: '2026-12-24',
    version: '1.4.223',
    title: '近期更新',
    summary: '本次更新让右侧网络面板可以点开最新连接看完整详情，地区也改成一眼能懂的中文名称。',
    groups: [
      {
        kind: 'features',
        title: '新增功能',
        entries: [
          {
            lead: '点击最新连接即可展开完整详情',
            text: '在右侧「网络」面板里，点一下「最新连接」中的任意一行，就能在原地看到完整域名、归属、是走代理还是直连、出口地区、请求次数、流量和最近连接时间。再点一次收起，点另一行会切到那一条。'
          },
          {
            lead: '完整域名可以一键复制',
            text: '展开后域名不再被截断，旁边有「复制域名」按钮。复制成功后，按钮会短暂显示「已复制」。'
          },
          {
            lead: '地区显示改成直观的中文名称',
            text: '连接行末尾不再显示两位字母代码，而改成「西班牙」这类中文地区名。认不出来的地区会显示「未知地区」。'
          }
        ]
      }
    ]
  },
  {
    id: 'release-1.4.222-shield-popover-close',
    date: '2026-12-24',
    version: '1.4.222',
    title: '近期更新',
    summary: '本次更新让防护弹窗可以明确关掉，关掉后主界面马上能继续操作。',
    groups: [
      {
        kind: 'fixes',
        title: '问题修复',
        entries: [
          {
            lead: '防护弹窗右上角增加关闭按钮',
            text: '点开输入框盾牌后，弹窗右上角有一枚清晰的「×」。点它、点弹窗外面、按 Esc，或再点一次盾牌，都能把弹窗收起。'
          },
          {
            lead: '关掉弹窗后输入框立刻恢复可点',
            text: '弹窗收起后不再挡住主界面，输入框和发送按钮马上可以继续使用。窗口比较窄时，弹窗也会收在屏幕里面，不再撑出去。'
          },
          {
            lead: '防泄漏和清理弹窗同样可以关闭',
            text: '防泄漏提示和清理确认弹窗的标题旁也补上了同样的关闭按钮，点一下就能收起。'
          }
        ]
      }
    ]
  },
  {
    id: 'release-1.4.221-shield-auth-sync-and-guide',
    date: '2026-12-23',
    version: '1.4.221',
    title: '近期更新',
    summary: '本次更新优化了「完全隔离」与网络引导体验。',
    groups: [
      {
        kind: 'fixes',
        title: '问题修复',
        entries: [
          {
            lead: '开启「完全隔离」后不再提示未登录',
            text: '打开完全隔离时，会自动把当前已登录的账号同步进隔离环境，发消息时不用再重新登录，也不会再弹出「尚未登录」的提示。'
          },
          {
            lead: '点击输入框盾牌即可快捷切换防护模式',
            text: '恢复盾牌图标的快捷引导弹窗，可以一键在「透明观测」和「完全隔离」之间切换，也能直接打开右侧的网络面板查看实时连接。'
          },
          {
            lead: '盾牌颜色与网络状况保持一致',
            text: '盾牌图标只在网络真正异常时才亮起警示色，正常连接时不再误显示警告。'
          },
          {
            lead: '「最新连接」列表更干净',
            text: '列表会自动过滤掉程序内部探测用的小连接，只显示真正有意义的网络访问。'
          },
          {
            lead: '「完全隔离」开关说明与实际生效时机一致',
            text: '开关下方的说明文字现在准确写明：改动会在下次对话开始时生效。'
          }
        ]
      }
    ]
  },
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
  },
  {
    id: 'release-1.4.217-footer-failed-dispatch-count',
    date: '2026-12-22',
    version: '1.4.217',
    title: '近期更新',
    summary: '本次更新带来的问题修复。',
    groups: [
      {
        kind: 'fixes',
        title: '问题修复',
        entries: [
          {
            lead: '修复底部状态栏仍显示已解决的历史失败红点',
            text: '后台任务经重试或接棒最终成功，以及对应任务已完成后，底部状态栏不再继续挂着旧的「X 个失败」红点提醒，仅保留真正尚未处理的异常。'
          }
        ]
      }
    ]
  },
  {
    id: 'release-1.4.217-usage-accounting-and-context-opt',
    date: '2026-12-22',
    version: '1.4.217',
    title: '近期更新',
    summary: '本次更新带来的问题修复与性能优化。',
    groups: [
      {
        kind: 'fixes',
        title: '问题修复',
        entries: [
          {
            lead: '修复用量统计与费用偏高或显示异常的问题',
            text: '修正部分服务商缓存命中与常规输入分别计数的统计口径，消除分叉会话重复累计和思考用量重复计算。'
          }
        ]
      },
      {
        kind: 'features',
        title: '性能优化',
        entries: [
          {
            lead: '减少长对话每轮重复发送的系统提示开销',
            text: '会话规则未变化时不再每轮重复附带，降低长对话输入 Token 消耗。'
          }
        ]
      }
    ]
  },
  {
    id: 'release-1.4.217-local-translation-download-and-needs-you-bar',
    date: '2026-12-22',
    version: '1.4.217',
    title: '近期更新',
    summary: '本次更新带来的问题修复。',
    groups: [
      {
        kind: 'fixes',
        title: '问题修复',
        entries: [
          {
            lead: '修复本机翻译一键安装提示网络连接失败的问题',
            text: '更新全档位翻译模型下载地址并自动跟随系统网络代理，高精度版及其他档位均可顺畅下载安装。'
          },
          {
            lead: '修复输入框上方「需你确认」横条过宽且遮挡小宠物的问题',
            text: '提醒横条现与下方居中输入框对齐，并自动为小宠物留出顶部空间，不再遮挡穿帮。'
          }
        ]
      }
    ]
  },
  ...LOCAL_CHANGELOG_EARLIEST_ARCHIVE_BATCHES
]
