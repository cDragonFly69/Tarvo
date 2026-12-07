# 更新入口、聊天收纳与官方上下文默认值

日期：2026-12-07。范围：R97 本轮追加需求，OT 桌面实现。

## 1. 一句话结论

更新入口和聊天收纳已在源码中完成，界面验证与生产构建通过。同一回合只显示一份计划，过程结束自动收起。上下文保留客户端官方默认策略；整仓门禁仍有既有及并发改动的失败，本轮没有替换安装版。

## 2. 做完了什么

**检查更新。** 账号菜单只显示“检查更新”。发现新版后，侧栏额度图标上方显示下载入口；点击显示环形进度，并将安装意图交给主进程，下载成功后调用既有安装和重启流程。切换页面不会丢失该意图，失败仍可重试，组织策略和系统安装限制保留。

**聊天只留一份计划。** 最新计划和文件摘要放在回复正文前，去掉输入框上方的计划浮层，以及工具过程中的重复计划卡。工具过程仍保留其他工具记录和失败；不属于普通回合的独立记录仍能显示自己的计划。推理与文件详情默认收起，步骤和节点执行时展开，结束后收起，用户可手动再展开。

**遵循官方上下文。** 窗口容量和压缩触发点是不同数值。核对了本机配置、Tavro 启动参数和公开官方文档，没有发现需要移除的窗口或压缩覆盖值，因此没有凭模型名称写死统一小窗口。Gemini 在这里通过 Antigravity 的 `agy acp` 运行，不套用 Gemini CLI 的设置。

## 3. 未完成的验证与限制

界面证据来自真实 React 组件、固定视口和合成会话，证明展示、位置、去重与交互。主进程状态机验证证明明确请求的目标版本只触发一次安装调用，不证明真实安装包下载、系统安装及重启已成功。本轮没有触发日常 App 重启或替换安装版。

上下文核对使用官方资料和只读配置检查，没有为了压缩测试消耗真实账号 token。Antigravity 官方说明会在接近模型限制时自动压缩，但未给出可通用硬编码的阈值；实际值继续由运行客户端决定。

整仓增量门禁未通过，不能据此宣称可以发布。失败包含旧 `dravionTools` 接口的类型错误、其他并发文件的格式和设计规则、旧基线及测试收集问题。三个更新旧测试也失败：两个仍要求禁止发布更新，但当前 HEAD 已启用更新；另一个 macOS 测试 mock 缺少已存在的 `TAVRO_APP_UPDATES_ENABLED` 导出。本轮没有改动这些策略或测试。

这些阻塞需要在所属改动中修复后再验收整仓，无需用户在这里批准另一套更新策略。本轮删除旧计划浮层时发现检查脚本仍读取已删除文件，已改为排除 Git 明确记录的删除项，继续检查其余文件；没有恢复死组件来绕过检查。

## 4. 证据

真实组件交互的 10 组检查全部通过，覆盖明暗主题、窄宽度 Claude、无用户提示回合、节点完成与重新执行、下载重试，以及计划唯一性。页面错误为零，退出时已关闭本次服务和无头浏览器。两次自动权限审批超时未执行后，经用户允许重试，最终复验成功。

定向更新状态机的 2 个文件、6 项测试通过。主进程、预加载与界面生产构建通过，沙箱预加载校验通过；构建仍保留已有的 `node:crypto` 浏览器外部化警告。

最终门禁覆盖当时工作区的 172 个改动文件，44 项检查中 18 项通过、26 项失败，用时 52.2 秒；关联测试 63 项通过、3 项失败。本轮文件没有新增的类型、代码风格或设计规则报错；本轮修复后 UpdateCard 的编译退化基线已按实测从 10 降为 8。逐项输出与源码哈希见下列记录。

- [交互验证结果](assets/2026-12-07-update-chat/interaction-results.json)
- [可复跑交互脚本](assets/2026-12-07-update-chat/verify-interactions.mjs)
- [官方上下文依据与配置检查范围](assets/2026-12-07-update-chat/context-audit.json)
- [更新状态机测试](assets/2026-12-07-update-chat/updater-tests.txt)
- [生产构建摘要](assets/2026-12-07-update-chat/build-summary.txt)
- [最终门禁输出](assets/2026-12-07-update-chat/gate-final.txt)
- [验证结果与源码哈希](assets/2026-12-07-update-chat/verification-summary.json)

执行中只显示一份计划，文件摘要仍然收起。

![执行中的单一计划](assets/2026-12-07-update-chat/chat-running-light.png)

执行结束后，步骤和文件摘要位于回复前并自动收起。

![完成后的摘要](assets/2026-12-07-update-chat/chat-completed-dark.png)

菜单使用短文案，侧栏下载展示进度。

![检查更新菜单](assets/2026-12-07-update-chat/check-update-menu-light.png)

![下载进度](assets/2026-12-07-update-chat/download-progress-light.png)

## 5. 自己复核

需要 Node 24、pnpm 12.18.0、已安装依赖，以及本机 Chrome。组件验证只监听回环地址，使用无头浏览器，不打开用户窗口。

```sh
TAVRO_BACKGROUND_LAUNCH=1 timeout 120 node docs/reports/assets/2026-12-07-update-chat/verify-interactions.mjs
TAVRO_BACKGROUND_LAUNCH=1 timeout 60 pnpm test src/main/updater/lifecycle/updater-requested-install.test.ts src/main/updater/lifecycle/updater-automatic-install-activity.test.ts --maxWorkers=2
TAVRO_BACKGROUND_LAUNCH=1 timeout 180 pnpm run build:electron-vite
TAVRO_BACKGROUND_LAUNCH=1 timeout 900 pnpm check:changed --base=HEAD --timeout=1 --maxWorkers=2
```

## 6. 参考

本次在现有 updater、Collapsible、回合归属和 disclosure 存储上修改，没有引入另一套更新或聊天实现。截图中的消息和版本是验证夹具，不是真实发布记录。

- [R97 需求](../requirements.md#r97-update-chat-context-20261207)
- [OT 完成记录](../milestones/OT-desktop.md#update-chat-context-20261207)
- [呈现规范](../reporting.md)

代码留在当前工作区，未提交、推送或发布。并发任务对认证部署、模型来源等模块的改动保留。
