# 模型选择器的额度优先草图

日期：2026-12-08。范围：截图中的“选择提供商”弹层及其模型选择入口。

## 1. 一句话结论

已完成基于现有模型选择器的交互草图，可以切换模型分组、比较账号额度并试选模型。当前交付用于确认界面方案，使用合成账号和示例额度。

## 2. 做完了什么

**模型分组。** 保留提供商导航、账号列表和下方选择入口。Google 的 Antigravity 账号增加 Gemini、Claude、GPT 二级分组，Claude / GPT 的共享额度明确标注。点击账号可展开该组具体模型，试选后更新下方账号和模型名称。

**额度优先。** 账号按所选模型组的 5 小时剩余额度降序排列，同额再比较每周余量。每行用大圆环显示 5 小时额度、小圆环显示每周额度。当前账号保留高亮和文字标识，也参与排序。

**套餐与异常。** 账号名后紧跟套餐，Pro 使用宝石标识，Ultra 和 Max 使用皇冠及克制的金色强调。异常账号统一置底，认证失效和网络超时直接说明原因，并能展开处理方法；失败不显示成 0%，未知套餐明确标为未知。

## 3. 没做完什么

没有接入产品代码或真实账号，原因是用户明确要求先确认草图、之后再授权落地。模型名称、套餐、额度及失败原因都用于展示设计，正式实现需要沿用真实数据来源与错误分类。

## 4. 证据

无头 Chrome 完成 23 项检查，覆盖分组排序、会员标识、异常置底、账号展开、模型选择、回到入口、深色主题和 320px 窄屏。最终运行没有页面脚本错误，浏览器已关闭。

[验证结果](assets/2026-12-08-model-picker-quota-sketch/verification.json)与[复现脚本](assets/2026-12-08-model-picker-quota-sketch/verify-model-picker-quota.cjs)保存在报告同名目录。脚本读取当前草图生成预览，离线提供已安装的 Lucide 图标，验证期间不访问真实账号。

截图证明草图的布局与交互状态，不代表正式应用已实现该设计。

![模型选择器账号列表](assets/2026-12-08-model-picker-quota-sketch/picker-light.png)

![展开账号选择具体模型](assets/2026-12-08-model-picker-quota-sketch/models-expanded.png)

![失败原因及处理方式](assets/2026-12-08-model-picker-quota-sketch/failure-remedies.png)

其他呈现见[深色截图](assets/2026-12-08-model-picker-quota-sketch/picker-dark.png)与[320px 窄屏截图](assets/2026-12-08-model-picker-quota-sketch/picker-320.png)。

## 6. 怎么自己复核

在聊天草图中切换 Gemini、Claude、GPT，观察同一组账号的顺序随对应额度变化。点击账号展开具体模型，再点模型查看下方选择结果；点击异常账号的“处理方法”查看认证或网络问题的说明。

本机复现需要 Node 24、Python 3、Google Chrome、已安装的项目依赖，以及允许启动无头浏览器的权限。以下命令自动重新生成预览并执行检查，结束时关闭浏览器。

```sh
cd /Users/dragonfly/codeproject/Tavro
TAVRO_BACKGROUND_LAUNCH=1 /Users/dragonfly/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/bin/node docs/reports/assets/2026-12-08-model-picker-quota-sketch/verify-model-picker-quota.cjs
```

## 7. 参考

本次设计根据用户所附模型选择器截图，沿用 `docs/STYLEGUIDE.md` 的中性色界面及状态色。交互草图位于本聊天的 `model-picker-quota-sketch.html`。本轮属于设计讨论，没有宣告开发阶段完成，也没有提交或推送代码。
