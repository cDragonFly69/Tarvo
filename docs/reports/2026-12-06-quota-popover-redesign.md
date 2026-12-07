# 多账号额度悬浮卡优化交付报告

日期：2026-12-06
范围：侧边栏额度环悬浮卡（Antigravity、Codex、Claude 等多账号展示与切换）
结论：已完成组件实现并通过格式化、Lint、Web 类型检查与浅色/深色真实组件渲染验收。

## 1. 一句话结论

多账号额度悬浮卡已按确认的多账号清晰区分版落地。每个账号都有固定颜色的首字母头像和清晰主名，当前账号在顶部展开大数字、健康度进度条和重置倒计时，其他账号以紧凑对比卡片并排呈现，点击可原地展开详情，当前账号紧张时会自动高亮推荐余额充足的备用号。

## 2. 做完了什么

**多账号视觉区分与同屏对比。** 为每个账号生成确定性颜色的首字母头像，优先展示备注名或邮箱前缀，完整邮箱放在副标题。当前使用中的账号放在顶部柔和底色卡片中，其他账号以紧凑小卡片列出各窗口剩余胶囊，点击任意非当前账号卡片即可原地展开完整明细。相关代码落在 `src/renderer/src/components/status-bar/usage/ProviderQuotaPopoverCard.tsx` 和 `src/renderer/src/components/status-bar/usage/provider-quota-card-groups.ts`。

**模型分组矩阵、健康度配色与重置倒计时。** 将原先冗长易截断的标签解析为“模型组 × 5小时 / 每周”的两列大数字与细进度条，复用已有健康度配色（剩余 ≤20% 黄色、≤10% 红色）和定时重置倒计时，同时在顶部与底部合并重复的提供商标题与更新时间。相关代码落在 `src/renderer/src/components/status-bar/usage/ProviderQuotaMetricsGrid.tsx`、`src/renderer/src/components/status-bar/usage/provider-quota-card-groups.ts` 和 `src/renderer/src/components/status-bar/usage/ProviderQuotaRingRail.tsx`。

**额度紧张时高亮推荐切换账号，并补齐 Codex / Claude 一键切换。** 当当前账号任一窗口剩余低于 10% 时，自动在可切换备用账号中找出余量最充足且各窗口均高于 20% 的账号，以浅绿边框和“建议切换”按钮突出显示；同时将 Codex 与 Claude 的账号切换能力一并接入悬浮卡（支持系统默认与托管账号，切换后自动刷新设置与额度并提示结果）。相关代码落在 `src/renderer/src/components/status-bar/usage/provider-quota-card-groups.ts`、`src/renderer/src/components/status-bar/usage/provider-quota-ring-accounts.ts`、`src/renderer/src/components/status-bar/usage/ProviderQuotaPopoverCard.tsx` 和 `src/renderer/src/components/status-bar/usage/ProviderQuotaRingRail.tsx`。

## 3. 没做完什么

**未提交当前修改。** 工作区中存在其他未提交变更，本次修改留在工作区未提交；重启或重新构建本地桌面应用后即可生效。

## 4. 证据

### 真实组件渲染截图（离屏 Fixture，浅色与深色）

以下两张图由 `pnpm fixtures:shot status-bar/usage/ProviderQuotaRingRail:multiAccountPopoverCards --theme=both` 在真实 React + Tailwind 主题环境下渲染生成，证明组件布局、配色、截断控制与浅/深色主题一致，不替代真实应用内点击切换账号的端到端测试。

![浅色主题真实组件渲染](assets/2026-12-06-quota-popover-redesign/implemented-light.png)

![深色主题真实组件渲染](assets/2026-12-06-quota-popover-redesign/implemented-dark.png)

### 静态检查与类型检查

对本次新增与修改的 5 个文件执行格式化（8ms）、Lint（0 warnings、0 errors，30ms）以及全量 Web 类型检查，全部通过。

```sh
files=(
  src/renderer/src/components/status-bar/usage/provider-quota-card-groups.ts
  src/renderer/src/components/status-bar/usage/ProviderQuotaMetricsGrid.tsx
  src/renderer/src/components/status-bar/usage/ProviderQuotaPopoverCard.tsx
  src/renderer/src/components/status-bar/usage/ProviderQuotaRingRail.tsx
  src/renderer/src/components/status-bar/usage/ProviderQuotaRingRail.fixture.tsx
)
npm_config_manage_package_manager_versions=false pnpm exec oxfmt --check "${files[@]}" && \
npm_config_manage_package_manager_versions=false pnpm exec oxlint "${files[@]}" && \
npm_config_manage_package_manager_versions=false pnpm tc:web
```

## 5. 怎么自己复核

在仓库根目录执行以下命令，可重新生成浅色与深色真实组件截图：

```sh
npm_config_manage_package_manager_versions=false pnpm fixtures:shot status-bar/usage/ProviderQuotaRingRail:multiAccountPopoverCards --theme=both
```

## 6. 参考

- 呈现规范：`docs/reporting.md`
- 悬浮卡主组件：`src/renderer/src/components/status-bar/usage/ProviderQuotaPopoverCard.tsx`
- 指标网格：`src/renderer/src/components/status-bar/usage/ProviderQuotaMetricsGrid.tsx`
- 分组与推荐逻辑：`src/renderer/src/components/status-bar/usage/provider-quota-card-groups.ts`
- 悬浮卡入口：`src/renderer/src/components/status-bar/usage/ProviderQuotaRingRail.tsx`
- Fixture：`src/renderer/src/components/status-bar/usage/ProviderQuotaRingRail.fixture.tsx`

---

修改留在当前工作区未提交。

## 补充：侧边额度环加粗优化（2026-12-06）

将 `src/renderer/src/components/status-bar/usage/ProviderQuotaRing.tsx` 中的外环线宽从 `6.67` 提升到 `10`（渲染约 `3.0px`）、内环线宽从 `5.33` 提升到 `8.5`（约 `2.55px`），并微调内外半径（`53` / `39.75`）与中心图标尺寸（`15px`），消除细线像素感。已通过 `oxfmt`、`oxlint` 与浅色/深色 fixture 截图验证。

![加粗后额度环（浅色）](assets/2026-12-06-quota-popover-redesign/rings-light.png)

![加粗后额度环（深色）](assets/2026-12-06-quota-popover-redesign/rings-dark.png)
