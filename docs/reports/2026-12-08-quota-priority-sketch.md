# 额度优先的账号面板草图

日期：2026-12-08。范围：左下角额度环展开后的账号额度视图，以及账号列表可复用的额度表达。

## 1. 一句话结论

已完成可交互草图，可以比较不同模型池的额度、切换排序和展开失败原因。当前交付用于讨论设计，账号、套餐、额度和失败原因均为示例。

## 2. 做完了什么

**额度优先。** 所选模型池按 5 小时剩余额度从高到低排列，同额再按每周剩余排列。点击 Gemini 或 Claude / GPT 列名切换排序。当前使用账号保留标识，也参与排序。

**模型与周期明确区分。** 两个模型池分别成列，5 小时和每周各用一个带百分比的小圆环。点击账号展开较大的额度圆环和重置时间；Claude / GPT 在明细中标注共享。

**套餐与失败原因。** 套餐紧跟账号名，Pro 使用宝石图标，Ultra 使用皇冠徽章。认证失效与请求超时统一放到底部，直接显示具体原因，展开后提供处理方式。失败账号不显示伪造的 0%，未知套餐直接写“套餐未知”。

## 3. 没做完什么

产品接入尚未开始，因为用户明确要求先看草图、之后再决定落地。本轮未修改产品源码，也未切换真实账号或请求真实额度；正式接入需要按实际接口返回值映射套餐、共享关系和错误原因。

## 4. 证据

无头 Chrome 完成 17 项检查，覆盖两个模型池排序、异常账号置底、失败与 0% 的区分、原因展开、额度明细、关闭及重开、深色主题和 320px 窄屏。运行期间没有页面脚本错误，验证结束已关闭本次浏览器。

[验证结果](assets/2026-12-08-quota-priority-sketch/verification.json)记录实际检查项目。[验证脚本](assets/2026-12-08-quota-priority-sketch/verify-quota-priority.cjs)可复现交互。图标使用仓库已安装的 Lucide 在预览中离线提供，验证未访问外网。

以下截图证明草图布局与交互状态，不证明正式应用或远端账号接口已完成接入。

![浅色账号额度总览](assets/2026-12-08-quota-priority-sketch/overview-light.png)

![深色账号额度总览](assets/2026-12-08-quota-priority-sketch/overview-dark.png)

![失败原因与处理说明](assets/2026-12-08-quota-priority-sketch/failure-reasons.png)

![分模型的圆环额度明细](assets/2026-12-08-quota-priority-sketch/detail-light.png)

窄屏截图见[320px 账号列表](assets/2026-12-08-quota-priority-sketch/overview-320.png)。

## 6. 怎么自己复核

在本聊天的交互草图中，点 Gemini 和 Claude / GPT 比较账号顺序；点账号看额度明细；点异常账号的“查看原因”展开原因及处理方式。

本机复现需要 Node 24、Python 3、Google Chrome 和已安装的项目依赖。以下命令只读取草图并运行无头浏览器；浏览器需要当前环境允许启动子进程。

```sh
cd /Users/dragonfly/codeproject/Tavro
python3 /Users/dragonfly/.codex/plugins/cache/openai-curated-remote/visualize/1.0.89/skills/visualize/scripts/render.py /Users/dragonfly/.codex/visualizations/2026/12/08/01a253b0-6d44-7460-927c-4e458374c73f/quota-priority-sketch.html /private/tmp/quota-priority-preview.html
TAVRO_BACKGROUND_LAUNCH=1 /Users/dragonfly/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/bin/node docs/reports/assets/2026-12-08-quota-priority-sketch/verify-quota-priority.cjs
```

## 7. 参考

本次是用户补充的设计讨论，没有宣告任何开发阶段完成。沿用 `docs/STYLEGUIDE.md` 的简洁中性色界面与本聊天已有额度面板方案；前轮实施报告见 [额度环弹层报告](2026-12-08-quota-ring-popover.md)。本轮未提交或推送代码。
