# 供应商与模型切换后思考等级滑块停在最低档且名称为空修复报告

日期：2026-12-19

范围：聊天模型/供应商选择弹窗与底部思考等级控件；供应商切换、模型切换、思考等级归一化与展示。

结论：已定位并修复切供应商或模型后思考等级丢失导致的空档位与滑块错位问题，定向单元测试和 Web 类型检查通过，改动提交在当前子分支，未合并、未打包、未修改 `/Applications/Tavro.app`。

## 1. 一句话结论

切换供应商或模型时，当前显示的思考等级此前只在来源为 `applied` 时才会带入新路由；新路由缺少 effort 后，设置与滑块层又没有兜底，最终把滑块索引算成 `-1` 并把等级名称渲染成 `—` 或空字符串。现在路由构建、会话选项与滑块展示三层都会把档位归一化到目标模型支持的有效值，并稳定显示可读名称。

## 2. 问题与根因

在模型弹窗的底部思考区域，切换供应商（例如 Antigravity 会话切到 `agentroute` 或其他 API 供应商）并切换模型后，滑块会停在最左侧最低档，标题「思考」后面的等级文字为空，连 `Low` / `Medium` / `High` 都没有显示。

第一条链路是路由构建丢失档位。`NativeChatSessionOptionPopover.routeFor` 之前只读取 `effort.valueSource === 'applied'` 的 `currentValue`，但 Antigravity 等原生会话的思考等级常以 `reported` / `default` / `dispatched` 上报，切换供应商时因此被当作未设置；同时 `nativeChatModelRoute` 只在传入合法 effort 时才计算目标模型支持的档位集合，effort 为 `undefined`、`''` 或非法值时直接生成不带 `effort` 的路由。切回客户端配置或原生模型时，`selectNativeChatModelOption` 也没有透传 `nativeEffort`。

第二条链路是展示层没有兜底。`nativeChatModelSettings` 在路由没有 effort 且没有默认档位时输出 `currentValue: undefined`；`NativeChatReasoningCard` 和 `EffortSlider` 找不到匹配档位时把 `confirmed` 设为 `-1`，滑块进入左侧扩展位，标题则回退到 `—` 或空字符串，正好对应现象中的「停在最低档」和「等级文字为空」。

## 3. 修复内容

**共享档位归一化。** `src/shared/agent-session/options/view/effort-level-order.ts` 增加 `effortCandidateValue`、`matchEffortChoice` 与 `resolveEffortChoice`。归一化优先保留目标模型支持的档位并支持大小写匹配；已排名旧档位不受支持时按排名向下回退；仍无匹配时采用可用默认档位，最后回退到最低正向有效档位，并过滤空值与非法 unlisted 项。

**路由构建保留并归一化档位。** `native-chat-route-model-choices.ts` 的 `nativeChatModelRoute` 现在始终按目标模型允许集合归一化 effort，模型无思考能力时不写 effort；新增 `buildNativeChatModelRoute` 统一处理 official 模型与默认档位回退。Popover 使用当前显示档位而不是仅限 `applied`，切回原生模型时 `selectNativeChatModelOption` 会携带当前 `nativeEffort`。`native-chat-effort-descriptors.ts` 抽出共用的档位描述辅助逻辑。

**会话选项与滑块展示兜底。** `native-chat-model-settings.ts` 的路由、官方和原生分支统一归一化 `currentValue` 与 `choices`，保留 Codex 配置默认档位的既有展示，无可用档位时清空并走不支持状态。`NativeChatReasoningCard.tsx` 保证标签非空，并对不可调模型在两种布局下展示说明而不是空标签滑块。`EffortSlider` 通过 `effort-slider-selection.ts` 处理空白值回退、大小写匹配、空标签回退与索引对齐；未修改任何前台动效或 CSS。

## 4. 验证

定向单元测试覆盖了切换供应商时保留支持档位、目标模型档位集合变化、旧档位不兼容、默认值为空、非法值、切回原生模型透传 effort 以及滑块空白值的索引与标签回退。执行命令与结果如下，原始输出见[单元测试](assets/2026-12-19-provider-model-switch-thinking-effort/unit-tests.txt)和[Web 类型检查](assets/2026-12-19-provider-model-switch-thinking-effort/typecheck-web.txt)。

```sh
node config/scripts/test-runtime/execution-policy/run-vitest.mjs run --config config/vitest.config.ts \
  src/renderer/src/components/native-chat/session/options/controls/ \
  src/renderer/src/components/ui/effort-tier.test.ts \
  src/renderer/src/components/ui/effort-slider.test.ts --maxWorkers=2
# 21 files, 92 tests passed

node config/scripts/typecheck/project-execution/run-typecheck-projects-in-parallel.mjs \
  --project=config/tsconfig.tc.web.json
# exit 0
```

改动文件上的 `oxfmt --write` 与 `oxlint` 也全部通过。`docs/bug-checklist.md` 已登记 BUG-056 及重构注意事项。

## 5. 未做与边界

本次只提交源码、测试、`docs/bug-checklist.md` 与本报告，没有合并分支、没有打包安装，也没有改动 `/Applications/Tavro.app`。

## 6. 参考

- 需求与防回归清单：`docs/bug-checklist.md`（BUG-056）
- 修复报告：本文件
- 单元测试与类型检查证据：`docs/reports/assets/2026-12-19-provider-model-switch-thinking-effort/`
