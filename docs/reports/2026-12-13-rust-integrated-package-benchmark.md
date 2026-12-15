# Tavro 新旧打包版本同源对比压测与全量整合构建报告

2026-12-13（北京时间），本次将已验证的终端断尾恢复 V2、5.2 全文搜索加固补丁（含独立 `tavrod` 兼容修复）合入当前集成工作区 `cDragonFly69/rust-main-integration`（保留已有的 Worker Dock 与侧栏 Bot 状态修改），清空 `dist/` 下 6.8 GB 旧构建产物后重新签名打包 macOS `arm64` 安装包，并与纯 TypeScript 旧版基线 `main`（`8e3e73da8`）的签名安装包完成同机同源对比压测。同时已按要求全局安装 `apple-design` 与 `fast-anything` 技能套件。

## 本次整合内容与产物清单

新版安装包在既有 Rust 集成（域 2 用量、域 3 知识库、域 4 会话历史与 FTS5 索引、域 5 工作区搜索/监听/Git、域 6 受控子进程与 PTY 滚屏，共 48 项 `tavro-rust` 能力）及近期侧栏/账号/Worker Dock 修复的基础上，额外合并了 V2 终端断尾恢复补丁与 5.2 全文搜索加固补丁。集成回归期间发现并修复了一处回归：恢复 `src/main/ripgrep/bundled-ripgrep-text-search.ts` 走独立 `rg` 路径，确保桌面端走包内 `tavro-rust + rg`，独立 `tavrod` 无 Rust CLI 时仍走原路径。

- 回归验证：Rust 工作区 `cargo test --workspace` 全绿（含新增 `workspace_text_search` 10/10）；11 个 Vitest 测试文件 70 项通过（2 项 Linux 专属真实进程用例在 macOS 按条件跳过，0 失败）；11 个改动文件 `oxlint` 0 警告 0 错误；`pnpm tc:node` 退出 0。
- 旧产物清理：删除 `rust-main-integration/dist/` 原先累积的 10 个历史 `.zip`、旧 `.dmg` 与旧 `.app`（共释放 6.8 GB），并在旧版对比完成后彻底清理 `ballyhoo` 临时构建目录，工作树保持干净。
- 新版签名产物（版本 `1.4.217-local.1797167399695.75219d76fa3f`，本地开发证书签名且 `codesign --verify --deep --strict` 通过，目录总大小 2.4 GB）：
  - `dist/mac-arm64/Tavro.app`（1.36 GiB / 1,423,724 KB；内嵌 `Contents/MacOS/tavro-rust` 13.0 MB，SHA-256 `cae2acbfcb9312959251e751198f28ef0370bf9df52d9bd9616fa98db51fa82b`，声明全部 48 项能力）
  - `dist/Tavro-macos-arm64.dmg`（503 MB，SHA-256 `89baea908a1a56dbfcaed7ee96d8c89cb9dafe641ec58accf544f3fed2adca2e`）
  - `dist/Tavro-1.4.217-local.1797167399695.75219d76fa3f-arm64-mac.zip`（511 MB，SHA-256 `64824f036422d77a7922f8c19757ff4e20abe4ad53fe53b58dcddabfe64a98b5`）

## 实包整体对比：体积、冷启动与稳态内存

旧版对照包基于 `main`（`8e3e73da8`，v1.4.214，不含 `tavro-rust`，纯 TypeScript 实现）在同一台 Apple Silicon 主机、同一 Node 24.24.0、Electron 45.4.1 与同一开发证书下打包构建。所有桌面启动和内存测试均在 `TAVRO_BACKGROUND_LAUNCH=1` 无头后台隔离配置下运行，不抢占前台焦点。

| 实包指标 | 旧版（纯 TS `main` `8e3e73da8`） | 新版（全量合入 + `tavro-rust`） | 变化 |
| --- | ---: | ---: | ---: |
| `.app` 包体积 | 1,454,656 KB（1.39 GiB） | 1,423,724 KB（1.36 GiB） | 减少 30.2 MB（-2.1%） |
| 空配置主进程建窗（中位，5 轮） | 1.03 s | 1.14 s | +0.11 s |
| 50 标签恢复主进程建窗（中位，5 轮） | 1.06 s | 1.04 s | -0.02 s |
| 空配置 `did-finish-load`（中位） | 2.20 s（5/5） | 4.78 s（4/5，1 次超时） | +2.58 s（波动较大，最快 1.82 s） |
| 50 标签 `did-finish-load`（中位） | 1.37 s（4/5，1 次超时） | 2.18 s（5/5，最快 1.21 s） | +0.81 s |
| 启动 8 秒稳态进程树总 RSS（7 进程） | 546.3 MiB（主进程 288.1 MiB） | 549.7 MiB（主进程 281.9 MiB） | +3.4 MiB（+0.6%） |

实测结果说明，应用冷启动时间与空闲常驻内存主要由 Electron、Chromium 和前端渲染包体决定，Rust 迁移对这两项没有带来明显加速或内存大幅下降；新版 `.app` 即使增加了 13 MB 的 `tavro-rust`，总体体积反而略小 30.2 MB，主进程空闲内存微降 6.2 MiB。

## 包内 `tavro-rust` 核心工作负载与高并发压测

下列测试全部直接调用新版签名包内嵌的 `dist/mac-arm64/Tavro.app/Contents/MacOS/tavro-rust`，并与同源旧 TypeScript 路径进行逐项对照，所有返回结果经 SHA-256 校验 100% 一致。

