import type { LocalChangelogBatch } from './local-changelog'
import { LOCAL_CHANGELOG_INITIAL_ARCHIVE_BATCHES } from './local-changelog-archive-initial'

export const LOCAL_CHANGELOG_LEGACY_ARCHIVE_BATCHES: readonly LocalChangelogBatch[] = [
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
    id: 'release-1.4.219-network-monitor-and-dns-send-fix',
    date: '2026-12-23',
    version: '1.4.219',
    title: '近期更新',
    summary: '本次更新带来的新功能和问题修复。',
    groups: [
      {
        kind: 'features',
        title: '新增功能',
        entries: [
          {
            lead: '全新右侧「网络」实时观测面板',
            text: '一眼查看当前使用的代理软件与出口 IP 质量评分，按 AI 智能体分别显示累计流量和 10 格健康条，还能查看最新连接的域名与出口地区。'
          },
          {
            lead: '网络保护默认改为不打扰对话的透明观测',
            text: '日常使用默认只观察网络状态、不再挡住 AI 对话；需要更强保护时，可在高级设置里按需开启完全隔离。'
          }
        ]
      },
      {
        kind: 'fixes',
        title: '问题修复',
        entries: [
          {
            lead: '修复标准防护偶尔误拦发送消息',
            text: '当电脑网络里还有其它设备的提示时，只要连接已经走受保护的代理，就不会再被误判并挡住发消息。'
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
  ...LOCAL_CHANGELOG_INITIAL_ARCHIVE_BATCHES
]
