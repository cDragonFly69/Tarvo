# Tavro 内安装 agy-fast 与前端设计技能

本轮按[R97需求](../requirements.md#r97-agent-addons-20261207)补齐 Tavro 内的工具和技能安装入口。agy-fast 使用原版 MCP 服务，gemini-frontend-design 使用原始技能正文，沿用 Tavro 既有安装、发现和会话加载。

## 使用方法

agy-fast 在「设置 → MCP 服务器 → 添加服务器」中搜索并添加。Tavro 保存固定版本命令，首次连接自动通过 npx 下载；执行主机需要 Node.js 20 或以上以及首次下载所需网络。添加后可在服务器管理页选择智能体和工作区，保持每个会话独立进程。

设计技能在「技能」页顶部点击 gemini-frontend-design 的「安装」。安装采用 Tavro 随包的固定内容，无需外部 agy 或 Tavro 云账号；完成后在聊天输入 `/`（Codex 输入 `$`），选择该技能并描述需求，例如“使用 gemini-frontend-design 重做当前页面，沿用项目设计规范”。安装不会代替用户选择模型或账号。

工具会由智能体按任务调用，也可以明确要求“使用 agy-fast 批量搜索并执行检查”。本轮验证包括实际 Tavro MCP 桥接；未主动发送收费模型请求，不把工具就绪等同于每个模型都会调用。

## 实现与来源

agy-fast 固定为 `0.3.4`，使用上游 `npx -y agy-fast@0.3.4 mcp`；没有复制 AGY 注入器、SessionStart 钩子或自动更新程序。工具目录复用现有主机 MCP 添加、开关和会话投递，API 隔离目录无需继承 AGY 插件。

设计技能来自 [google-gemini/demolab](https://github.com/google-gemini/demolab/tree/6a5e364114af46a31afd64f833a41e3d83271da6/skills/gemini-frontend-design)，固定提交 `6a5e364114af46a31afd64f833a41e3d83271da6`，SHA-256 `ddb259be8994bd83beaac0c70eaa0d199175c4b54e4200bed5b82c0ec1614e23`。正文与本机已装副本完全一致，保留 Apache-2.0 许可证与来源，进入现有随包技能生成清单。

技能页复用 AgentSkillSetupPanel，显示安装、已有内容处理、更新和使用提示。安装目标沿用执行主机解析；远端在远端安装，旧服务不支持新技能源时明确失败，不回退写本机。WSL 沿用现有安装入口。本轮真实运行验证在 macOS ARM64，未实测 Windows、Linux 或远端。

验证发现 CLI 的安装白名单原先来自使用指南，导致新技能源在界面可安装、CLI 却拒绝。CLI 安装与更新改为通过既有安装服务读取同一份技能源名称和别名，保留原使用指南命令的职责。上游技能正文单独排除格式重写，保持来源字节与生成清单一致。

## 验证与交付状态

真实 stdio 服务完成初始化和 5 个工具调用，8 项断言通过，包括失败原子编辑不改文件、成功修改两个临时文件、读取符号及运行实际 Node 检查。临时非 Git 目录和 transport 均已清理。[脚本与结果](assets/2026-12-07-agent-addons/verify-agy-fast.json)保留完整请求、返回及清理记录。

真实安装器将原文写入共享目录、Antigravity 和 Claude 目录；Codex 从共享目录读取。Antigravity API 隔离目录通过现有技能链接读取同一文件，重复计划保持已有内容。[安装验证](assets/2026-12-07-agent-addons/skill-install.json)记录摘要与断言。

本机已通过现有 RPC 登记 agy-fast，并通过 `tavro mcp connect` 实际取得全部工具；未覆盖同名配置。[本机安装回执](assets/2026-12-07-agent-addons/host-addon-install.json)记录服务器标识和桥接结果。界面使用真实组件的明暗、窄屏夹具，截图保存在同名证据目录。

本机设计技能已通过 CLI 的实际安装器进入共享目录并供 Claude、Antigravity 使用，已有 AGY 副本保持原内容。[安装回执](assets/2026-12-07-agent-addons/local-skill-install.json)记录各位置的实际操作，没有强制覆盖。

定向 lint、生产资产构建和 CLI 闭包检查通过，编译后的 CLI 能识别新增技能并保持已有副本。候选 `1.4.215-local.1796635060182.972794430564` 的 7,114 个文件与冻结清单一致，开发者签名复核通过；本机包未公证，不作为公开发行包。

`check:changed --base=HEAD --timeout=1` 最终仍有 27/46 项失败，含其他路径的类型、旧命名导入、格式与仓库基线问题；本轮产品路径没有出现在最终错误中。完整输出在[门禁日志](assets/2026-12-07-agent-addons/check-changed-final.log)，不宣称整仓可发布。新增证据文件的格式已另行整理。

当前安装版为 `1.4.215-local.1796640589113.972794430564`。中断后核对发现本机已有更新构建，因此未用旧候选覆盖，也没有重复重启；原安装任务没有提交，准备的临时 plist 已删除。[最终回执](assets/2026-12-07-agent-addons/installed-final.json)记录当前版本与摘要。

当前安装版的签名及 CLI 复核通过；1100×800 隐藏窗口中，技能卡片显示 Up to date，agy-fast 点击添加后直接出现在主机工具列表，无需填写命令。页面错误为零，可见窗口数为零，测试进程与临时资料目录均已清理。见[当前安装版验证](assets/2026-12-07-agent-addons/installed-app/packaged-smoke.json)、[技能页](assets/2026-12-07-agent-addons/installed-app/packaged-skills.png)及[工具页](assets/2026-12-07-agent-addons/installed-app/packaged-mcp-added.png)。恢复后的实际会话还通过已加载的 agy-fast.read_slices 读取了目录配置，[调用回执](assets/2026-12-07-agent-addons/installed-app/session-mcp-read.json)保留在证据中。
