# 单会话用量胶囊与自定义模型单价表（2026-12-22）

本次在 `feat-session-usage-capsule-and-custom-pricing` 分支完成了单会话多模型用量/费用拆分、输出速率展示与自定义模型单价表能力，并接入聊天底栏指标区与全局用量弹窗。

## 改动摘要

共享层与前端组件分层隔离，避免与 `src/shared/skill-stats/` 及全局消耗明细内部逻辑产生合并冲突：

- 共享模型单价与会话聚合层（`src/shared/agent-usage/session-pricing/`）：
  - `default-model-pricing.ts`：内置 Claude、GPT、Codex、Gemini、DeepSeek 等常见模型参考单价（USD / 1M tokens），支持提供商前缀剥离、推理后缀/日期后缀规范化及前缀家族回退匹配，未收录模型返回 `null`。
  - `custom-model-pricing-storage.ts`：基于 `localStorage` 的自定义单价持久化（含无 `localStorage` 环境兼容与非负有限数校验），使用缓存快照与订阅通知保证 `useSyncExternalStore` 引用稳定。
  - `session-usage-summary.ts`：纯函数聚合当前会话所有 root turn 的输入/缓存/输出 Token、缓存命中率、最近/平均输出速率（无有效耗时时返回 `null`）以及按模型拆分的调用次数与估算费用。
- 前端 UI（`src/renderer/src/components/stats/model-pricing/` 与 `src/renderer/src/components/native-chat/usage/`）：
  - `ModelPricingEditor.tsx` 与 `ModelPricingDialogTrigger.tsx`：独立的轻量模型单价编辑器，支持会话模型一键回填、自定义单价保存/编辑/删除及一键恢复默认。
  - `SessionUsageCapsulePopover.tsx` 与 `NativeChatComposerWorkspace.tsx`：复用聊天底栏既有缓存指标触发器，点击展开「本会话用量 / 自定义模型单价」双视图 Popover，并提供「查看全局消耗明细」入口；同步在 `T3UsageModal.tsx` 头部提供隔离的自定义单价弹窗入口。
  - `en.json`、`zh.json`：补齐中英文文案并适配明暗主题语义色。

## 验证结果

在本地节点环境下执行全部门禁，所有检查均在最终代码修改后通过：

1. 定向 Vitest（4 个文件、21 条用例全部通过）：`session-pricing.test.ts`（8/8）、`SessionUsageCapsulePopover.test.tsx`（2/2）、`NativeChatComposerWorkspace.test.tsx`（7/7）、`workbench-render-smoke.test.tsx`（4/4）。
2. 类型检查：`config/tsconfig.node.json` 与 `config/tsconfig.tc.web.json` 均退出 0。
3. 代码格式与静态检查：全部新增与改动文件通过 `oxfmt --check` 与 `oxlint --deny-warnings`（0 warning / 0 error）。
