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
    id: 'release-1.4.217-model-selector-and-effort-slider',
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
            lead: '修复模型列表中部分模型无法点选的问题',
            text: '当前服务商下的可选模型不再在运行或排队时被误锁置灰，可正常选择和切换，同时仍安全拦截运行中跨服务商切换。'
          },
          {
            lead: '修复思考等级滑动条拖动时不实时显示档位的问题',
            text: '左右拖动滑块时上方档位文字会即时跟随变化，松手后平滑生效。'
          }
        ]
      }
    ]
  },
  {
    id: 'release-1.4.217-rust-gateway-lan-tls',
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
            lead: '修复局域网模型服务连接报 502 错误',
            text: '局域网内自建模型服务现可自动绕开系统代理直接连接，并支持加载本机自定义信任证书，解决部分局域网提供商无法对话的问题。'
          }
        ]
      }
    ]
  },
  {
    id: 'release-1.4.217-bottom-left-restart-and-shield-probe',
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
            lead: '修复防泄漏盾牌误判本机代理离线',
            text: '多源出口检测容错升级，正常运行的本机代理端口现可稳定识别在线并亮绿进入「防护中」，尚未检测时不再误亮红灯；未安装虚拟环境软件时直接提供一键下载引导。'
          },
          {
            lead: '新版本重启提醒移至左下角',
            text: '从顶栏移回左侧边栏左下角悬浮轻卡（紧贴头像与额度微环上方），不打扰主聊天与顶栏空间。'
          }
        ]
      }
    ]
  },
  {
    id: 'release-1.4.217-shield-foolproof-autoconfig',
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
            lead: '防泄漏盾牌一键自动配置与直白引导',
            text: '开启「标准防护」时若尚未添加线路，会自动识别本机运行中的代理端口并完成配置与出口检测；遇到未就绪或保护熔断时，界面会直接说明具体原因并提供「一键自动识别本机代理」「一键启动本机虚拟环境」「先用标准防护」等傻瓜式快捷按钮。'
          }
        ]
      }
    ]
  },
  {
    id: 'release-1.4.217-topbar-restart-pill-and-quota-switch',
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
            lead: '额度不足快捷切换面板升级',
            text: '对话触发额度不足时，可一键打开新版双标签切换面板（切换账号 / 换其他模型），支持实时搜索、按剩余额度自动推荐排序、已用尽账号防误选、刷新额度、添加新账号、键盘上下回车操作以及「切换后自动重试上一条」闭环。'
          },
          {
            lead: '新版本重启提醒改到顶栏右侧',
            text: '去掉占满顶部的通栏横幅，改为嵌入顶栏最右侧的精致「重启生效」小胶囊，不挤压页面空间，点一下即可重启生效。'
          }
        ]
      }
    ]
  },
  {
    id: 'release-1.4.217-shield-isolation-plain-ui',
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
            lead: '「完全隔离」升级与盾牌界面大白话优化',
            text: '安全防护弹窗全面改为通俗易懂的「关闭 / 标准防护 / 完全隔离」与一键说明，隐藏所有专业术语；「完全隔离」模式现支持透明加密流量接管、每账号独立固定设备标识以及隐藏本机用户名路径，进一步保护个人隐私。'
          }
        ]
      }
    ]
  },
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
  ...LOCAL_CHANGELOG_ARCHIVE_BATCHES
]

export const DEFAULT_LOCAL_CHANGELOG_VERSION = LOCAL_CHANGELOG_BATCHES[0]?.version ?? '1.4.217'
