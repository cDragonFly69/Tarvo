# Muyu 环境检测 1:1 复刻（Tavro）

本目录记录一次功能复刻：把 Muyu 2.0.15 桌面端的「环境检测」完整搬到 Tavro，
判定逻辑逐函数对照，平台采集与系统修复按 Tavro 现有基础设施落地。

## 取证来源（REA）

| 项目        | 值                                                                                                                                             |
| ----------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| 样本        | `/Applications/Muyu.app/Contents/Resources/app.asar`（v2.0.15，`name: orca`）                                                                  |
| asar sha256 | `8cb0f5ed09032e83516332caf15d6c52b8d187156eb1a37056509fce80f86c92`                                                                             |
| REA 证据包  | `.dravion/muyu-environment-reference/`（`rea.json` / `craft.json` / `entries.json` + 8 个 `out/shared/muyu/environment-check/*` 反编译件）     |
| 参考代码    | `out/shared/muyu/environment-check/*.js`、`out/main/index.js`（env-check 主链 ~2,973.5k–3,011k 字节）、`out/renderer/assets/zh-*.json`（i18n） |

## Muyu 符号 → Tavro 文件

### 共享纯逻辑（`src/shared/muyu/environment-check/`）

| Muyu 文件 / 函数                                                                                                                                                                 | Tavro                                                       |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------- |
| `environment-check-types.js`                                                                                                                                                     | `environment-check-types.ts`（8 项 id、判定类型、报告结构） |
| `mainland-china-signals.js`（`parseLocaleTag`/`normalizeCountryCode`/`isMainlandChinaContry`/`Timezone`/`LocaleTag`/`Coordinates`/`greatCircleDistanceKm`）                      | `mainland-china-signals.ts`                                 |
| `country-languages.js`（`canonicalizeTimezone`/`timezonesMatch`/`countryLocalLanguages`/`systemLanguageMatchesIp`）                                                              | `country-languages.ts`                                      |
| `ai-restricted-regions.js`（`normalizeExtendedCountryCode`/`isClaudeRestrictedCountry`/`Timezone`/`parseAsnNumber`/`classifyProxyIpHostingKind`/`CLOCK_SKEW_WARN_THRESHOLD_MS`） | `ai-restricted-regions.ts`                                  |
| `target-locale.js`                                                                                                                                                               | `target-locale.ts`                                          |
| `evaluate-proxy-ip-item.js`                                                                                                                                                      | `evaluate-proxy-ip-item.ts`                                 |
| `evaluate-dns-leak-item.js`                                                                                                                                                      | `evaluate-dns-leak-item.ts`                                 |
| `evaluate-ip-stability-item.js`                                                                                                                                                  | `evaluate-ip-stability-item.ts`                             |
| `evaluate-ai-connectivity.js`                                                                                                                                                    | `evaluate-ai-connectivity.ts`                               |
| `evaluate-environment-check.js`                                                                                                                                                  | `evaluate-environment-check.ts`                             |

### 主进程（`src/main/muyu/environment-check/`）

| Muyu 主链符号                                                                      | Tavro                                                                        |
| ---------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| `shn`/`chn`/`dhn`/`fhn`/`mhn`/`hhn`（本地环境采集）                                | `local-environment.ts`                                                       |
| `ahn`（外部官方 Claude 桌面端探测）                                                | `external-claude-desktop.ts`                                                 |
| `f.kt / f.jt / f.$ / f.tt`（代理路由快照）                                         | `environment-route.ts`                                                       |
| `amn / omn / fL`（匿名探测会话 + 显式代理）                                        | `probe-session.ts`                                                           |
| 本机代理端口识别（`local-proxy` 路由）                                             | `local-proxy-detect.ts`                                                      |
| `rhn / thn / TL / nhn / Rmn / Vmn / Bmn / zmn / Hmn`（出口 IP 解析 + 30 分钟缓存） | `ip-geo.ts` + `ip-geo-providers.ts` + `ip-geo-shared.ts`                     |
| `wmn / Tmn / Emn / Dmn / vmn / ymn`（DNS 泄漏）                                    | `dns-leak.ts`                                                                |
| `lmn / dmn / pmn / mmn / fmn / _pn`（AI 接口匿名探测 + 时钟偏差）                  | `ai-connectivity.ts`                                                         |
| `f.wt / f.xt / f.yt / f.vt / f._t / f.bt / f.gt / f.Tt`（IP 稳定性存储）           | `ip-stability.ts`                                                            |
| `Lpn / rL / Ipn`（连续采样）                                                       | `sampling.ts`                                                                |
| `Fmn / Pmn`（一键修复 + 打开系统设置）                                             | `environment-check-fix.ts`                                                   |
| `xhn / Shn / Chn / whn / nmn / Qpn / Xpn`（编排、去重、后台观察）                  | `environment-check-service.ts`                                               |
| `A.P / A.I`（启动确认门禁）                                                        | `environment-startup-state.ts`                                               |
| `Ehn`（IPC 注册）                                                                  | `environment-check-ipc.ts`（在 `runtime-host-handler-registration.ts` 挂载） |
| `dr.runProcess`                                                                    | `run-process.ts`                                                             |
| `Omn / kmn / Nmn`（Windows 时区与地区码表）                                        | `timezone-tables.ts`                                                         |

### 桥与界面

