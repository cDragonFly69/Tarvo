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
  },
  {
    id: 'release-1.4.217-shield-vm-isolation-and-restart-banner-fix',
    date: '2026-12-22',
    version: '1.4.217',
    title: '近期更新',
    summary: '本次更新带来的新功能和已修复的问题。',
    groups: [
      {
        kind: 'features',
        title: '新增功能',
        entries: [
          {
            lead: '防泄漏「极限隔离」档位',
            text: '新增轻量虚拟环境隔离模式，仅向隔离环境开放当前项目目录，宿主机个人文件与环境信息完全不可见，并复用多节点代理与断网熔断保护。'
          }
        ]
      },
      {
        kind: 'fixes',
        title: '问题修复',
        entries: [
          {
            lead: '修复重启后仍误报「应用文件已更新」提示',
            text: '解决了重新打开应用后顶部重启横幅误弹的问题，现在仅在实际发生应用文件更新时才提示。'
          }
        ]
      }
    ]
  },
  {
    id: 'release-1.4.217-shield-skills-usage-quota',
    date: '2026-12-22',
    version: '1.4.217',
    title: '近期更新',
    summary: '本次更新带来的新功能和已修复的问题。',
    groups: [
      {
        kind: 'features',
        title: '新增功能',
        entries: [
          {
            lead: '全新防泄漏盾牌面板与隐私保护',
            text: '输入框底部防泄漏盾牌全面覆盖全部主流模型引擎，支持实时查看出口地区与防泄漏体检、多代理节点管理与账号独立绑定、屏蔽个人桌面/历史等隐私目录并自动对齐出口时区，支持一键复制脱敏诊断报告。'
          },
          {
            lead: 'Skill 使用统计与吃灰排查',
            text: '用量统计弹窗新增「Skill 统计」页签，可按时间、引擎与触发方式查看调用趋势和排行，列出长期未使用的 Skill 并支持一键定位目录或导出数据。'
          },
          {
            lead: '单会话用量与费用明细',
            text: '点击聊天底栏用量指标可查看当前会话按模型拆分的 Token、缓存命中率、输出速率与估算费用，支持自定义模型单价。'
          }
        ]
      },
      {
        kind: 'fixes',
        title: '问题修复',
        entries: [
          {
            lead: '修复左侧额度只显示单一账号问题',
            text: '左下角额度微胶囊现自动跟随当前会话供应商，悬停或固定速览卡时同时展示全部已登录供应商的活跃账号额度与重置时间。'
          }
        ]
      }
    ]
  },
  {
    id: 'release-1.4.217-app-restart-banner',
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
            lead: '应用更新后顶部一键重启提示',
            text: '当本地应用文件完成覆盖更新时，顶部会自动显示温和提示并支持「立即重启」，避免旧窗口继续读取旧文件出现报错。'
          }
        ]
      }
    ]
  },
  {
    id: 'release-1.4.217-wave22',
    date: '2026-12-21',
    version: '1.4.217',
    title: '近期更新',
    summary: '本次更新带来的新功能和已修复的问题。',
    groups: [
      {
        kind: 'features',
        title: '新增功能',
        entries: [
          {
            lead: '更清爽的正文排版与文件链接',
            text: '聊天里的文件引用改成无框彩色小图标和深青色可点击文件名，和普通代码片段一眼就能区分；正文行距、顶部滚动渐隐、悬浮磨砂“滚动到底部”按钮和大圆角输入框也更舒服，侧边栏换成柔和的冷灰紫色。'
          },
          {
            lead: '左下角额度三层交互',
            text: '鼠标轻停在左下角的小额度标记上，就能查看当前账号的 5 小时和每周额度及重置时间；可以一键固定速览，也可以顺手展开完整的切换账号面板。'
          },
          {
            lead: '本地防泄漏保护',
            text: '增加系统级文件和网络隔离保护，可绑定多个节点账号、拦截异常网络出口，并在断网时自动停止受保护的操作，减少本地敏感凭据外泄的风险。'
          }
        ]
      },
      {
        kind: 'fixes',
        title: '问题修复',
        entries: [
          {
            lead: '合并重复的思考过程',
            text: '展开工作步骤时，连续结束的思考过程会合并成一行，并显示段数和第一句摘要；点击后仍可按顺序展开查看，不再刷屏。'
          }
        ]
      }
    ]
  },
  {
    id: 'release-1.4.217',
    date: '2026-12-21',
    version: '1.4.217',
    title: '近期更新',
    summary: '本次更新带来的新功能和已修复的问题。',
    groups: [
      {
        kind: 'features',
        title: '新增功能',
        entries: [
          {
            lead: '左下角额度微胶囊',
            text: '把左下角原来占几行的额度卡片缩小成一枚精致的小圆环，给左侧项目列表腾出更多空间，点一下就能展开切换账号和查看额度。'
          },
          {
            lead: '界面更清爽',
            text: '精简了子会话顶栏和输入框底栏，只留最常用的信息；右侧文件树默认把点文件和忽略目录折叠到底部一行，点一下就能展开。'
          },
          {
            lead: '更新提示更贴心',
            text: '更新日志改成通俗大白话，按新增功能和问题修复分组；默认只在有新版本时提示一次，不再每次打开都弹。'
          },
          {
            lead: 'Token 消耗明细',
            text: '新增用量明细页，可按时间范围、订阅或 API 计费和供应商查看消耗。'
          },
          {
            lead: '草图与图片放大看',
            text: '聊天里的草图和图片现在可以点开放大，也能全屏查看。'
          },
          {
            lead: '侧边栏品牌图标',
            text: '侧边栏里的 Bot 名称旁会显示对应的品牌图标，一眼就能认出是谁在干活。'
          },
          {
            lead: '实时进度预览',
            text: 'Bot 运行时会用两三行实时显示当前进度，并标出每个阶段用了多久。'
          },
          {
            lead: '启动更新日志',
            text: '新版本第一次打开时会自动弹出一张更新日志卡片，随时可在更新中心重新打开。'
          },
          {
            lead: 'TCode 全界面主题同步',
            text: 'TCode 模式的编辑器、终端和侧边栏会跟随应用主题一起切换。'
          },
          {
            lead: '额度智能切换',
            text: 'Bot 额度用完时可按智能切换、总是自动切换或总是提醒我选三种方式处理，并可自选提供商、账号、模型和思考等级。'
          },
          {
            lead: '网络与代理设置',
            text: '设置页新增「网络与代理」入口，支持代理表格、认证锁、SOCKS 远程 DNS 和不代理地址列表。'
          },
          {
            lead: '设置页更清晰',
            text: '常用设置重新归为 5 组 15 个入口，找起来更直接。'
          },
          {
            lead: '环境检测一键恢复',
            text: '环境检测页会把检测结果和修复入口集中展示，缺什么补什么。'
          },
          {
            lead: 'TCode 代码主题',
            text: 'TCode 还原了工作台布局并内置 10 套代码主题，还附带数据库查看器。'
          },
          {
            lead: '思考动效升级',
            text: 'Claude 和 Codex 的思考动效更顺滑，图标会随阶段自然变化。'
          },
          {
            lead: '聊天排版优化',
            text: '调整了聊天里摘要、预览和正文的字号与字体，长对话读起来更舒服。'
          },
          {
            lead: '更省内存',
            text: '窗口不在前台时会暂停终端光标闪烁等重绘，空闲时占用更低。'
          }
        ]
      },
      {
        kind: 'fixes',
        title: '问题修复',
        entries: [
          {
            lead: '报错与重试更清爽',
            text: '报错和自动重试提示直接显示在聊天里，重连成功自动消失，不再堆叠警告框；也可以手动重试或切换账号与模型。'
          },
          {
            lead: '恢复子会话 2 分钟自动关闭',
            text: '子会话完成后会重新按 2 分钟倒计时自动关闭，可见窗口失焦时也会继续检查。'
          },
          {
            lead: '修复设置弹窗文字截断',
            text: 'Bot 设置里的「API 提供商与模型」三栏选择器不再挤压、截断名称。'
          },
          {
            lead: '修复侧边栏进行中计数残留',
            text: '已经退出的任务不会再被算进侧边栏的进行中数量。'
          },
          {
            lead: '修复历史思考步骤动效残留',
            text: '历史记录里已经结束的思考步骤不会再一直显示进行中动画。'
          },
          {
            lead: 'Antigravity 文件引用更轻盈通透',
            text: '工具行、差异卡片和正文里的文件引用改为透明无底色，鼠标悬停时才轻微高亮。'
          },
          {
            lead: '修复历史活动步骤耗时',
            text: '历史活动步骤不再重复显示耗时，每段只显示自己的用时，也只有正在运行的最后一行显示运行中。'
          },
          {
            lead: '修复 Antigravity 界面',
            text: '恢复 Antigravity 初版聊天界面，不同启动方式都会进入同一个经典界面。'
          },
          {
            lead: '修复 Claude 网络设置被覆盖',
            text: '启动时不再强行改掉你手动选择的「沿用当前网络设置」或「直接连接」。'
          },
          {
            lead: '修复 DeepSeek 状态栏配色',
            text: 'DeepSeek 的运行提示统一为中性色，预览和收起后看起来一致。'
          },
          {
            lead: '修复 Google 登录中断',
            text: '代理异常时 Google 登录不再被打断。'
          },
          {
            lead: '修复思考等级切换不同步',
            text: '在模型旁切换思考等级后，界面和历史记录现在会同步更新。'
          }
        ]
      }
    ]
  }
]

export const DEFAULT_LOCAL_CHANGELOG_VERSION = LOCAL_CHANGELOG_BATCHES[0]?.version ?? '1.4.217'
