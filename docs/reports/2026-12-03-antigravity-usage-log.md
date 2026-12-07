# R97 Antigravity 用量与实时使用日志

2026-12-03 开始，2026-12-04 续接验证。

## 结论

Antigravity 已接入用量数据链路，用量弹窗新增“使用日志”。界面能显示运行时真实上报的输入、输出、缓存和费用；未上报的数据明确显示“未上报”。源码与构建验证已完成，系统安装包尚未替换。

## 做完了什么

总览、模型及日期筛选接入 Antigravity，设置页与弹窗复用同一份数据。Antigravity 只读解析 Tavro 托管会话的持久日志，以会话 epoch 和序列判断变化，去重并复用未变化的会话；上下文占用不会当成请求消耗。

“使用日志”显示近 48 小时最新 200 条记录，包含时间、提供方、会话、模型、普通输入、输出、缓存读取、缓存写入、Token 合计和已上报费用。页面可见时每 5 秒读取，扫描最短间隔 15 秒，复用现有增量缓存；关闭页面会停止定时器。切换主机不显示旧主机数据，读取失败会保留已确认记录并显示错误。

未定价用量不会显示成零费用；只有未上报记录的 Antigravity 不显示伪造的零消耗图。日志页可以直接启用 Antigravity 统计。

## 数据边界

只读核对时，本机有 2 个 Antigravity 托管会话、12 个终态回合，均未上报请求 Token。实际已知总量为未知，不能声称为零。首次扫描读取 2 个会话，未变化的第二次扫描读取 0 个、复用 2 个。[真实数据源回执](assets/2026-12-03-antigravity-usage-log/verification/antigravity-source.json)

独立 Antigravity 应用尚未提供本实现可读取的逐请求消耗日志；当前支持范围是 Tavro 托管会话。更新发生在提供方写入用量后，不是逐个生成 Token 的动画。费用也不代表订阅账单。

## 验证

最终定向四个测试文件、七个测试通过，覆盖持久化修订去重、增量扫描、未知值、缓存分类和多提供方汇总。完整 Electron 主进程、preload 和 renderer 构建通过；明暗主题十张截图通过。隐藏浏览器还验证了自动出现新记录、失败保留、Antigravity 总览、未知计量、未定价和日志页启用入口。[最终定向测试](assets/2026-12-03-antigravity-usage-log/verification/tests-resume.txt) · [完整构建](assets/2026-12-03-antigravity-usage-log/verification/build-final.txt) · [最终 renderer 构建](assets/2026-12-03-antigravity-usage-log/verification/renderer-final.txt) · [界面断言](assets/2026-12-03-antigravity-usage-log/verification/ui.json)

下图使用合成记录验证界面，不能作为真实 Antigravity 消耗证明。

![使用日志](assets/2026-12-03-antigravity-usage-log/screenshots/stats__t3-code__T3UsageModal--logOverview.dark.png)

整仓增量检查仍有未通过项；最初发现的本轮格式、计时器、键值和翻译目录问题已修正。完整检查结果保留在[续接检查输出](assets/2026-12-03-antigravity-usage-log/verification/gate-resume.txt)，不能将定向验证写成全仓通过。

## 自己复核

使用包含本补丁的构建，打开“用量”，启用 Antigravity 后选择“使用日志”。有上报的回合显示具体数值，缺失字段显示“未上报”；完成新回合后日志自动更新。当前运行的旧安装包需要更新后才有此入口。本轮没有提交、推送或替换正在运行的应用。

来源沿用仓内 T3 Code MIT 用量界面与 Tavro 现有日志、宿主、扫描和桥接服务，没有引入另一套账本。见 [R97 需求](../requirements.md#r97-antigravity-usage-log)与 [OT 阶段记录](../milestones/OT-desktop.md#antigravity-usage-log)。
