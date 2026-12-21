export type ChangelogEntry = {
  lead?: string
  text: string
}

export type LocalChangelogBatch = {
  id: string
  wave: string
  date: string
  version: string
  title: string
  summary: string
  entries: readonly ChangelogEntry[]
}

/** Built-in release history, newest first; always available offline and on local builds. */
export const LOCAL_CHANGELOG_BATCHES: readonly LocalChangelogBatch[] = [
  {
    id: 'wave-19',
    wave: 'Wave 19',
    date: '2026-12-21',
    version: '1.4.217',
    title: '历史思考块活跃态收口与 Antigravity 透明文件胶囊',
    summary: '修复历史思考块残留运行中三点动效，Antigravity 文件胶囊改为极简透明无底色。',
    entries: [
      {
        lead: '历史思考块活跃态',
        text: '修复历史思考块在后续正文、工具运行或新思考出现后仍残留运行中三点/点阵动效（BUG-067）。'
      },
      {
        lead: 'Antigravity 文件胶囊',
        text: 'Antigravity 工具行、差异卡片与正文文件胶囊改为方案 A 极简透明无底色，仅在悬停时微亮。'
      }
    ]
  },
  {
    id: 'wave-18',
    wave: 'Wave 18',
    date: '2026-12-21',
    version: '1.4.217',
    title: '八项已审查功能与修复统一合入',
    summary:
      '合入无卡片重试提示、Worker 句柄结算、Token 消耗明细、内嵌预览放大、Bot 弹窗布局、自动关闭倒计时恢复、Antigravity 实时预览与侧边栏提供商图标。',
    entries: [
      {
        lead: '无卡片报错与重试',
        text: '聊天消息体直接展示无卡片错误与瞬态自动重试提示，支持手动重试和切换账号或模型。'
      },
      {
        lead: '已退出 Worker 结算',
        text: '修复已退出孤儿 Worker 句柄残留 active 并虚占侧边栏进行中计数（BUG-062）。'
      },
      {
        lead: 'Token 消耗明细',
        text: '新增 Token 消耗明细视图，支持按时间范围、订阅或 API 计费来源与供应商筛选。'
      },
      {
        lead: '内嵌预览放大',
        text: '聊天内嵌可视化支持点击放大与全屏查看，内部图片点击可打开大图 Lightbox（BUG-063）。'
      },
      {
        lead: 'Bot 设置弹窗',
        text: '修复 Bot 设置「API 提供商与模型」三栏选择器名称挤压截断（BUG-064）。'
      },
      {
        lead: '子会话自动关闭',
        text: '恢复子会话完成后 2 分钟倒计时自动关闭，并恢复可见窗口失焦轮询（BUG-065）。'
      },
      {
        lead: 'Antigravity 实时预览',
        text: '优化 Antigravity 运行中 2–3 行实时流式预览与明确阶段秒数（BUG-066）。'
      },
      {
        lead: '侧边栏提供商图标',
        text: '侧边栏 Bot 名称后显示对应提供商的透明品牌图标。'
      }
    ]
  },
  {
    id: 'wave-17',
    wave: 'Wave 17',
    date: '2026-12-21',
    version: '1.4.217',
    title: 'Antigravity 初版聊天 UI 恢复与历史活动步骤修复',
    summary: '恢复初版 Antigravity 聊天界面，修正历史活动步骤重复耗时与运行态残留。',
    entries: [
      {
        lead: 'Antigravity 初版 UI',
        text: '恢复 2026-12-07 初版 Antigravity 聊天 UI，并支持 antigravity-cli / agy 映射到同一经典界面。'
      },
      {
        lead: '历史活动步骤',
        text: '修复历史活动步骤重复显示耗时与运行态残留（BUG-061），各分段只显示自身耗时且仅活跃尾行保持运行中。'
      }
    ]
  },
  {
    id: 'wave-16',
    wave: 'Wave 16',
    date: '2026-12-21',
    version: '1.4.217',
    title: 'Claude 网络模式保留、子会话关闭页修复与启动更新日志',
    summary: '保留用户显式网络选择，修正子会话关闭页绑定，并在每次启动显示更新日志卡片。',
    entries: [
      {
        lead: 'Claude 网络模式',
        text: '启动时不再强制迁移覆盖用户显式选择的「沿用当前网络设置」或「直接连接」。'
      },
      {
        lead: '子会话关闭页',
        text: '已关闭状态页绑定到对应聊天，并兼容已退役布局下的空面板与休眠标签场景。'
      },
      {
        lead: '启动更新日志卡片',
        text: '左下角非阻塞更新日志卡片支持每次显示、仅更新时、关闭自动三态开关，并内置离线更新记录。'
      }
    ]
  },
  {
    id: 'wave-15',
    wave: 'Wave 15',
    date: '2026-12-21',
    version: '1.4.217',
    title: 'DeepSeek 状态栏与 Antigravity 凭据槽位',
    summary: '统一 DeepSeek 活动状态配色并加固 Antigravity 登录与凭据保存。',
    entries: [
      {
        lead: 'DeepSeek 运行状态栏',
        text: '统一 DeepSeek 活动提示的中性色，实时预览与收起状态保持一致。'
      },
      {
        lead: 'Antigravity 凭据槽位',
        text: '统一登录会话凭据槽位并加固登录参数，代理异常时 Google 登录不再被中断。'
      },
      {
        lead: 'OpenAI 额度图标',
        text: '账号与额度卡片复用统一的 OpenAI 图标。'
      }
    ]
  },
  {
    id: 'wave-14',
    wave: 'Wave 14',
    date: '2026-12-19',
    version: '1.4.217',
    title: 'TCode 全界面主题同步与思考等级修复',
    summary: 'TCode 主题随工作台同步，思考等级切换与动效衔接更顺畅。',
    entries: [
      {
        lead: 'TCode 全工作台主题',
        text: 'TCode 模式的编辑器、终端与侧栏随应用主题同步切换。'
      },
      {
        lead: '思考等级切换',
        text: '修复模型旁思考等级切换后不同步的问题，历史记录与统一 WorkLog 正确衔接。'
      },
      {
        lead: '思考动效',
        text: '升级 Claude 三点轨道与 Codex Thinking Orbs，阶段感知图标随状态平滑变化。'
      }
    ]
  },
  {
    id: 'wave-13',
    wave: 'Wave 13',
    date: '2026-12-17',
    version: '1.4.217',
    title: 'Worker 额度智能切换与环境检测一键恢复',
    summary: '工作者额度耗尽时按策略自动交接，环境检测页集中处理缺失项。',
    entries: [
      {
        lead: 'Worker 额度智能切换',
        text: '支持智能切换、总是自动切换、总是提醒我选三档策略，并可自由选择提供商、账号、模型与思考等级。'
      },
      {
        lead: '环境检测一键恢复',
        text: '按 1:1 方案还原环境检测页，检测结果与修复入口集中展示。'
      }
    ]
  },
  {
    id: 'wave-12',
    wave: 'Wave 12',
    date: '2026-12-17',
    version: '1.4.217',
    title: '聊天排版方案 B',
    summary: '聊天字号阶梯与字体栈精调，长对话层级更清晰。',
    entries: [
      {
        lead: '聊天排版',
        text: '调整摘要、预览与正文字号阶梯和字体栈，阅读节奏更稳定。'
      }
    ]
  },
  {
    id: 'wave-11',
    wave: 'Wave 11',
    date: '2026-12-17',
    version: '1.4.217',
    title: '网络与代理、设置页重组与内存优化',
    summary: '新增结构化代理表格与清晰设置入口，继续降低空载资源占用。',
    entries: [
      {
        lead: '网络与代理',
        text: '设置页新增「网络与代理」一级入口，内置 SwitchyOmega 结构化代理表格、认证锁、SOCKS 远程 DNS 与不代理地址列表。'
      },
      {
        lead: '设置页 5 组 15 入口',
        text: '重新归类常用设置入口，「隐私与高级」不再重复展示代理设置。'
      },
      {
        lead: '空载内存瘦身二期',
        text: '窗口失焦时停用终端 WebGL 光标闪烁与像素宠物重绘，显著降低 GPU 与 Utility 内存占用。'
      }
    ]
  },
  {
    id: 'wave-10',
    wave: 'Wave 10',
    date: '2026-12-17',
    version: '1.4.217',
    title: 'TCode OpenIDEA 还原与渲染优化',
    summary: 'TCode 深度还原 OpenIDEA 工作台，并完成空载内存与活动流优化。',
    entries: [
      {
        lead: 'TCode 深度还原 OpenIDEA',
        text: '还原 OpenIDEA 布局与数据库查看器，内置 10 套代码主题。'
      },
      {
        lead: '空载内存与渲染优化',
        text: '优化主进程、渲染器与 GPU 的闲置开销，活动流合并为单行并平滑收起。'
      },
      {
        lead: '会话隔离与巡视提示',
        text: 'Codex 会话隔离方案落地，Bot 巡视默认关闭并按需显示额度提示。'
      }
    ]
  }
]

export const DEFAULT_LOCAL_CHANGELOG_VERSION = LOCAL_CHANGELOG_BATCHES[0]?.version ?? '1.4.217'
