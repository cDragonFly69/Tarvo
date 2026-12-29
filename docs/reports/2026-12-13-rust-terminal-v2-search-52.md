# RUST-03 终端断尾恢复与全文搜索验收

2026-12-13，北京时间。终端 V2 已通过目标分支验收，待授权合入。全文搜索已通过功能验证，桌面安装包和包含打包前置改动的门禁仍未通过。未推送、合并或发布。

## 验收范围

本轮以 tarvo 的 tavro-main `151c22dc0e50bf502a378ad489f94b6d10248589` 为准。重启后复查未变化，默认 main 仍为 `cb8f89d0`。本机主工作树 `a74e9503` 独有 11 个提交，远端独有 27 个。ballyhoo 的 `8e3e73da` 缺少交接文档，报告和补丁保存在原进度文档所在仓库。

Linux ARM64 使用独立浅检出和真实 Git 索引，稀疏排除历史报告的大型资产。两个候选分别从干净基线开始。Node 24.24.0、pnpm 12.18.0、Rust 1.100.1，使用锁定依赖和合成数据。开发与验收分人，详情见[原进度文档](../milestones/RUST-03-progress.md)。

## 终端 V2

只应用生产补丁 `47c48371` 和测试补丁 `09908d49`，四个文件，树 `3f33926bca69a4b3225067a20bf1cabdace85402`。两个测试文件未按标题筛选，分别通过 6 和 27 项，退出 0。正式门禁最终通过 28/28，退出 0。这项 TypeScript 修复不增加 Rust 清单完成数。

前两次门禁退出 1，分别通过 25 和 26 项。补齐 Cargo、报告目录内被测试收集器读取的脚本和类型检查资源后，用单 worker 跑完全部检查。查看[逐项结果](./assets/2026-12-13-rust-terminal-v2-search-52/terminal.txt)和[独立四文件补丁](./assets/2026-12-13-rust-terminal-v2-search-52/terminal-v2.patch)。

## 5.2 搜索

九层逐个核 SHA-256，树 `9003c7965292ba33b794963f7ec5d2f828f90ca0`。再加桌面和独立服务 QA 得到 `ece0311a4b993afd44f210aadfd9b3af700055f2`。Mac 与 Linux 布局各 2/2，Mac 使用已有依赖。Linux 同源 Rust 测试 10/10，七个 Vitest 文件 21/21，均退出 0。布局两例已包含在 21 项内。[逐层哈希、用例与进程证据](./assets/2026-12-13-rust-terminal-v2-search-52/search.txt)

原门禁 25/28，退出 1。修复测试拼接、格式和生产文件行数问题，分离子进程流处理，再验 27/28，退出 1。给模拟回包定义明确类型后，树 `7bead95e753cafed6678e86ceb7104bf9fd7bfdf` 通过 21/21 和正式 28/28，均退出 0。Rust 源及制品不变。[返修证据](./assets/2026-12-13-rust-terminal-v2-search-52/search-retest.txt)

真实完成时 CLI 和 rg 均已退出并关闭。取消返回时尚未关闭，随后分别收到 SIGKILL 和 SIGTERM，并确认两个 close。该测试替代 Electron IPC，不能据此认定桌面安装包通过。容量测试覆盖匹配数量、异常尾部和偏移，不证明进程内存硬上限。

## 安装包与阻塞

独立服务首次构建缺移动 Web 清单，补装移动依赖并完成 221 个资源的校验后，打包器先后报告两处非 ASCII 正则。将四个文件中的相关字符改写为等价 Unicode 转义，逐行反解核对一致。打包前置单独保存，树为 `c2c637fab19d08017a2ed57ccdefdf0c8b6111b9`。

实际构建的 tavrod 与固定 Node 24.22.3 移到仓库外，安装目录不含 Rust CLI。复用仓库终端 smoke 的配对、临时仓库、工作树和退出流程，替换为 files.search。首次探针导入路径有误，修正后输出目录和独立安装目录均恰好命中 README.md 一次，退出 0。独立目录的 rg 收到 IN_OPEN。未做远程主机安装。[包哈希及证据](./assets/2026-12-13-rust-terminal-v2-search-52/package.txt)与[探针相对原脚本的差异](./assets/2026-12-13-rust-terminal-v2-search-52/standalone-smoke.diff)

