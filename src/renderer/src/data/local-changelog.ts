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
    id: 'release-1.4.218-shield-isolation-send-fix',
    date: '2026-12-23',
    version: '1.4.218',
    title: '近期更新',
    summary: '本次更新带来的问题修复。',
    groups: [
      {
        kind: 'fixes',
        title: '问题修复',
        entries: [
          {
            lead: '修复开启「完全隔离」后无法发送消息的问题',
            text: '现在会自动升级隔离运行环境并补全常用 AI 工具，避免发消息被误拦；运行环境不完整时会自动重新准备，准备期间可在面板里查看实时进度。'
          },
          {
            lead: '修复开启「标准防护」后发消息仍被误拦的问题',
            text: '现在网络连接已交给受保护的代理时，不会再因为电脑网络里还有其它设备的提示而挡住发送消息。'
          }
        ]
      }
    ]
  },
  {
    id: 'release-1.4.217-shield-auto-setup',
    date: '2026-12-23',
    version: '1.4.217',
    title: '近期更新',
    summary: '本次更新带来的问题修复。',
    groups: [
      {
        kind: 'fixes',
        title: '问题修复',
        entries: [
          {
            lead: '优化「完全隔离」的安装与启动体验',
            text: '现在能自动识别电脑上已装好的隔离环境，也能一键启动并完成配置；点过启动按钮后不再一闪就消失，弹窗会显示分步进度并自动刷新状态，失败时还能直接重试。'
          }
        ]
      }
    ]
  },
  {
    id: 'release-1.4.217-shield-full-isolation-network-fix',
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
            lead: '修复开启「完全隔离」后上网失败、无法和 AI 对话的问题',
            text: '现在选择「完全隔离」启动会话时，沙箱内可以正常解析网址并连接 AI 服务；同时体检会真正检查隔离环境里能不能上网，不通时如实提醒，不再误显示正常。'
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
  {
    id: 'release-1.4.217-dual-mode-local-translation',
    date: '2026-12-22',
    version: '1.4.217',
    title: '近期更新',
    summary: '本次更新带来的功能升级。',
    groups: [
      {
        kind: 'features',
        title: '新增功能',
        entries: [
          {
            lead: '聊天翻译新增「本机免费」与「使用 API」双模式',
            text: '现在可以在电脑本地一键安装阿里通义开源翻译模型并自动启用，免填密钥、离线也能用，同时默认支持 10 分钟空闲自动休眠释放内存；原有的自定义 API 密钥方案完整保留，两种模式独立保存、随时一键切换。'
          }
        ]
      }
    ]
  },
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
  ...LOCAL_CHANGELOG_ARCHIVE_BATCHES
]

export const DEFAULT_LOCAL_CHANGELOG_VERSION = LOCAL_CHANGELOG_BATCHES[0]?.version ?? '1.4.217'
