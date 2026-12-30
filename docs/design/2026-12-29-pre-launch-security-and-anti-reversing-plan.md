# Tavro 上线前安全加固、核心防逆向与反端口探测方案

2026-12-29 · 与 [Tavro 商业功能与订阅方案](../commercial-features.md) 配套 · 状态：规划留档（待正式商业化上线前落地）

## 1. 背景与节奏原则

当前 Tavro 仍处于高频功能迭代期，如果在开发期过早启用打包防篡改锁死、原生字符串加密或云端强耦合下发，会明显拖慢本地调试、热部署与问题定位效率。

因此本方案按**「研发期保持迭代效率 + 上线前集中收口加固」**的节奏执行：

- **研发迭代期（现在）**：暂不开启阻断调试的强加固，仅遵守第 6 节的 3 条低成本开发约定，避免继续扩大暴露面。
- **商业化上线前（Pre-Launch）**：按 P0 → P1 → P2 顺序完成四层防线落地并通过第 5 节的红队自检门禁后再对外发版。

> **攻防现实前提**：任何完全运行在用户本机的代码都不存在「绝对不可破解」。本方案的工程目标是把「`asar extract` + AI 十分钟全扒光」的门槛，抬升到**核心壁垒留在云端 + 本地关键逻辑原生黑盒化 + 无法直接改包注入 + 端口/环境不可被轻易指纹探测**。

---

## 2. 当前暴露面实查基线（2026-12-29）

### 2.1 本地代码与包体完整性

| 风险项                      | 现状位置                                                                                                                                     | 问题说明                                                                                                                                                                                                           |
| --------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 明文 JS 打包                | `config/electron-builder.config.cjs`                                                                                                         | 主/渲染进程为常规压缩 JS 打入 `app.asar`，且存在较多 `asarUnpack` 直接落盘的 `.js` 文件，极易解包还原业务逻辑与 Prompt/策略                                                                                        |
| 未启用 Electron Fuses       | `config/electron-builder.config.cjs`                                                                                                         | 未接入 `@electron/fuses`，未开启 `EnableEmbeddedAsarIntegrityValidation` / `OnlyLoadAppFromAsar`，未关闭 `EnableNodeCliInspectArguments`（`--inspect`）与 `EnableNodeOptionsEnvironmentVariable`（`NODE_OPTIONS`） |
| `ELECTRON_RUN_AS_NODE` 依赖 | `src/main/cli/`、`src/main/computer/sidecar-transport/sidecar-client.ts`、`src/main/ai-vault/scan-service/session-scanner-service-env.ts` 等 | 多处子进程依赖 `ELECTRON_RUN_AS_NODE=1`，若直接关闭 `RunAsNode` 会导致 CLI 与 sidecar 失效，需先剥离再封口                                                                                                         |
| Rust Release 仍保留符号     | `native/tavro-rust/Cargo.toml`                                                                                                               | `[profile.release]` 当前仅设置 `strip = "debuginfo"`，未开启 `strip = "symbols"` 与 `panic = "abort"`                                                                                                              |

### 2.2 本地端口与运行指纹暴露面

| 暴露面                          | 现状位置                                                                                                                                                              | 探测方式与风险                                                                                                                                                                                    |
| ------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 固定默认端口 `6768`             | `src/main/runtime/rpc/server/runtime-rpc-pairing-types.ts` (`DEFAULT_WS_PORT = 6768`)、`src/main/runtime/rpc/transports/websocket/ws-transport.ts`                    | 固定默认端口 + 确定性回退阶梯，且附带静态 Web 客户端响应；扫本机或局域网 `6768` 可直接识别 Tavro                                                                                                  |
| 407 响应头携带明文品牌名        | `src/main/network/managed/network-listeners.ts` (`Basic realm="Tavro Network Capture"`)                                                                               | 虽然监听 `127.0.0.1:0` 随机端口，但对未鉴权请求直接返回品牌 `realm`，本机端口盲探可 100% 实锤                                                                                                     |
| 多处 `127.0.0.1` 随机端口监听器 | `agent-hooks`、`bot-tool-relay`、`cdp-ws-proxy`、`cc-switch-protocol-bridge`、`cc-switch-cliproxy-gateway`、`code-server-extension-bridge`、`local-build-feed-server` | 本机 `lsof -i` / 端口探测可见多个监听端口，部分路径会返回 403/404 或特征错误响应                                                                                                                  |
| 子进程环境与协议指纹            | `src/main/agent-hooks/server/server-lifecycle.ts`、`src/main/acp/`、`src/main/cli/`                                                                                   | 子进程环境中存在 `TAVRO_*` 变量与 `X-Tavro-Agent-Hook-Token` / `X-Tavro-Hook-Decision` 自定义头；ACP 握手 `clientInfo.name` 直接声明 `tavro-acp` / `tavro-chat-naming`；临时目录含 `tavro-*` 前缀 |