| Muyu                            | Tavro                                                                                                                           |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| preload `environmentCheck` 对象 | `src/preload/api/muyu-environment-check/environment-check-api.ts`（`window.api.environmentCheck`）                              |
| 渲染层面板 / 启动门禁           | `src/renderer/src/components/muyu-environment-check/`（`MuyuEnvironmentCheckPanel` + `MuyuEnvironmentCheckStartup` + 设置入口） |
| `muyu.environmentCheck.*` i18n  | `src/renderer/src/i18n/locales/{zh,en}.json`（中文直接取自 Muyu 语言包）                                                        |

## IPC 契约（与 Muyu 同名）

```
muyu:environmentCheck:run            -> MuyuEnvironmentCheckReport
muyu:environmentCheck:latest         -> report | null
muyu:environmentCheck:fix            -> { report, fixedItems, manualItems, cancelledByUser, requiresLogoutOrRestart }
muyu:environmentCheck:confirm        -> true
muyu:environmentCheck:confirmed      -> boolean
muyu:environmentCheck:openSystemPane -> boolean   (location-services|timezone|region|language|network)
```

Tavro 追加（Muyu 在设置页另有入口的动作）：

```
muyu:environmentCheck:startupState / :skipNextLaunch
muyu:environmentCheck:ipStability / :ipStabilityState / :ipStabilityTest / :cancelIpStabilityTest / :resetIpStability
广播：muyu:environmentCheckChanged、muyu:environmentIpStabilityChanged
```

## 8 项检测的判定（与 Muyu 完全一致）

1. **proxy-ip**：无代理（takeover）/ 中国大陆 / Claude 限制地区（含 DNS 地区）/ 机房 IP / DNS 不一致 / 无法获取。
2. **ip-stability**：country-jump → dual-stack-flap → rotating-ip → frequent-ip-change（3 次 24h 换 IP 或 30d 4 个不同 IP）→ stable（持有 ≥10 分钟）→ monitoring。
3. **dns-leak**：先中国大陆，再限制地区，再与出口国家不一致；无信号即 unavailable。
4. **location-services**：关闭即通过；开启且坐标落在排除港澳台的大陆框内 → warn（macOS 只能手动修）。
5. **timezone**：本机/IP 任一时区是大陆即 warn；否则比对 IANA 别名与国家时区表；再判 5 分钟时钟偏差。
6. **location-match**：地区码与坐标分别与 IP 对照，4800km 半径外算不一致；可自动修地区时才给 auto。
7. **system-language**：大陆 locale 或与 IP 当地语言不一致；`zh-Hans/Hant` 与 HK/MO/TW/SG/MY 的写法规则照搬。
8. **ai-connectivity**：大陆 → 无代理 → 限制地区 → 端点 region-blocked/unreachable → DNS 泄漏 → 外部 Claude 桌面端 → clock-skew（在 timezone 项）。

401 与"要 API key 的 403"都算**可达**——匿名探测不携带任何凭证。

## 平台修复动作

- **macOS**：`defaults write NSGlobalDomain AppleLocale/Country/AppleLanguages`；时区走 `osascript ... with administrator privileges`（`-128` 视为用户取消）。
- **Windows**：`reg.exe` 写 `ConsentStore\location` 与 `International\Geo`（Name + Nation 电话码）；`tzutil.exe /s` 设时区。
- **Linux**：`gsettings set org.gnome.system.location enabled false`；`timedatectl set-timezone`；`localectl set-locale`。

## 与 Muyu 的差异（实现层，不是判定层）

1. **DNS 泄漏传输**：Muyu 在 tunnel/DoH 场景用裸 TLS socket 自建请求；Tavro 统一走主进程 HTTP 客户端 + 匿名（无凭证、无缓存、无 referrer）请求，`mode`（muyu-doh / proxy-app / direct）判定规则不变。
2. **出口 IP 采样**：Muyu 用 socket 直连后再取 IP；Tavro 对同一批边缘主机请求 `/cdn-cgi/trace` 取 `ip=`/`loc=`，采样主机与节奏（6 次、2.5s 间隔）一致。
3. **代理路由**：Muyu 自建 route 枚举（proxy-setting / system-proxy / local-proxy / tunnel / none + takeover）。Tavro 由托管网络（strictProxy 即 takeover）、系统代理与本机代理端口探测合成：代理地址是回环 → `local-proxy`，与系统代理同源 → `system-proxy`，其余 → `proxy-setting`。`tunnel` 枚举保留，当前不会产生。
4. **探测会话**：与 Muyu 一致，所有探测走独立 partition（`tavro-muyu-env-probe`，无缓存、每次清 cookie），并**显式** `setProxy({mode:'fixed_servers', proxyRules: route.proxyUrl, proxyBypassRules:'<local>'})`；拿不到会话时才退回主进程 HTTP 客户端。这条是"读不到 IP"的关键：主窗口会话的代理守卫会把未就绪的请求取消掉。
5. **状态落盘位置**：`~/.tavro/environment-check/`（`ip-stability/<scope>.json`、`startup-confirm.json`），可用 `TAVRO_ENVIRONMENT_CHECK_STATE_DIR` 覆盖。

## 验证

```bash
npx tsc --noEmit -p config/tsconfig.node.json      # 主进程 + shared
npx vitest run src/shared/muyu src/main/muyu       # 20 个判定/存储用例
npx oxlint src/shared/muyu src/main/muyu src/renderer/src/components/muyu-environment-check
```
