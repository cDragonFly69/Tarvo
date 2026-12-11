# GitHub CLI 登录入口（Rust）

Tavro 桌面的「设置 → 集成 → GitHub」在本机已安装 `gh`、尚未登录时显示「登录 GitHub」。Rust 启动官方设备授权，将设备码交给界面显示和复制；Tavro 同时打开系统浏览器中的 GitHub 授权页。官方 `gh` 保存凭据，Tavro 在进程成功退出后重新检查连接状态。

这次支持本机 GitHub.com。WSL、远端、Web 和移动客户端沿用已有登录引导。单次授权可取消，最长等待 15 分钟。Rust 仅输出经过格式校验的设备码，不转发 CLI 原始输出。

## 验证

Rust 单元测试通过，覆盖设备码格式、重复输出和诊断隔离。macOS 上用[隔离脚本](assets/2026-12-11-github-cli-rust-sign-in/smoke.py)验证模拟批准、失败和取消三条路径；官方 `gh 2.105.0` 在授权前返回设备码，取消后没有生成账号配置。测试未登录实际账号。

在 macOS 的隐藏 Tavro 窗口以 1100 × 830 视口跑通[桌面验收脚本](assets/2026-12-11-github-cli-rust-sign-in/smoke-desktop.mjs)：点击登录后显示模拟设备码，发出的系统浏览器请求指向 GitHub 的设备授权页，模拟批准后应用自动把 GitHub 状态刷新为已认证。浏览器请求由测试拦截；[截图](assets/2026-12-11-github-cli-rust-sign-in/device-code.png)只包含模拟设备码。测试结束后关闭隐藏窗口并删除临时配置。

Electron 主进程、预加载和渲染器构建通过。上轮的 `pnpm check:changed --base=HEAD` 在基线 `ecdb2e69b8` 的共享工作区通过类型检查，报告了其他任务文件的格式与质量问题（Rust 迁移报告、知识兼容夹具和侧栏更新按钮）；没有将共享检查标为通过。此次没有生成安装包，也没有替换已安装的 Tavro。

需求和验收边界见 [R97](../requirements.md#r97-github-cli-rust-sign-in-20261211)。