---

## 3. 四层上线前防护架构

### L1：云端收口与动态加密下发（最根本护城河）

复用仓库已有 `cloud/`（`relay`、`relay-edge`、`relay-ingress`、`connector-wake`、`push`），将能力按敏感度分层：

1. **纯服务端执行（永不下发客户端）**
   - 账号订阅权益、配额计量与并发名额裁决（与 `docs/commercial-features.md` 对齐）。
   - 官方模型中继路由、风控评分与高价值编排策略裁决。
   - 上游服务端凭据永不进客户端，桌面端仅获取短时效 scoped token。
2. **云端签名加密下发，仅驻留内存（不写明文缓存）**
   - 面向各 Agent 平台的适配规则表、Shield 风险规则库、专有工作流/编排策略包。
   - 服务端使用 **Ed25519 签名 + AES-GCM 加密**按会话/版本下发；客户端在原生层验签并解密到内存执行，禁止明文落盘。支持按版本热更新与紧急吊销。
3. **本地轻壳与通用能力**
   - UI 渲染、本地 PTY 终端、Git/文件系统读写等本地体验能力保持轻量，不做无谓重度加密。

### L2：核心专有逻辑下沉 `native/tavro-rust` 原生黑盒

放弃低性价比的纯 JS 混淆（影响性能、难排障且易被 AI 还原）与强绑 V8 版本的 `bytenode`，直接利用已有的 `native/tavro-rust` 工作区：

- **下沉候选模块**：商业权益验签与本地缓存防篡改、云端加密策略包解密执行器、Shield 核心风控判定引擎、关键协议桥接与编排调度核心算法。
- **Rust Release 编译加固（上线前切入 `native/tavro-rust/Cargo.toml`）**：
  - `strip = "symbols"`
  - `lto = "fat"`
  - `panic = "abort"`
  - `codegen-units = 1`
  - 对敏感端点、协议特征字、规则键采用编译期字符串加密（如 `obfstr`），防止 `strings` 直接扫出明文。
- **宿主签名互校验**：原生库/sidecar 启动时校验主 App 签名合法性（macOS 使用 `SecCodeCheckValidity` / 指定 Team ID 校验），防止原生模块被单独抠出调用。

### L3：Electron Fuses 与打包防改包

在 `config/electron-builder.config.cjs` 的 `afterPack` 钩子集成 `@electron/fuses`（仅在正式发布通道启用，本地开发构建保持可调试）：

| Fuse 开关                               | 发布态目标值          | 作用                                        |
| --------------------------------------- | --------------------- | ------------------------------------------- |
| `EnableEmbeddedAsarIntegrityValidation` | `true`                | 校验 `app.asar` 哈希，修改任意字节拒绝启动  |
| `OnlyLoadAppFromAsar`                   | `true`                | 禁止通过解压目录覆盖加载应用代码            |
| `EnableNodeCliInspectArguments`         | `false`               | 禁用 `--inspect` / `--inspect-brk` 附加调试 |
| `EnableNodeOptionsEnvironmentVariable`  | `false`               | 禁用 `NODE_OPTIONS` 预加载注入              |
| `EnableCookieEncryption`                | `true`                | 加密 Electron Cookie 存储                   |
| `RunAsNode`                             | `false`（完成迁移后） | 封死通过主程序二进制执行任意 JS 脚本        |

**`RunAsNode` 兼容迁移前置步骤**：上线前将仍依赖 `ELECTRON_RUN_AS_NODE=1` 的 CLI 启动器、sidecar 与扫描器迁至 `tavro-rust` 独立二进制或独立签名的受控 helper，再关闭主程序的 `RunAsNode`。

### L4：本地端口隐藏与反探测加固

1. **内部通信优先改为 Unix Domain Socket（macOS / Linux）**
   - `agent-hooks`、`bot-tool-relay`、内部 RPC/插件桥接等仅限本机进程间通信的通道，优先改为应用私有目录下的随机名 UDS。
   - 权限严格 `0600`，建连时通过 `LOCAL_PEERCRED` / `SO_PEERCRED` 校验对端 UID 与允许的进程树，彻底消除 `127.0.0.1` TCP 端口暴露。
