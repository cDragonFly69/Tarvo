# 右侧底栏时钟随时区显示年月日

默认宽度可见完整日期、时间和偏移。时钟按图标右侧的实际空间逐级缩短，悬停仍能看全日期和时区。点击时钟可以同时查看所选城市和本机的日期、星期与时间。

## 实机结果

在 macOS 用 Playwright 连接隐藏的本地 Electron 构建，视口为 1440 × 900。用独立临时配置目录和测试仓库，传入 `--user-data-dir`、`--password-store=basic` 和 `--use-mock-keychain`，同时将 `TAVRO_DEV_USER_DATA_PATH` 指向该目录并核对实际路径。未修改 HOME。

为复现跨日，在渲染页将时刻固定为 2026-12-29 02:03:36 UTC。拖动侧栏分隔线后，四个常驻按钮占用 112px，底栏始终单行高 24px，未测到遮挡或裁切。

| 侧栏                                                                                                                                        | 显示                      |
| ------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------- |
| [350px 亮色](assets/2026-12-29-statusbar-clock-date/01-light-normal.png)和[暗色](assets/2026-12-29-statusbar-clock-date/02-dark-normal.png) | 2026-12-29 10:03:36 UTC+8 |
| 330px                                                                                                                                       | 2026-12-29 10:03:36       |
| [300px 亮色](assets/2026-12-29-statusbar-clock-date/03-light-narrow.png)                                                                    | 12-29 10:03:36            |
| 300px 并模拟额外 48px 插件占位                                                                                                              | 10:03:36                  |

[切换到洛杉矶](assets/2026-12-29-statusbar-clock-date/04-popover-timezone-switch.png)后，主时钟为 12 月 28 日周一 18:03:36，本机为 12 月 29 日周二 10:03:36。点击右上角关闭、按 Esc 和点击外部均关闭浮层。页面异常、ErrorBoundary、React #185 均为 0。

## 验证范围

本地分支起点缺少时钟，先快进至集成基线 `5715b11e6`，复用同基线的 Rust 和 macOS 原生产物。仓库未提供 Electron 技能，采用现有 Playwright 启动方式。未验证其他操作系统或触屏。

Node 24 下 `pnpm tc:node`、`pnpm tc:web`、严格 oxlint、oxfmt 和 `pnpm build:electron-vite` 通过。ClockStatusSegment、StatusBarSurface 和 workbench-render-smoke 共 16 项通过，包含四个工作台视图、跨年、隐藏暂停和卸载清理。

仓库增量检查 `pnpm check:changed --base=HEAD` 仍有 9 项失败，涉及外链、定时器、状态选择器、本地化覆盖、词条冲突、词条提取、测试收集、导入边界和 React Compiler。报错未指向本次修改文件。例如 GitPipelineTrigger 直接打开系统浏览器，安装脚本测试未被收集。未改动这些模块或放宽规则。
