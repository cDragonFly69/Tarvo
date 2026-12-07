# Codex 原生行为与 CUA、EgoLite 接入

## 当前结论

CUA 与 EgoLite 已接入源码、安装本机依赖并生成独立签名应用。完整桌面操作还需要用户完成系统授权和浏览器首次设置；运行中的 Tavro 保持原状，整体仓库门禁尚未通过。

## 已完成的能力

CUA 使用官方 Cua Driver 0.45.4 的 stdio MCP，沿用主机服务器目录、工作区及智能体范围、凭据与原生命名冲突处理。桌面和移动端共享目录，点击 Cua Driver 会预填命令。发现主机 MCP 原本默认关闭后，启用已有通路，保留 `TAVRO_MCP_SERVERS=0` 显式退出；没有另建工具代理。

本机已安装并验签 CuaDriver.app，工具配置通过 Tavro 原有文件锁和添加逻辑登记，绝对路径避免依赖 PATH。当前运行版本返回 `mcp_servers_off`，因此登记供新构建读取，没有热改运行进程。直接 stdio 握手成功，列出 62 项工具；本轮没有调用桌面操作，也没有模型请求。

EgoLite 0.6.4.28 已安装并验签。它使用 `ego-browser` CLI，随包 Skill 按需调用 `ego-browser skill` 获取版本匹配指南。两份新 Skill 已通过 Tavro 自身安装器装入共享技能目录，Codex 可发现；发布清单、摘要和 CLI `skills list/get/install` 均使用既有生成流程。没有把 EgoLite 伪装成 MCP 服务，也没有引入独立模型循环。

Codex 继续使用官方 app-server。检查实际启动链、CC Switch 路由、模型目录补全及会话指令入口，未发现这些入口覆写子代理模型、历史继承或自动压缩阈值。模型目录补全保留完整记录，普通项目没有 bot 前言。

离线检查证实元数据与原配置保持原样；它不证明所有客户端配置完全相同，也不构成省额比例实测。保留账号余量保护，不增加人工预算、强制降档或新调度器。

独立新包已生成：[Tavro.app](../../.dravion/native-codex-cua-ego/package/mac-arm64/Tavro.app)，版本 `1.4.214-local.1796367488644.8e3e73da8efe`，macOS ARM64。本地固定签名身份及严格验签通过，包内 7,085 个文件与冻结构建一致，两份指南和 EgoLite 许可证经包内 CLI 验证。产物在构建目录，随该目录清理；身份、哈希和核对结果保留在下面的仓内证据中。

## 尚需完成

CUA 的 Accessibility 与 Screen Recording 均为 off。用户需要在 macOS 系统设置中为 CuaDriver 开启辅助功能和录屏权限。这些系统授权不能通过登记 MCP 代替。

同日追加的[权限引导](2026-12-04-cua-permission-guide.md)已完成源码和发布构建，添加 CUA 后可提示跳转系统设置，已有配置也提供入口。该追加版本尚待独立签名打包，前述新包不含此弹窗。

EgoLite 未启动首次引导。用户需要打开已安装的 ego lite，完成 onboarding，自行决定是否导入浏览器数据。按官方 Skill 的安装说明，必须等用户完成后再验证 `ego-browser` 运行环境；本轮没有读取、复制或导入个人浏览器数据。

当前 Tavro 的 MCP 开关仍关闭。新应用不覆盖或重启当前客户端，避免中断其他任务。新构建启动后才会读取已登记的 CUA；没有把本轮独立 MCP 握手说成现有会话已可调用。

最终仓库门禁 46 项中 26 项失败，涉及其他模块和全仓基线；关联单测有一个既有 Bot 提示文案的句号断言失败。已修复本轮引入的 CUA 随包英文索引遗漏，桌面、移动两份索引检查通过。移动完整类型检查另有 7 条错误，均不在本轮修改文件中。本轮代码未提交或推送，也没有修改其他会话的代码来绕过门禁。

新包只做本机开发签名，没有公开发布公证，也没有启动新 GUI 验收完整工具调用。界面证据来自组件夹具，工具证据来自 MCP 握手和包内 CLI；完整调用验收仍依赖上述系统权限与首次设置。

## 证据与验证

离线验证直接调用产品代码，在临时目录中执行 Skill 安装、重复安装与 Codex 模型目录补全，并验证 macOS、Windows、Linux 的命令和参数解析。Windows/Linux 是解析覆盖，未做其他平台实机桌面操作。

- [离线验证](assets/2026-12-04-native-codex-cua-ego/integration.json)：路径含空格、Unicode 和美元符号仍逐参数保留；两份 Skill 安装可重复执行；原生模型元数据与配置保留。
- [本机安装与 MCP 握手](assets/2026-12-04-native-codex-cua-ego/installation.json)：官方包哈希、签名身份、工具数量及当前授权状态。
- [验证汇总](assets/2026-12-04-native-codex-cua-ego/validation.json)：26 项 MCP 范围、禁用边界、文件同步及模型目录测试通过；桌面类型检查通过；移动端存在其他模块的类型错误。
- [界面回执](assets/2026-12-04-native-codex-cua-ego/fixtures.json)：720 CSS 像素目录与 960 CSS 像素对话框，明暗四张截图，无页面错误。夹具使用无头浏览器，不能代替真实客户端执行工具的验收。
- [最终门禁](assets/2026-12-04-native-codex-cua-ego/gate-final.txt)：桌面 Node、Web、CLI 与 Bot 类型检查通过；列出全部失败与运行命令，未隐藏失败。
- [发布构建](assets/2026-12-04-native-codex-cua-ego/build-javascript.result.json)、[签名及包内容核对](assets/2026-12-04-native-codex-cua-ego/package-result.json)、[包内工具验证](assets/2026-12-04-native-codex-cua-ego/packaged-tools.json)：构建 45.819 秒通过，构建及打包期间受检源码保持一致；没有模型请求或可见窗口启动。

针对性测试原始输出保存在[测试证据](assets/2026-12-04-native-codex-cua-ego/targeted-tests.txt)。最终夹具服务已关闭；本轮没有重启现有 Tavro，也没有遗留本次调试浏览器。

![Cua Driver 命令预填](assets/2026-12-04-native-codex-cua-ego/settings__mcp-servers__McpServersCatalog--cuaCommand.light.png)

## 自己复核

仓内已有 `.dravion/orca-toolchain` 的 Node 24.22.3 和 pnpm 12.18.0。以下命令不调用模型。

```sh
PATH="$PWD/.dravion/orca-toolchain/node_modules/.bin:$PATH" \
  timeout 60 node --import tsx config/scripts/diagnostics/verify-desktop-tools.mts

/Applications/CuaDriver.app/Contents/MacOS/cua-driver permissions status

.dravion/native-codex-cua-ego/package/mac-arm64/Tavro.app/Contents/Resources/bin/tavro \
  skills get cua-driver
```

完成首次设置后运行 `ego-browser skill`，确认包含结束标记，再用指南中的 Node.js 入口检查。新 Tavro 的设置中进入 MCP 服务器可查看 Cua Driver；服务器指向执行主机，手机不直接控制手机桌面。

## 来源与范围

本轮对应 [R97](../requirements.md#r97-native-codex-cua-ego-20261204) 和 [OT 完成记录](../milestones/OT-desktop.md#native-codex-cua-ego-20261204)。来源、固定版本和许可证见[来源登记](../source-provenance.md#native-codex-cua-ego-20261204)。此前耗额分析仍以[子代理审计](2026-12-04-subagent-quota-audit.md)为准；原生入口不保证子代理自动使用便宜模型。