2. **必须保留的本地 TCP 端口实现「随机 + 强鉴权 + 静默断连」**
   - 全部绑定 `127.0.0.1:0` 随机高位端口，避免任何特征固定端口段。
   - 清除 [network-listeners.ts](../../src/main/network/managed/network-listeners.ts) 中的 `Basic realm="Tavro Network Capture"` 品牌响应头。
   - 任何未携带有效一次性高熵 Token 的探测连接，一律直接 `socket.destroy()` 静默掐断，不返回带文案的 403/404/407 响应体或 `X-Tavro-*` 响应头。
3. **收敛固定端口 `6768`**
   - 用户未开启远程/移动端配对时，彻底不启动 WebSocket 监听。
   - 开启远程配对时，默认改用随机端口并通过配对通道/云端中继交换端口，未认证连接不暴露静态页面或版本元信息。
4. **最小化子进程环境指纹**
   - 对外部 Agent CLI 子进程实行环境变量白名单注入，避免将全量 `TAVRO_*` 变量透传到第三方遥测可见范围；非必要协议握手去掉明显品牌 `clientInfo` 标识。

---

## 4. 上线前分阶段落地计划

| 阶段                           | 优先级 | 内容                                                                                                                                                                                          | 预计风险                                           |
| ------------------------------ | ------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------- |
| 阶段一：端口反探测与基础收口   | **P0** | 清除 `Tavro Network Capture` 407 品牌头；未鉴权端口改静默断连；未开启配对时关闭 `6768` 监听；Rust Release 切换 `strip = "symbols"` + `panic = "abort"`；清洗外发子进程冗余 `TAVRO_*` 环境变量 | 低（可独立回归验证）                               |
| 阶段二：打包防篡改             | **P1** | 发布通道接入 `@electron/fuses`（ASAR 完整性校验、禁 `--inspect` / `NODE_OPTIONS`）；完成 `ELECTRON_RUN_AS_NODE=1` 依赖剥离后关闭 `RunAsNode`；将内部本机回调迁移至 UDS (`0600`)               | 中（需覆盖 macOS 公证/Windows 签名与自动更新回归） |
| 阶段三：核心能力下沉与云端下发 | **P2** | 结合商业化上线，将权益校验、高价值策略与规则库切至 `cloud/` 服务端执行或 Ed25519+AES-GCM 内存下发；将必须本地运行的核心专有逻辑沉入 `tavro-rust` 并加字符串加密与宿主签名校验                 | 中高（与商业化服务同步灰度）                       |

---

## 5. 上线前红队自检门禁

发布正式商业版前，需逐项验证通过：

- **解包篡改测试**：修改正式包 `app.asar` 任意 1 字节后启动，应用必须立即拒绝运行。
- **调试注入测试**：带 `--inspect=9229` 或 `NODE_OPTIONS=--require=...` 启动正式包，确认参数被忽略、无法挂载调试器。
- **端口盲扫测试**：默认启动 Tavro（未开远程配对）后执行 `lsof -nP -iTCP -sTCP:LISTEN` 与本地端口 HTTP 探针，确认不存在 `6768` 固定监听、不存在任何含 `Tavro` 字样的 HTTP 响应头/页面/错误信息。
- **二进制字符串抽检**：对正式包内的 Rust 原生二进制执行 `strings` 抽检，确认不暴露敏感云端内部路径、未加密策略键或完整内部 Prompt。
- **断网与降级测试**：验证云端策略下发失败或断网时，免费基础能力可用、本地不残留明文策略缓存。

---

## 6. 当前迭代期「顺手不欠债」约定

在正式启动上述加固前，日常功能迭代顺手遵守以下 3 条（零开发负担）：

1. **不新增固定监听端口**：新增本地服务统一用随机端口 `0` 或私有目录 Unix Socket。
2. **不输出未鉴权品牌指纹**：本地 HTTP/WS 服务在鉴权失败时只断连或返回空状态，不在 Header/Body 中写入 `Tavro` 标识。
3. **核心算法保持独立边界**：新写的高价值策略、风控或编排核心逻辑尽量抽离为独立纯模块，方便上线前整块迁移到 `tavro-rust` 或 `cloud/`。
