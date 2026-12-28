import type { LocalChangelogBatch } from './local-changelog'
import { LOCAL_CHANGELOG_EARLIEST_ARCHIVE_BATCHES } from './local-changelog-archive-earliest'

export const LOCAL_CHANGELOG_EARLIER_ARCHIVE_BATCHES: readonly LocalChangelogBatch[] = [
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
  {
    id: 'release-1.4.228-isolation-steward-and-grok-models',
    date: '2026-12-24',
    version: '1.4.228',
    title: '近期更新',
    summary:
      '开启「完全隔离」时，智能体管家留在本机继续调度工作区，项目工作区照常完全隔离；隔离环境里的 Claude 能找到项目，并带上常用开发工具。本机安装 Grok 后，模型菜单左侧会自动出现 Grok 和可用模型。',
    groups: [
      {
        kind: 'features',
        title: '新功能',
        entries: [
          {
            lead: '完全隔离时，管家留在本机，项目照常隔离',
            text: '开启「完全隔离」后，智能体管家继续在这台电脑上运行，方便调度工作区。项目里的对话仍进入完全隔离。防护说明会写清当前是哪一种。'
          },
          {
            lead: '隔离环境里的 Claude 能找到项目，并带上常用工具',
            text: 'Claude 会走隔离后的项目路径，不再把本机用户目录传进去。新的隔离环境带上 git、pnpm、代码搜索和 Python。已有旧环境会提示更新，点一次即可补齐。'
          }
        ]
      },
      {
        kind: 'fixes',
        title: '问题修复',
        entries: [
          {
            lead: '模型菜单自动识别并显示 Grok',
            text: '本机安装 Grok 后，模型菜单左侧会自动出现 Grok，右侧同步列出可用模型，可以搜索并一键切换。Grok 的模型只出现在 Grok 和「全部」里。选中之后，思考等级会和这个模型实际支持的档位对齐。'
          }
        ]
      }
    ]
  },
  {
    id: 'release-1.4.227-isolation-one-click-setup',
    date: '2026-12-24',
    version: '1.4.227',
    title: '近期更新',
    summary:
      '开启「完全隔离」时，如果隔离环境还需要配置或更新，现在可以直接看到按钮和实时进度，不用再停在一段文字提示上。',
    groups: [
      {
        kind: 'fixes',
        title: '问题修复',
        entries: [
          {
            lead: '「完全隔离」可以直接一键配置，并看到实时进度',
            text: '防护浮层和右侧网络面板都会显示「一键配置隔离环境」按钮，以及当前做到哪一步。如果本机已经装好虚拟环境工具，点选「完全隔离」时会自动开始配置。'
          }
        ]
      }
    ]
  },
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
  ...LOCAL_CHANGELOG_EARLIEST_ARCHIVE_BATCHES
]
