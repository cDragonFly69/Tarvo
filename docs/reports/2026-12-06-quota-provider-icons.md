# OT 额度圆环供应商图标调整报告

日期：2026-12-06
范围：R97 Google 账号头像的额度显示规则，包含 GPT／Codex
结论：源码已按要求调整，外圈固定显示品牌，账号头像保留在悬浮卡片中。

## 1. 一句话结论

Google 与 GPT 的外侧额度圆环已恢复原有供应商品牌图标，账号头像只在悬浮卡片内显示。横向、纵向及深浅主题的组件验证均通过；日常安装版尚未替换。

## 2. 做完了什么

外圈现在统一使用既有品牌组件。Google／Antigravity 显示 Gemini 图标，GPT／Codex 显示 OpenAI 图标；账号切换不会把外圈中心改成账号照片。

悬浮卡片继续显示账号名称、头像或占位与额度。实现移除了圆环的头像参数，保留原有额度几何尺寸和账号查询，不再由账号照片决定圆环中心图标。

## 3. 没做完什么

本轮没有打包或替换已安装 Tavro，交付是源码调整和组件证据。日常应用要体现变更，需要后续安装包含该修改的版本；当前无需用户重新登录。

整体增量门禁仍有既有静态规则、翻译及 React Compiler 等问题，本轮没有修改这些无关逻辑，也未宣称完整门禁通过。当前无需用户提供信息。

## 4. 证据

隐藏 Chrome 用真实组件验证 Google／GPT、纵／横布局、深／浅主题共 8 个场景，均通过。断言覆盖外圈品牌加载、外圈没有账号照片、悬浮卡片内照片加载以及移开后关闭；浏览器及本次 fixture 服务已结束。[机器回执](assets/2026-12-06-quota-provider-icons/hover-results.json)

截图使用合成账号与本地头像，视口固定为 1280 × 900 CSS 像素，像素密度为 2。GPT 场景特意提供合成头像，验证即使存在账号照片也只出现在卡片中；它不代表新增了 GPT 头像获取接口。

Google 纵向浅色：外圈仍是 Gemini 品牌，账号照片在卡片内部。

![Google 外圈品牌与悬浮卡片](assets/2026-12-06-quota-provider-icons/quotaHover.antigravity.light.png)

GPT 横向深色：外圈仍是 OpenAI 品牌，采用相同规则。

![GPT 外圈品牌与悬浮卡片](assets/2026-12-06-quota-provider-icons/quotaHoverHorizontal.codex.dark.png)

针对 3 个源文件运行一次增量门禁，31 项中 17 通过、14 失败，耗时 41.3 秒。格式、lint、Node／Web 类型检查和变更质量通过；失败为既有规则问题，圆环栏的 host 读取及定时器诊断对应本轮之前的实现。本轮只删除头像参数，未改动这些逻辑。[门禁输出](assets/2026-12-06-quota-provider-icons/scoped-gate-output.txt) · [范围和索引核对](assets/2026-12-06-quota-provider-icons/scoped-gate-result.json)

三个源文件与验证时的哈希一致，保留其他任务改动。首次验证脚本对内联品牌资源的 URL 判断失败，修正诊断后八项通过，见[诊断记录](assets/2026-12-06-quota-provider-icons/verification-attempts.json)。[源码差异](assets/2026-12-06-quota-provider-icons/source-changes.patch) · [文件哈希](assets/2026-12-06-quota-provider-icons/source-files.json) · [验证摘要](assets/2026-12-06-quota-provider-icons/verification.json)

## 6. 怎么自己复核

需要 Node 24、pnpm 12.18.0、现有工作区依赖和已安装 Chrome，运行环境须允许本地 fixture 服务。当前机器可执行下列命令；若临时工具链已清理，先准备同版本 Node 和 pnpm。

```sh
cd /Users/dragonfly/codeproject/Tavro
export PATH="/private/tmp/dravion-orca-toolchain/node_modules/node/bin:/private/tmp/dravion-orca-toolchain/node_modules/.bin:$PATH"
export TAVRO_BACKGROUND_LAUNCH=1
timeout 60 node docs/reports/assets/2026-12-06-quota-provider-icons/verify-hover.mjs
```

脚本会重写本报告的合成截图与回执，自动关闭自己启动的浏览器和服务，不启动日常 Tavro 应用。

## 7. 参考

本次是上一轮头像接入的显示规则修正，可以从以下入口追溯。

- [R97 需求](../requirements.md#r97-google-account-avatar-20261206)及 [OT 完成记录](../milestones/OT-desktop.md#quota-provider-icons-20261206)。
- [圆环组件](../../src/renderer/src/components/status-bar/usage/ProviderQuotaRing.tsx)、[圆环栏](../../src/renderer/src/components/status-bar/usage/ProviderQuotaRingRail.tsx)与[悬浮 fixture](../../src/renderer/src/components/provider-accounts/GoogleAccountAvatars.fixture.tsx)。
- [上一轮头像接入报告](2026-12-06-google-account-avatar.md)及[复用登记](../source-provenance.md)。

改动保留在 `tavro-main` 工作区，未提交、推送或替换安装版。
