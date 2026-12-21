# 聊天阅读与左侧栏配色

正文文件链接、阅读间距、回底按钮、输入卡片和左侧栏已经更新，指定检查通过，仓库增量检查仍有基线问题。

## 做完了什么

聊天正文用深青色无框文字和 14px 分类图标标记文件，暗色主题使用亮青色。点击仍由原有路由打开文件和定位行号。普通代码保留等宽灰底，测试文件和普通 TypeScript 文件用不同颜色。Antigravity 工具行和差异卡片继续使用透明胶囊。

正文行高调整到 1.68，列表项间距为 4px。滚动后顶部逐渐淡出，回到首行取消遮罩。磨砂回底按钮沿用工作者面板的避让距离。输入框采用 16px 圆角、上下 12px 留白和聚焦描边，沿用原圆形发送键和控件树。

左侧栏默认底色为淡冷灰，选中行与悬停行分别使用两档柔紫，暗色模式同步调整。保留自定义侧栏色、提供商图标、进行中徽标和 Seraph 额度入口。未改动状态订阅、宠物动画或工作组思考合并逻辑。

## 验证边界

自动识别要求宿主确认文件存在。无扩展名的独立行内单词仅识别 Makefile、Dockerfile、LICENSE、README、CHANGELOG、Gemfile 和 Procfile，其他此类文件仍可使用显式 Markdown 链接。命令、分支、提交号、地址与花括号通配示例保持普通代码。

本次按任务约定运行进程内渲染和静态检查，未做桌面像素截图、动效帧率测量或远端实机操作。没有打包、覆盖安装或推送。完整增量检查中的同步启动、翻译和 React Compiler 问题超出本次改动范围。

## 证据

[定向测试明细](assets/2026-12-21-t3code-typography-file-links-and-palette/vitest.csv)共 8 个文件、59 项通过。工作台的 Bot 主页、文件夹、普通项目和 TCode 四个视图均通过挂载检查，未触发 ErrorBoundary 或 React #185。冒烟测试仍输出模型目录及配对服务模拟响应为空的错误，不能据此判断真实服务可用性。

[门禁结果](assets/2026-12-21-t3code-typography-file-links-and-palette/checks.txt)记录类型、格式、静态分析与增量检查。按默认色值计算，正文链接在白色和深色背景上的对比度分别为 5.88 和 13.29，选中行辅助字分别为 4.89 和 5.13。自定义主题会改变结果。

## 复核

在仓库根目录使用 Node 24、pnpm 12.18.0 和锁文件对应的依赖。系统 pnpm 启动报 ENOEXEC，本机使用已有工具链的 Node 24.22.3 和 pnpm 入口。以下命令针对本次提交。

```sh
export TAVRO_BACKGROUND_LAUNCH=1
timeout 900 ./node_modules/.bin/vitest run --config config/vitest.config.ts --maxWorkers=2 $(tail -n +2 docs/reports/assets/2026-12-21-t3code-typography-file-links-and-palette/vitest.csv | cut -d, -f1)
timeout 900 pnpm tc:web
timeout 900 ./node_modules/.bin/oxlint --deny-warnings $(git diff --name-only HEAD^ HEAD -- src)
timeout 900 ./node_modules/.bin/oxfmt --check $(git diff --name-only HEAD^ HEAD -- src)
timeout 900 pnpm check:changed --base=HEAD^
```

## 参考

本次工作对应 [R97](../requirements.md) 和 [OT 阶段](../milestones/OT-desktop.md)。[来源登记](../source-provenance.md)记录了只读参照的 [T3 Code 快照](https://github.com/pingdotgg/t3code/tree/02b153c6c44999ff9090b3e8dc7fae4560b01032/apps/web/src)。具体配色以本次任务给出的色值为准。