打包候选正式门禁 30/31，退出 1。单测中 Codex 无法启动文案末尾多出句点，未确认暂停时额度恢复仍返回对象。撤下全部候选后，干净目标版分别复现 3/4 和 4/5，均退出 1。未修改断言或放行。后续应独立处理这两处基线问题，再复验组合门禁。

桌面 build:linux 两次退出 1。补齐 Code Workbench 依赖、unzip 和系统库后，Electron 运行时复查退出 0。electron-builder 的 Linux ARM64 目录打包退出 1，缺少锁定的 code-server 4.146.0。未找到本地同版 Linux 归档，Mac 二进制不适用。下轮需备齐 SHA-256 为 `3df88f7f1feecce3583ab0109c5f6bf14f90ae3a44939b4257ccd9850ef37a6e` 的 266,539,939 字节归档，再验真实包内 CLI、rg、命中和取消。[桌面记录](./assets/2026-12-13-rust-terminal-v2-search-52/desktop-and-followup.txt)

## 后续清单与资源

干净目标版 2.6 扫描 2/2，未覆盖 Antigravity 外部库、旧新整链和界面延迟。组合树另跑两批各 36/36，退出 0。第一批覆盖知识导入与孤立代理项、历史恢复、文件创建、监听和工作树身份。第二批覆盖用量缓存、额度、自动化退出、协调交接、移动配对和分帧。[第二批证据](./assets/2026-12-13-rust-terminal-v2-search-52/followup.txt)

这些是已有路径的回归。没有完成真实客户端、跨平台、性能、8.1–8.4 或发布验收。未重试旧 Mac 容量入口，未重新验证 Mobile CI。Linux 容器接收流量约 1.32 GB，Mac 下载和镜像重试没有完整计量，无法证明余下下载额度足够。临盘分次采样，未连续记录峰值。确认仅剩容器保活进程后关闭本轮临时容器，复查已自动移除。仅清理本轮可重建目录，未清共享缓存、Docker 镜像或用户数据。

## 复现

从目标提交的两份独立干净检出分别开始。所有归档补丁已用独立 Git 索引重放，四个结果树与验收相同。搜索原补丁合并保存九层及两份测试，后续两片分别对应搜索修复和打包前置。变量 A 指向本报告的同名资产目录。

```sh
export TAVRO_BACKGROUND_LAUNCH=1
base=151c22dc0e50bf502a378ad489f94b6d10248589
git apply --index "$A/terminal-v2.patch"
timeout 60 node node_modules/vitest/vitest.mjs run --config config/vitest.config.ts --maxWorkers=2 src/main/daemon/history/storage/testing/terminal-history-log.test.ts src/main/daemon/history/restoration/testing/history-reader.test.ts
timeout 900 pnpm check:changed --maxWorkers=1 --base="$base"
```

搜索在另一份检出执行。先完成工作区包构建和锁定依赖安装，真实进程测试前构建对应版本 CLI。每次加入下一片后重新核树并运行门禁。

```sh
git apply --index "$A/search-original.patch"
git write-tree
timeout 60 cargo test --release --locked --offline --manifest-path native/tavro-rust/Cargo.toml -p tavro-workspace --test workspace_text_search
node config/scripts/native-build/build-rust-runtime.mjs
timeout 60 node node_modules/vitest/vitest.mjs run --config config/vitest.config.ts --maxWorkers=2 $(git diff HEAD --name-only | grep 'test.ts$')
git apply --index "$A/search-repair.patch"
timeout 900 pnpm check:changed --maxWorkers=1 --base="$base"
git apply --index "$A/package-ascii.patch"
timeout 900 pnpm check:changed --maxWorkers=1 --base="$base"
```
