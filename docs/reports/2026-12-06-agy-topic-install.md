# 本机 Antigravity 社区插件安装

## 当前结论

本轮已装入29个插件，包括原版 Obsidian Prism、推理滑条、社区插件市场、Context Mode 和 Tavern。本轮插件的原生清单校验全部通过；尚未重启或重载 AGY，不能把安装成功当作所有界面与服务已经生效。

## 安装内容

本机客户端为 Antigravity 2.38.0，CLI 为 agy 1.5.25。插件安装在 `~/.gemini/config/plugins/`，上游源码与构建依赖保存在 `~/.local/share/antigravity-topic-plugins/`。依赖目录存在符号链接，不能在保留插件时随意删除源码目录。

话题页抓取期间显示118个仓库，API实际返回117项；其中发现26个根目录或标准隐藏目录插件清单，另补装编译后生成清单的 Tavern 和使用官方原生安装器的推理滑条。此前指定的 Prism 也单独安装，共29项。不把独立桌面程序、代理网关、Linux安装脚本和资料仓库冒充 AGY 插件。

| 分组           | 本轮插件                                                                                                                                                                                                  |
| -------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 原版视觉与侧栏 | obsidian-prism、antigravity-effort-slider、agy-community-marketplace、doc-viewer、agy-context、agy-diff、agy-idea、ai-quota-monitor、antigravity-fork-session、antigravity-account-manager、tavern-in-agy |
| 上下文与编排   | context-mode、antigravity-quota-guard、agy-memmark、pilah、agy-lite-research、agy-opencode-swarm、codex-swarm、antigravity-booster、biome、ag-sdd、conductor-memory                                       |
| 技能与语言     | master-skills、master-agent、antigravity-help、pinescript-agents、arabic-rtl、urdu-rtl、elecz                                                                                                             |

master-skills 经 agy 官方转换器装入2660个技能；未手动把这些内容拼入全局提示。社区市场、文档预览、上下文观察和Diff面板完成依赖安装、前端构建及重新注册；Tavern完成后端、单文件前端构建和官方安装脚本。

Prism使用上游 `1.0.9-beta.6`，提交 `0b1982b243fdd03d4b56344496b28eca77f052af`，原生sidecar已注册、安装副本文件哈希核对及离线构建检查通过。推理滑条使用官方安装器 `1.5.3`，下载的原生引擎和客户端经过安装脚本SHA-256检查，已向 `/Applications/Antigravity.app/Contents/Resources/app.asar` 写入动态加载入口。没有强退或重启正在运行的AGY。

## 本机兼容修正

本轮仅对安装副本修正新版AGY不接受的清单格式，保留上游源码作为原始参照。ag-sdd、Pine Script、Conductor Memory规则加上限定相应工作流的 `model_decision` 触发描述；Urdu已有的 `always_on` 字段转换为 `trigger: always_on`。Master Agent四个Agent的工具列表改为YAML数组；账号管理器的SessionStart钩子展开为AGY接受的command条目。

这些本机修正可能被未来的上游更新覆盖；它们不代表已向上游提交。修正后逐插件原生校验没有错误。部分上游警告仍存在，例如技能正文加载长度、插件版本或图标缺失、旧工作流目录未加载、过长MCP工具名称可能被宿主忽略；完整警告保留在校验回执中。

## 尚未验收

AGY没有重载，因此尚未验证当前窗口的Prism视觉、MCP连接、账号切换或外部IDE联动。插件依赖的OpenCode、Codex、IDEA及外部账号服务也没有统一执行真实请求；本轮未读取用户凭据或发送模型消息。可在完成当前AGY工作后正常重载或重启，再检查侧栏及对应功能。

最终全局列表可见31项，额外的 `adlc-antigravity` 与 `agy-fast` 在其他并发工作中出现，不计入本轮29项。`adlc-antigravity` 仍有Agent工具列表YAML错误；本轮未修改其他工作负责的插件。安装任务与浏览器测试进程均已结束，没有启动额外开机服务。

## 验证证据

本轮使用实际agy原生安装与校验，不是仅下载仓库。清单校验只证明宿主能够识别插件组件，不证明运行中每项功能均成功。

- [仓库扫描结果](assets/2026-12-06-agy-topic-install/topic-inventory.json)
- [原生批量安装命令与结果](assets/2026-12-06-agy-topic-install/native-install-results.json)
- [兼容包安装结果](assets/2026-12-06-agy-topic-install/compatibility-installs.json)
- [侧栏构建、依赖及重新注册](assets/2026-12-06-agy-topic-install/runtime-dependencies.json)
- [最终全局插件清单](assets/2026-12-06-agy-topic-install/installed-plugins.json)
- [逐项原生校验及上游警告](assets/2026-12-06-agy-topic-install/installed-validation.json)
- [汇总与范围口径](assets/2026-12-06-agy-topic-install/summary.json)
- [Tavern构建](assets/2026-12-06-agy-topic-install/tavern-build.log)及[安装](assets/2026-12-06-agy-topic-install/tavern-register.log)
- [滑条安装回执](assets/2026-12-06-agy-topic-install/effort-install.log)

## 自行复核与卸载

在本机终端运行 `agy plugin list` 查看清单，使用 `agy plugin validate ~/.gemini/config/plugins/<插件名> --json` 复核单个插件。使用 `agy plugin disable <插件名>` 暂停，或 `agy plugin uninstall <插件名>` 移除原生注册。推理滑条还修改了应用加载入口，彻底移除应遵循其上游卸载器，不把删除目录当作已还原应用。

## 来源

用户指定的入口为 [antigravity-tools话题页](https://github.com/topics/antigravity-tools)。每个实际下载仓库及默认分支见扫描记录；代码未复制进Tavro产品源码。本轮属于本机第三方软件安装，没有修改Tavro应用功能，也未执行Tavro整仓门禁。