### 1. 并发全文搜索、主进程卡顿与取消风暴

在当前仓库并发发起 8 路全文搜索（共 5 轮，每轮合计 3,660 条命中）并监控 Electron/Node 主线程事件循环延迟，同时测试 12 次连续快速打断重启的取消风暴。

| 压测项 | 旧版 TS（`bundled-ripgrep-text-search`） | 新版包内 Rust（`tavro-rust`） | 变化 |
| --- | ---: | ---: | ---: |
| 8 路并发总墙钟耗时（中位） | 1,998.9 ms | 1,975.8 ms | -1.2%（受 `rg` 磁盘扫描主导） |
| 主线程事件循环 P99 卡顿 | 33.6 ms | 18.5 ms | 降低 44.9% |
| 主线程事件循环最大卡顿 | 73.9 ms | 24.5 ms | 降低 66.8% |
| 12 次连续取消重启风暴耗时 | 428.3 ms | 305.8 ms | 缩短 28.6% |

尽管单次全文搜索的总耗时仍受底层 `rg` 磁盘 I/O 限制，将 JSON 解析和结果聚合移出 Node 主线程后，8 路并发场景下的主线程峰值卡顿下降了三分之二，快速连续搜索取消的周转也快了近三成。

### 2. 工作区搜索、路径排序与文件列表（各 10 轮）

| 场景 | 旧版 TS 中位（P95） | 新版包内 Rust 中位（P95） | 中位变化 | P95 变化 |
| --- | ---: | ---: | ---: | ---: |
| 5 万条路径筛选与排序 | 61.34 ms（89.81 ms） | 21.97 ms（56.70 ms） | 降低 64.2% | 降低 36.9% |
| 全仓全文检索 | 471.78 ms（787.56 ms） | 465.74 ms（510.10 ms） | 降低 1.3% | 降低 35.2% |
| 全仓 5,000 项文件列表 | 29.39 ms（84.68 ms） | 36.83 ms（45.46 ms） | 增加 25.3% | 降低 46.3% |
| Markdown 文档列表 | 151.71 ms（155.05 ms） | 158.06 ms（174.27 ms） | 增加 4.2% | 增加 12.4% |
| Quick Open 单/多词（实仓 `rg`） | 58.20 / 62.05 ms | 61.66 / 65.40 ms | 增加 5.4%–6.0% | 降低 6.6%–15.9% |
| 2,000 文件小仓库 Quick Open | 8.36 ms（9.23 ms） | 13.43 ms（19.36 ms） | 增加 60.7% | 增加 109.9% |

重计算和大结果集（5 万条排序、全仓全文搜索与列表的 P95 尾延迟）改善非常显著；而在 10–60 ms 量级的小型一次性查询上，单次拉起 Rust 子进程的固定启动与管道开销约 5–8 ms，会抵消 Rust 的计算优势，因此小任务中位略慢。

### 3. 域 2 用量扫描与域 4 会话历史（包内 `tavro-rust`）

| 场景 | 实测结果 | 备注 |
| --- | --- | --- |
| 域 2 Codex 1 万条事件 Rust 聚合 | 中位 19.6 ms（P95 37.4 ms），Rust 子进程峰 RSS 11.8 MiB | 5/5 哈希一致 |
| 域 2 Node 到 Rust 跨进程管道（1 万条） | 中位 59.8 ms（P95 118.5 ms），父进程峰 RSS 90.1 MiB | 5/5 哈希一致 |
| 域 2 五家供应商冷扫描 / 暖扫描 / 增量追加 | 194.8 ms / 45.2 ms / 54.0 ms，父进程峰 RSS 121–128 MiB | 5/5 哈希一致 |
| 域 4 Codex 高噪声分页解码 | 153.28 ms 降至 128.48 ms（-16.2%），P95 降 17.4% | 6 轮对照，哈希一致 |
| 域 4 Codex 3 段血缘分页解码 | 179.81 ms 降至 162.00 ms（-9.9%） | 6 轮对照，哈希一致 |
| 域 4 Codex 大正文可见载荷解码 | 80.98 ms 升至 110.41 ms（+36.3%），Node RSS 降 7.7% | 大 JSON 跨进程序列化开销明显 |

## 技能安装记录

本次通过官方 `skills` CLI 从 GitHub 仓库全局安装到 `~/.agents/skills/` 并自动软链到 Antigravity，同时对 Codex、Cursor、Claude Code 等通用代理可用。

- `apple-design`（来源 `dickwu/apple-design-skill`）：`~/.agents/skills/apple-design`
- `fast-anything`、`fast-optimize`、`fast-port`、`fast-verify`（来源 `EL4CTEO/fast-anything`）：`~/.agents/skills/fast-*`

## 证据索引与后续优化建议

所有原始压测输出均已归档至本报告同名资产目录 [assets/2026-12-13-rust-integrated-package-benchmark](./assets/2026-12-13-rust-integrated-package-benchmark/)，包含包体积对比、冷启动日志、进程树 RSS 快照以及 5.2、并发风暴、域 2 与域 4 的完整 JSON 结果。

结合本次实测数据，下一步若希望把 Rust 的收益进一步放大到日常体感（包含小查询与大载荷场景），最直接的杠杆是把当前“每次请求拉起短命 `tavro-rust` 子进程 + JSON 全量回传”演进为常驻 `tavro-rust` 守护进程或复用长连接 Worker，消除每次 5–10 ms 的进程创建与重复序列化开销。
