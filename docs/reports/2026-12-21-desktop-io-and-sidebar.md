# 桌面阻塞调用修复与侧栏双入口预览

接续 [12 月 20 日检查记录](2026-12-20-blocking-call-follow-up.md)。在 4699ddae9 上运行 `timeout 900 pnpm check:changed --base=HEAD`，42 项中 40 项通过，类型、格式、lint、单元测试均通过。按检查超标的文件计数如下。

| 检查                         | 上轮 | 本轮 |
| ---------------------------- | ---: | ---: |
| main-sync-fs-ratchet         |    2 |    0 |
| main-blocking-helper-ratchet |   34 |    0 |
| daemon-blocking-call-ratchet |    1 |    1 |
| main-sync-spawn-ratchet      |   12 |   12 |

Codex 隔离目录和资源同步交给已有的配置工作线程，启动与恢复流程等待结果。调整了安装预检、守护进程清理、缓存维护、搜索和 GitHub 登录的文件操作。MCP 编辑器从同一份凭据快照生成版本和请求头名称。使用仓库的 prune 命令降低两项已通过检查的历史限额。

移动端桥接同时计入两项失败。配对、消息收发和内存预算依赖即时结果。其他同步进程调用分布在密码库、浏览器、代码工作台、菜单、通知、SSH、更新策略和验证、窗口位置、Windows 元数据和 WSL。本轮未迁移这些同步接口。

## 复测

在 macOS 上通过仓库 Vitest 入口运行以下命令，10 个文件共 74 项通过。未在 Windows 或 Linux 真机验证，未打包安装。

```sh
TAVRO_BACKGROUND_LAUNCH=1 timeout 60 node config/scripts/test-runtime/execution-policy/run-vitest.mjs run --config config/vitest.config.ts --maxWorkers=2 src/main/{codex/configuration/homes/codex-isolated*,bots/sharing/bot-package-archive,ipc/filesystem/search/filesystem-files-search-52,mcp-servers/mcp-host-list,daemon/rust-daemon-lifecycle,tavrod/artifact-slots/tavrod-artifact-materializer,updater/desktop-domain10-4a-rust}.test.ts
```

文件列表取消测试等待子进程写入 PID，仍验证进程被终止。独立使用 Python 的 JSON 和 SHA-256 复算分享包测试向量，原期望对应 dev.orca，现有测试输入使用 dev.tavro。仅更新测试期望，未改动传输协议，未连接云端。

## 账号和设置

建议把整行按钮拆成两个独立入口。头像与用户名打开 Tavro 账号菜单，齿轮打开偏好设置、宠物、环境检测、更新和关于。AI 账号从额度区管理。以下为示例数据的静态预览，实际菜单尚未修改。

![双入口预览](assets/2026-12-20-sidebar-menu/split.png)

[对比早期合并菜单草图](assets/2026-12-20-sidebar-menu/menu.png)
