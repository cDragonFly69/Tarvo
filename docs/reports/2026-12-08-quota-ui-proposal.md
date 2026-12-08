# Tavro 额度界面交互设计预览

日期：2026-12-08。范围：R97 现有额度圆环、账号详情及模型菜单的设计预览。

## 结论

交互稿已完成，可以体验提供商选择、模型池切换、账号展开与切换、额度刷新及异常状态。建议保留现有额度入口，把两个窗口的剩余量与恢复时间分别展示。所有账号与数值均为示例，本轮交付是设计预览。

## 做完了什么

先检查了当前工作区的额度组件、当天两份额度报告及其截图。当前版本已有侧栏额度圆环、账号可用数量、详情中的多模型池、原地展开和模型菜单里的 5h / 7d 摘要，本方案沿用这些能力。

详情面板把“提供商、当前账号、模型池、两个额度窗口、其他账号”按阅读顺序排开。每个窗口使用完整一行，百分比右对齐，恢复时间放在对应进度条下；额度偏低时才强调推荐切换，平时按钮保持次要层级。

模型菜单继续保持紧凑，但将原来一条进度条拆成 5h 和 7d 两条短条，分别显示恢复时间。两个窗口不能相加，也不推算成一个总额度。侧栏圆环和模型摘要随当前示例账号同步更新。

五种状态覆盖正常、低额度、耗尽、尚未获取和刷新失败。未知显示“未获取”；刷新失败保留旧读数并明确标注，排除在可用账号数之外。切换说明只指向后续消息，符合现有 ADR-084 的语义。

## 尚未核实的部分

小红书短链已解析到笔记 `6b0e41a9000000002c021664`，正常 GET 最终进入登录页；公开笔记页同样被重定向到登录页。浏览器连接也未建立，因此没有看到视频画面，不能声称复刻或借鉴了其中的具体样式。要逐项比较视频，需要提供额度界面截图或可观看的片段。

本轮没有接入真实账号、修改产品组件、构建或安装 Tavro。设计稿不证明 Google AI Pro 的真实额度、恢复周期、账号资格或远端调用状态；这些仍须以现有服务端读数和实际账号结果为准。

## 证据

最终无头 Chrome 检查共 20 项通过，验证记录包含账号展开时顶部位置、两个入口切账号同步、键盘切模型池、Escape 关闭、低额度、耗尽、未知及旧读数状态。1024、768、736、414、375、320 CSS 像素均未发现横向溢出，无页面脚本异常，检查浏览器已关闭。

这些是独立设计原型的浏览器证据，不是生产 Electron 或真实账号验收。设计控件在本地预览中由检查桩模拟，交付稿仍使用宿主提供的 Tweak 控件。

按仓库要求尝试一次 `timeout 900 pnpm check:changed --base=HEAD --timeout=1 --maxWorkers=2`，但 pnpm 12.18.0 启动即报 `spawnSync .../bin/pnpm ENOEXEC`，检查没有开始。格式工具同样无法通过 pnpm 启动；脚本 `node --check` 和文档 `git diff --check` 通过。当前可用 Node 为 26.12.1，未找到约定的 Node 24，因此本轮不声明产品门禁或指定版本环境验收通过。[环境阻塞记录](assets/2026-12-08-quota-ui-proposal/gate-result.json)

[交互检查记录](assets/2026-12-08-quota-ui-proposal/validation.json)与[复核脚本](assets/2026-12-08-quota-ui-proposal/verify-prototype.cjs)均保留在仓库。交互源码见同目录 `tavro-quota-preview.html`。

![浅色方案，左侧额度明细与右侧模型摘要](assets/2026-12-08-quota-ui-proposal/proposal-light.png)

![低额度状态，推荐账号与剩余红色虚线段](assets/2026-12-08-quota-ui-proposal/proposal-low.png)

[暗色截图](assets/2026-12-08-quota-ui-proposal/proposal-dark.png)、[375 像素窄屏截图](assets/2026-12-08-quota-ui-proposal/proposal-mobile.png)和[未获取截图](assets/2026-12-08-quota-ui-proposal/proposal-unknown.png)展示其余状态。

## 怎么复核

聊天中的预览可以直接操作。点击侧栏 C、A、G 切换提供商；点击其他账号展开详情或切换；模型菜单里的账号选择同步更新。设计控件提供五种状态、两种密度及恢复时间开关。

自动复核需要仓库依赖、已安装 Chrome 及 visualize 的渲染工具。以下命令在仓库根目录运行，只启动独立无头浏览器，结束后自动关闭。

```sh
python3 /Users/dragonfly/.codex/plugins/cache/openai-bundled/visualize/1.0.130/skills/visualize/scripts/render.py \
  docs/reports/assets/2026-12-08-quota-ui-proposal/tavro-quota-preview.html \
  /private/tmp/tavro-quota-preview-rendered.html
TAVRO_BACKGROUND_LAUNCH=1 timeout 60 node \
  docs/reports/assets/2026-12-08-quota-ui-proposal/verify-prototype.cjs
```

## 参考与实施位置

本方案追溯 R97 的 Antigravity 额度需求及 ADR-084。继续实施时应复用既有组件、额度投影和账号切换回调，不迁入原型中的合成数据或另建额度服务。

| 设计部分                 | 现有实现位置                                                                                       |
| ------------------------ | -------------------------------------------------------------------------------------------------- |
| 侧栏入口与弹窗锚点       | `src/renderer/src/components/status-bar/usage/ProviderQuotaRingItem.tsx`                           |
| 当前账号与其他账号操作   | `src/renderer/src/components/status-bar/usage/ProviderQuotaPopoverCard.tsx`                        |
| 两个窗口的数值与恢复时间 | `src/renderer/src/components/status-bar/usage/ProviderQuotaMetricsGrid.tsx`                        |
| 模型菜单的双窗口摘要     | `src/renderer/src/components/native-chat/session/options/controls/NativeChatProviderField.tsx`     |
| 摘要计算与字段投影       | `src/renderer/src/components/native-chat/session/options/controls/provider-field-quota-summary.ts` |

阶段记录见 [OT 完成记录](../milestones/OT-desktop.md#quota-ui-proposal-20261208)。当前参考为[紧凑额度报告](2026-12-08-provider-field-compact-quota.md)及[额度动效报告](2026-12-08-quota-visual-motion-and-badge.md)；配色与尺寸依据 `docs/STYLEGUIDE.md` 及 `src/renderer/src/assets/main.css`。

已检索本机额度相关实现与 GitHub 的 Antigravity 额度面板候选。本轮只复用 Tavro 既有信息结构和视觉语义，没有导入第三方产品源码或媒体素材，无新增来源登记。小红书参考链接为用户提供的 `https://xhslink.com/o/4RxuqpCOpYc`，未获得视频内容。

保留原分支与既有改动，本轮未提交或推送。
