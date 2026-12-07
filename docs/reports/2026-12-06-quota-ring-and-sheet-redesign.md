# 侧边栏额度环与多账号弹窗（方案 B）重构交付报告

本次优化按 `frontend-design` 与 Tavro 暗/亮色克制视觉规范，同步重构了侧边栏额度环的显示/交互逻辑以及多账号额度弹窗（方案 B 极简账号抽屉），在完整保留头像、账号与邮箱、会员套餐、额度、重置时间五要素的前提下，显著收紧纵向高度并强化了多模型分组辨识度。

## 改动摘要

- **侧边栏额度环显示逻辑**（`ProviderQuotaRing.tsx`）：收细双环描边（外环 `7.5`、内环 `6.5`）并留出清晰的同心呼吸间距；修复 `0%` 剩余时画成整圈实心红环的误导表现，改为虚线红轨加 12 点钟红色提示点，与 `1%` 剩余逻辑完全一致。
- **侧边栏额度环交互逻辑**（`ProviderQuotaRingRail.tsx`）：移除每 5 秒自动轮播账号的跳动行为，始终如实反映当前激活账号的真实额度；将原先压在环底边上的轮播圆点替换为右下角微角标（显示账号总数，当前账号额度告急且有健康备选账号时自动转为翠绿提示）；由 `HoverCard` 切换为 `Popover`，支持悬停 140ms 速览、点击固定展开、再点或按 `Esc` 收起，不再出现点击即关闭的冲突。
- **方案 B 弹窗与多模型清晰分层**（`ProviderQuotaMetricsGrid.tsx`、`ProviderQuotaPopoverCard.tsx`、`provider-quota-card-groups.ts`）：当前账号采用顶边状态条数据格，存在多个模型组（如 `Gemini` 与 `Claude / GPT`）时以独立带边框分组容器加专属色点标题（天蓝 / 琥珀）明显区隔；其他账号改为无套娃边框的发丝分隔列表行，完整展示头像、账号名、邮箱、分级套餐徽章、同色系模型额度摘要与重置倒计时，点击行内原地展开详情。

## 验证证据

- **静态检查**：`oxfmt`、`oxlint`（0 warnings / 0 errors）、`pnpm tc:web`（0 errors）全部通过。
- **渲染截图**：
  - 侧边栏额度环（暗色）：`docs/reports/assets/2026-12-06-quota-ring-and-sheet-redesign/ring-rail-dark.png`
  - 侧边栏额度环（亮色）：`docs/reports/assets/2026-12-06-quota-ring-and-sheet-redesign/ring-rail-light.png`
  - 多账号弹窗方案 B（暗色）：`docs/reports/assets/2026-12-06-quota-ring-and-sheet-redesign/popover-sheet-dark.png`
  - 多账号弹窗方案 B（亮色）：`docs/reports/assets/2026-12-06-quota-ring-and-sheet-redesign/popover-sheet-light.png`

![侧边栏额度环暗色渲染](assets/2026-12-06-quota-ring-and-sheet-redesign/ring-rail-dark.png)
![多账号弹窗暗色渲染](assets/2026-12-06-quota-ring-and-sheet-redesign/popover-sheet-dark.png)
![多账号弹窗亮色渲染](assets/2026-12-06-quota-ring-and-sheet-redesign/popover-sheet-light.png)
