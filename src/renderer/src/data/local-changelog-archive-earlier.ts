import type { LocalChangelogBatch } from './local-changelog'
import { LOCAL_CHANGELOG_EARLIEST_ARCHIVE_BATCHES } from './local-changelog-archive-earliest'

export const LOCAL_CHANGELOG_EARLIER_ARCHIVE_BATCHES: readonly LocalChangelogBatch[] = [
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
  ...LOCAL_CHANGELOG_EARLIEST_ARCHIVE_BATCHES
]
