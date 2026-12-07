# OT4 Muyu 2.0.15 环境检测还原

日期：2026-12-04。范围：R97 环境检测入口、弹窗及启动行为。

## 当前状态

环境检测已按参考版本重做账号菜单入口与中心弹窗，保留 Tavro 已有的配置预览和还原保护。六项检测分别显示状态、实际值与建议，系统大陆设置信号与服务地区限制分别提示。启动检测支持持久关闭，手动入口仍可重新启用。源码与界面验证已完成，当前尚未安装到日常使用的应用。

## 行为与边界

参考来自本机已安装的 Muyu 2.0.15，使用 REA 检查安装包，并通过 Craft Anything 核对行为结构。私有代码只保留在被忽略的分析目录，产品使用 Tavro 自有组件和已有环境服务实现。[工具回执](assets/2026-12-04-muyu-environment/current-artifact-tool-verification.json)

账号菜单提供本机检查，明确显示主机及 Claude、Codex、Gemini 选择器。聊天和设置内的既有入口继续使用原执行主机。默认启动检查只在本机桌面执行，等待引导完成和界面数据就绪；开关保存到当前桌面配置，保存失败会显示错误。

检测包含出口位置、定位服务、时区、地区、语言和匿名接口连通性。CN 地区与大陆时区可以触发设置警告；中文、简体中文本身不能证明人在大陆。Claude 的 CN/HK 地区提示依据核查当天的官方支持地区政策，不推断其他提供方政策。匿名 HTTP 401 只证明端点响应，不证明已登录或有模型权限。[政策核查](assets/2026-12-04-muyu-environment/claude-region-policy-evidence.json)

配置操作继续要求核实出口路由，先预览改动、保存原值，再请求系统授权；恢复时保留后来手改的冲突值。启动检测不会自动修改设置。本轮不触发真实账号登录或系统写入。

## 界面证据

下图使用合成地址及模拟状态，在隐藏浏览器渲染，证明布局与交互呈现，不代表真实出口或账号检测结果。原参考截图含私人信息，不进入报告。

![深色环境检测弹窗](assets/2026-12-04-muyu-environment/agent-environment__AgentEnvironmentPanel--dialog.dark.png)

[浅色弹窗](assets/2026-12-04-muyu-environment/agent-environment__AgentEnvironmentPanel--dialog.light.png) · [窄窗口](assets/2026-12-04-muyu-environment/agent-environment__AgentEnvironmentPanel--narrowDialog.dark.png) · [账号菜单](assets/2026-12-04-muyu-environment/app-rail__AppRailAccountMenu--signedInOpen.dark.png)

## 验证与复核

五个环境服务测试文件的 41 项测试通过，覆盖设置识别、匿名响应、路由校验、事务还原与设置页面白名单。隐藏浏览器验证六行、576px 弹窗、重检、复选框、设置回调、滚动、关闭、账号菜单入口及禁用启动检测通过；360px 下无横向溢出。初次门禁发现的本轮类型、样式与脚本问题已修正并重新验证。[测试输出](assets/2026-12-04-muyu-environment/verification/tests.txt) · [界面结果](assets/2026-12-04-muyu-environment/ui-verification.json)

系统设置按钮通过目标主机的固定枚举 RPC 打开 macOS 设置页，不接受任意命令或 URL；旧宿主没有新能力时不显示按钮。本轮没有实际打开用户系统设置或执行配置写入，真实系统授权与远程图形桌面效果不在截图验证范围。

源码位于 `/Users/dragonfly/codeproject/Dravion` 的 `tavro-main`，保留现有共享工作区改动，未提交、推送或安装。报告保留初次及最终门禁原始输出；全仓失败不会被记为本轮通过。

最终生产 main／preload／renderer 构建 30.18 秒通过，preload 导入与 renderer 启动图检查通过。最终门禁类型检查通过；46 项中 26 项失败，涉及共享工作区的其他 lint、格式、同步调用规则、国际化、关联单测及导入边界。最终输出没有再列出本轮环境检测文件的问题，因此仅声明本轮定向验证通过，不声明全仓通过。[最终构建](assets/2026-12-04-muyu-environment/verification/build-complete.txt) · [最终门禁](assets/2026-12-04-muyu-environment/verification/gate-complete.txt) · [源码指纹](assets/2026-12-04-muyu-environment/source-hashes.json)

```sh
cd /Users/dragonfly/codeproject/Dravion
export PATH="$PWD/.dravion/orca-toolchain/node_modules/.bin:$PATH"
python3 docs/reports/assets/2026-12-04-muyu-environment/run-check.py --name=tests --timeout=60 -- pnpm test src/main/agent-environment/agent-environment-report.test.ts src/main/agent-environment/agent-environment-service.test.ts src/main/agent-environment/agent-environment-network.test.ts src/main/agent-environment/system-environment-transaction.test.ts --maxWorkers=2
```

需求与完成记录见 [R97](../requirements.md#r97-agent-environment-20261201) 和 [OT-desktop](../milestones/OT-desktop.md)。
