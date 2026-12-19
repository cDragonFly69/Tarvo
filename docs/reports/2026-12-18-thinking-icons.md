# Tavro 思考图标选型

对应 [R97 思考状态图标调研](../requirements.md#r97-thinking-icons)。首选 01 Orbit，备选 04 Sparkle 2。保留 03 作为当前分支的对照。此次仅做设计对比，产品代码未变，思考状态显示属于基础体验。

![12 个候选在浅色与深色状态行中的效果](assets/2026-12-18-thinking-icons/grid.png)

## 取舍

01 的环和圆点能表达推理持续进行，静止时也能识别，且项目已有 Lucide。建议先保持图标静止，仅文字扫光，避免两处动画抢注意力。04 单星在小尺寸下最干净。02 和 06 更接近对方正在输入，09 适合提示，10 至 12 的内部细节在小尺寸下容易挤在一起。

从 [Phosphor 的 think 搜索](https://phosphoricons.com/?q=think) 开始，本次页面只显示 hands-praying。随后在 GitHub 的 Phosphor、Lucide 和 Tabler 仓库按语义扩展到气泡、轨道、灯泡、脑和星芒。未做全网穷举。

## 样张与来源

使用上游 SVG 在独立 HTML 样张中排版，Playwright 无头浏览器以 960 × 690、CSS 比例 1 截图。图标 19px，文字 14px。描边图标统一为 1.7，Phosphor 使用 Regular 原始轮廓。此图用于比较静态识别度，尚未在运行中的 Tavro 测试候选动效。

| 编号 | 图标库   | 固定版本源文件                                                                                                                                   |
| ---- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| 01   | Lucide   | [orbit](https://github.com/lucide-icons/lucide/blob/800d7ece06c5849706e449a2de95437cdc769bf8/icons/orbit.svg)                                    |
| 02   | Phosphor | [chat-teardrop-dots](https://github.com/phosphor-icons/core/blob/2b75f3ad12b420c9504ef05df8d2564a28f8500e/assets/regular/chat-teardrop-dots.svg) |
| 03   | Lucide   | [sparkles](https://github.com/lucide-icons/lucide/blob/800d7ece06c5849706e449a2de95437cdc769bf8/icons/sparkles.svg)                              |
| 04   | Tabler   | [sparkle-2](https://github.com/tabler/tabler-icons/blob/e38c1c2c9bce814509e68e0da4c02e1438d9231c/icons/outline/sparkle-2.svg)                    |
| 05   | Tabler   | [orbits](https://github.com/tabler/tabler-icons/blob/e38c1c2c9bce814509e68e0da4c02e1438d9231c/icons/outline/orbits.svg)                          |
| 06   | Lucide   | [message-circle-more](https://github.com/lucide-icons/lucide/blob/800d7ece06c5849706e449a2de95437cdc769bf8/icons/message-circle-more.svg)        |
| 07   | Phosphor | [sparkle](https://github.com/phosphor-icons/core/blob/2b75f3ad12b420c9504ef05df8d2564a28f8500e/assets/regular/sparkle.svg)                       |
| 08   | Tabler   | [bubble-text](https://github.com/tabler/tabler-icons/blob/e38c1c2c9bce814509e68e0da4c02e1438d9231c/icons/outline/bubble-text.svg)                |
| 09   | Phosphor | [lightbulb-filament](https://github.com/phosphor-icons/core/blob/2b75f3ad12b420c9504ef05df8d2564a28f8500e/assets/regular/lightbulb-filament.svg) |
| 10   | Phosphor | [brain](https://github.com/phosphor-icons/core/blob/2b75f3ad12b420c9504ef05df8d2564a28f8500e/assets/regular/brain.svg)                           |
| 11   | Lucide   | [brain-circuit](https://github.com/lucide-icons/lucide/blob/800d7ece06c5849706e449a2de95437cdc769bf8/icons/brain-circuit.svg)                    |
| 12   | Tabler   | [brain-ai](https://github.com/tabler/tabler-icons/blob/e38c1c2c9bce814509e68e0da4c02e1438d9231c/icons/outline/brain-ai.svg)                      |

保留三家上游的[许可与署名](assets/2026-12-18-thinking-icons/LICENSES.txt)。接入时优先使用已有依赖，新增资源需保留对应许可。
