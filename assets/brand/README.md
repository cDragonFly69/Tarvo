# Tavro 品牌资产

当前产品统一使用 Tavro 名称和向右倾斜的 T 字标：主图为石墨黑底、暖白字形和亮橙色右侧切角，导航栏专用版（`tavro-nav.svg`）略微放宽斜缝以适配小尺寸显示。

当前源文件为 `tavro-app-icon.svg`、`tavro-nav.svg`、`tavro-mark.svg` 与 `tavro-menu-bar-template.svg`；`png/tavro-app-icon@2x.png`（1024×1024 透明圆角）、`tavro-app-icon.icns`（macOS 应用与 Dock）和 `tavro-app-icon.ico`（Windows 9 尺寸多帧容器）为对应平台产物。macOS 菜单栏采用 `png/tavro-menu-bar-template.png`（18×18）与 `@2x`（36×36）单色模板图（由系统自动适配深浅色），同步保留 `png/tavro-menu-bar-color.png` / `@2x` 彩色备选。运行 `pnpm build:icons` 同步到桌面构建入口，移动端沿用相同斜切 T 字标。

以下 Dravion 资产保留为历史设计和旧报告证据，不再用于当前应用。第三方模型提供商图标和许可保持原有归属。

---

# Dravion 品牌资产

**Dravion**（读音：德拉维恩）—— Dragon + Vision / Evolution。有龙的气势，但不直接使用 Dragon；定位为独立的 AI 基础设施品牌。

## 标志含义

- **D 字母主体**：Dravion 的首字母，也象征稳固的基座。
- **向后弯曲的龙角**：从字母主干顶部升起，代表龙的气势，但不直接画出一条龙。
- **竖瞳“龙眼”**：嵌在字母内部的镂空眼形，代表 Vision（洞察、可验收、可审计）。
- **渐变（余烬橙 → 洋红 → 紫罗兰）**：从火焰到智能，代表 Evolution。

## 文件

| 文件                                            | 用途                                                                         |
| ----------------------------------------------- | ---------------------------------------------------------------------------- |
| `dravion-mark.svg`                              | 图形标（头像、favicon、小尺寸场景）                                          |
| `dravion-logo-light.svg`                        | 横版标志，浅色背景                                                           |
| `dravion-logo-dark.svg`                         | 横版标志，深色背景                                                           |
| `dravion-app-icon-source.png`                   | 2026-11-20 用户指定的龙形应用图标历史原稿（1254 × 1254，保留原文件）         |
| `dravion-app-icon-refined-source.png`           | 2026-11-23 按用户 D 字母参考图精修的生成原稿（1254 × 1254 RGBA，保留原文件） |
| `png/dravion-app-icon@2x.png`                   | 当前应用图标（1024 × 1024，外侧透明）                                        |
| `dravion-app-icon.icns`、`dravion-app-icon.ico` | 当前图标的已验证多尺寸容器，供桌面打包复用                                   |
| `dravion-app-icon.svg`                          | 历史品牌渐变应用图标，保留作旧稿                                             |
| `dravion-product-lockups.svg`                   | 产品线组合：Dravion Core · Dravion Runtime · Dravion SDK                     |
| 其他 `png/*@2x.png`                             | 对应的 2 倍分辨率位图（透明背景）                                            |

## 颜色

| 名称                    | 色值      | 用途                           |
| ----------------------- | --------- | ------------------------------ |
| Ember（余烬橙）         | `#FF8A3D` | 渐变起点                       |
| Magenta（洋红）         | `#E5306B` | 渐变中段                       |
| Vision Violet（紫罗兰） | `#5B2BE0` | 渐变终点；产品名文字           |
| Ink（墨色）             | `#0E1020` | 浅色背景上的字标；深色背景底色 |
| Mist（雾白）            | `#F5F3FF` | 深色背景上的字标               |
| Slate（石板灰）         | `#6B6F80` | 浅色背景上的标语               |

## 字体

字标使用几何无衬线体：首选 Inter，回退为 SF Pro、Helvetica Neue、Arial。SVG 中的文字依赖系统字体；**正式印刷或对外发布前，要把文字转成轮廓（路径）**，避免在不同设备上显示不一致。

## 使用规范

- 图形标周围的留白不少于图形宽度的 1/4。
- 图形标的最小显示尺寸为 16px（favicon）；横版标志的最小宽度为 120px。
- 不要拉伸变形，不要改动渐变方向，不要给龙眼加描边或阴影。
- 产品名紧跟在 “DRAVION” 后面，使用细字重（Light），颜色为紫罗兰色。

## 桌面端变体（2026-10-29，用户确认）

桌面端（`platforms/desktop`）的界面参照 Codex 和 DeepSeek Harness：中性色界面，黑色文字，墨色主操作按钮。品牌色只出现在图形标和应用图标上。完整规则见 `platforms/desktop/AGENTS.md` 的“界面规范”。

| 用途                   | 取值                                                            |
| ---------------------- | --------------------------------------------------------------- |
| 正文、标题             | 系统 `.primary`（浅色模式下为黑色）                             |
| 主操作（发送、主按钮） | 墨色 Ink `#0E1020`（深色模式下用 Mist `#F5F3FF`）               |
| 状态与徽标点缀         | Magenta `#E5306B`                                               |
| 原图形标               | 品牌渐变 Ember → Magenta → Vision Violet                        |
| 当前应用图标           | 石墨黑圆角底、银白 D、青蓝上升笔画和右下蓝块（2026-11-23 修订） |

当前应用图标使用 2026-11-23 按用户参考图完成的精修原稿。导出保留原稿图形、材质和原生透明轮廓，将 alpha 0–8 的背景残留归零、alpha 253–255 的实体区域设为不透明，中间值线性适配。按 alpha 128 的主体边界等比缩放到 824 像素宽，在 1024 像素画布居中，保留原有边缘与阴影。使用本机 Python 3、Pillow 与 macOS `iconutil` 重新导出。

2026-11-27 桌面迁入 Orca 后，正式图标沿用上述已验证版本。ICNS 和 ICO 从原仓库版本恢复，摘要与 11 月 23 日的生成清单一致；不重新生成图像。以下命令同步到 `resources/build/` 和运行时／开发图标路径：

```sh
pnpm build:icons
```

入口为 `config/scripts/desktop-distribution/branding/sync-app-icons.mjs`。旧 `scripts/generate-app-icons.py` 及 Widget 资源可通过 Git 历史追溯；当前没有恢复旧客户端或 Widget 构建。Windows 容器复用不代表 Windows 实机验收。

macOS 的 16／32 像素 ARGB 条目写入预乘 alpha 通道，随后用 `iconutil` 解码全部十个尺寸，逐一验证透明度和黑白背景合成像素。验证成功后才覆盖交付图标，尺寸或像素不符时直接报错。

用户参考图、浅深背景尺寸预览、逐容器像素检查和来源哈希见 [2026-11-23 应用图标报告](../../docs/reports/2026-11-23-refined-app-icon.md)。2026-11-20 龙形原稿保留在原路径。

`platforms/desktop/Scripts/render-icons.swift` 与 `Assets/icon-source/icon-cream.png`、`icon-ivory.png`、`icon-sand.png`、`icon-ink.png` 仅保留为历史备选，不再是当前应用图标来源。页面主题和 Bot 头像不随应用图标变更。
