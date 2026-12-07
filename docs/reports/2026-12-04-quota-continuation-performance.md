# Tavro 额度恢复续接、模型切换提醒与性能优化

日期：2026-12-04。范围：R97 同日追加的自动/手动恢复、同会话切换提醒与用量日志优化。

## 1. 一句话结论

额度恢复后的自动或手动继续、切换 API/模型后的消息分隔提醒已经实现，相关状态、组件界面、生产构建和签名包内容验证通过。用量日志处理的耗时与临时内存明显降低。后台启动验证的系统执行审核仍超时，新版尚未安装，当前应用仍是旧版。

## 2. 做完了什么

**按这次暂停选择继续方式。** 额度提示卡提供“恢复后自动继续”和“手动继续”，选择会保存。可以先切换 API 或模型，再继续原会话；不另开聊天、不丢弃原任务内容。自动续接停止重试或无法确认送达时，卡片明确提示检查最后回复后手动继续。

**恢复须看到实际可用额度。** 同账号充值后取得有效新读数，可以在预计重置时刻前恢复。GPT 保护保持 1% 阈值，5 小时和周额度任一仍触线就等待；旧缓存、读取错误、缺少窗口、仅时间到期都不会解除保护。普通手动暂停不会被额度刷新自动恢复。

**切换记录留在消息中。** API 或模型选择生效后，在聊天流加入横线和名称，说明后续消息采用的新选择。记录与配置同事务写入，重启后可读；失败或重复选择不新增记录。当前在途请求仍按原配置完成。

**降低用量日志处理开销。** 请求最近 200 条时，扫描保留有界候选，只对入选记录做完整投影，避免为全部历史创建结果对象并排序。沿用账号共享刷新和退避，不增加每会话定时器。

## 3. 没做完什么

本轮没有耗尽或充值真实订阅来验证恢复，以免消耗账号额度；恢复、隔离与竞争由真实主机状态机和 SQLite 测试验证。供应商实际返回新额度的延迟仍会影响恢复时刻，不能承诺充值后即时继续，也不能精确保留最后 1%。

性能数据只来自用量日志函数的合成输入，未测量整个 App 的长期驻留内存或所有会话场景。没有声称解决全部内存问题。

**桌面安装未完成。** 用户已明确授权并要求由 Agent 完成操作。原签名权限阻塞通过分步骤执行解决，候选包已用原固定证书签名，严格签名与内容校验均通过；随后三次后台启动验证的自动权限审核超时，命令未执行。沙箱内实际启动也失败，测试临时目录已清理。由于缺少真实启动通过的证据，旧 App 未关闭、替换或删除；不要求用户手动输入命令或重复授权。[阻塞记录](assets/2026-12-04-quota-continuation-performance/permission-blocker.json)

**整仓检查未通过。** 最终门禁 44 项中 26 项失败，保留既有迁移基线、其他模块、翻译及 Bot 文案句号差异；本轮新增代码触发的规范问题已修正。移动端完整类型检查仍有自动化、Bot 首页、钥匙串、推送四个未修改文件的既有错误，不宣称已通过完整移动端验证。这些不要求用户批准产品行为；原始错误保留供对应模块修复。

## 4. 证据

### 行为与持久化

额度恢复相关 8 个文件、64 项测试通过，覆盖未知重置时间、99% 保持暂停、旧读数/错误/live-session 拒绝、恢复后只发送一次、同账号提前充值、全局关闭时单次启用、手动取消、持久化和五次链上限。最后一次职责拆分和失败状态显示调整后再次全部通过，用时 14.305 秒。[最终命令及结果](assets/2026-12-04-quota-continuation-performance/recovery-final.txt)

模型切换的路由与历史集成 17 项通过，规范修复后追加 3 项真实 SQLite 持久化检查通过。失败、重复选择不写分隔，当前会话 handle 不变。[集成结果](assets/2026-12-04-quota-continuation-performance/model-selection-verification.json) · [最终规范检查](assets/2026-12-04-quota-continuation-performance/model-selection-gate-fixes.json)

未知 reset 的续接 tag 使用原暂停身份，派生的额度时间不进入持久身份；SQL 链计数可累积到上限。修复前失败及修复后 3 项结果均保留。[链计数证据](assets/2026-12-04-quota-continuation-performance/usage-limit-chain-validation.json)

### 界面

真实 React 组件在 220、320、600 CSS 像素宽度下验证 7 种状态、明暗共 14 张截图；包含手动选择后的交互与横向溢出检查，无资源、控制台或页面错误。模型切换另有 340/720 像素共 4 张截图。这些离屏证据证明组件显示，不代表真实付费模型调用成功。[卡片结果](assets/2026-12-04-quota-continuation-performance/quota-fixtures.json) · [资源检查](assets/2026-12-04-quota-continuation-performance/fixture-resource-diagnostics.json) · [浏览器与服务清理](assets/2026-12-04-quota-continuation-performance/fixture-cleanup.json)

![额度恢复卡片，浅色与窄宽布局](assets/2026-12-04-quota-continuation-performance/native-chat__usage__NativeChatUsageLimitRow--reserveAutomatic.light.png)

![切换来源和模型后的分隔提醒](assets/2026-12-04-quota-continuation-performance/native-chat__messages__notices__NativeChatNoticeRow--modelSelections.dark.png)

### 性能

Node 24 的独立进程基准使用合成数据；计时取三次中位数，内存单独采样，排除输入生成和预热。10 万条乱序事件取 200 条，中位耗时 353.16 ms 降至 11.99 ms，采样堆峰值增量 49.27 MiB 降至 3.64 MiB。这里不是整个 App 的 RSS，也不是逐次分配的绝对峰值。

280 组输出对比一致，3 项排序语义测试通过；后续复用类型守卫的改动另做小样本一致性检查，原测量哈希保留。[完整基准](assets/2026-12-04-quota-continuation-performance/usage-event-log-benchmark.json) · [验证与源码哈希](assets/2026-12-04-quota-continuation-performance/usage-event-log-validation.json)

### 构建与规范

最终独立源码快照的桌面、CLI、Web、Mobile Web 发布构建退出 0，用时 46.438 秒，构建前后源码哈希一致；冻结并核验 45,968 个输入文件和 7,085 个包内资源、产物文件。原固定证书签名打包用时 30.859 秒，严格签名、ARM64 架构、许可证和全部冻结文件校验通过。[构建回执](assets/2026-12-04-quota-continuation-performance/build-javascript.result.json) · [冻结清单](assets/2026-12-04-quota-continuation-performance/build-manifest.json) · [签名包校验](assets/2026-12-04-quota-continuation-performance/package-result.json)

共享工作区在构建期间有并行源码修改，另一次 CLI 编译也曾覆盖发布产物。最终复用仓内快照流程，复制当前源码并隔离输出、重定向内部依赖，补齐原有资源后重新构建；未覆盖其他会话的改动。最后核对证明候选包与这份固定快照一致，不把它表述为持续变化的工作区的最新版本。[快照记录](assets/2026-12-04-quota-continuation-performance/build-snapshot.json) · [最终交付核对](assets/2026-12-04-quota-continuation-performance/final-delivery.json)

最终门禁使用 `TAVRO_CODE_QUALITY_BASE=HEAD timeout 900 pnpm check:changed`，57.304 秒结束，桌面 Node/Web/CLI/Bot 类型检查通过；关联单测 114 过、1 个既有 Bot 文案断言失败，44 个检查中 26 个失败。没有调整基线、删除失败测试或格式化无关文件。[完整门禁](assets/2026-12-04-quota-continuation-performance/gate-final.txt) · [移动类型错误](assets/2026-12-04-quota-continuation-performance/typecheck-mobile-final.txt)

候选包版本为 `1.4.214-local.1796367744022.8e3e73da8efe`。系统已安装版本仍为 `1.4.214-local.1796355401221.8e3e73da8efe`，最后核对原 ASAR 哈希未变。较早的只读检查中本地主机 5 个会话均为 done；真正安装前仍须重新检查，未恢复任何真实任务。历次构建、打包失败与最终成功均保留。[原应用身份](assets/2026-12-04-quota-continuation-performance/installed-before.json) · [打包输出](assets/2026-12-04-quota-continuation-performance/package.txt) · [最终交付核对](assets/2026-12-04-quota-continuation-performance/final-delivery.json)

## 6. 怎么自己复核

在 macOS 仓库根使用已安装的 Node 24.22.3、pnpm 12.18.0 和本机 Chrome。以下测试使用合成账号与会话，不调用真实模型；截图脚本会在结束时关闭自己启动的浏览器和服务。

```sh
cd /Users/dragonfly/codeproject/Dravion
export PATH="$PWD/.dravion/orca-toolchain/node_modules/.bin:$PATH"
export TAVRO_BACKGROUND_LAUNCH=1
timeout 60 pnpm test src/main/native-chat/agent-session-wire/host/testing/structured-agent-session-usage-limit-queue-recovery.test.ts src/main/cc-switch/cc-switch-model-selection-history.test.ts src/main/usage/reporting/usage-event-log.test.ts --maxWorkers=2
timeout 60 node docs/reports/assets/2026-12-04-quota-continuation-performance/verify-recovery-fixtures.mjs
```

以下保留开发者复核入口，不要求用户手动执行。入口依次重建、冻结、签名、校验包内资源、使用独立配置后台启动验证，最后检查没有活跃任务再替换旧 App。只有验证成功且新 App 后台稳定运行后，才删除本次替换的旧包；有活跃任务则停止安装。构建、签名和包内容校验已分步骤实际执行，后台启动及安装段尚未通过。

并行开发时先运行同目录的 `prepare-build-snapshot.py`，使用其记录的 `snapshotRoot` 设置 `TAVRO_DELIVERY_ROOT`；内部依赖在快照目录编译，外部已安装依赖继续复用，关闭自动重装。这样避免其他会话修改源码或覆盖 `out/` 干扰交付。

```sh
cd /Users/dragonfly/codeproject/Dravion
python3 docs/reports/assets/2026-12-04-quota-continuation-performance/deliver-app.py --install
```

## 7. 参考

本轮对应[需求](../requirements.md#r97-quota-continuation-performance-20261204)、[ADR-084](../decisions.md#adr-084)、[阶段完成记录](../milestones/OT-desktop.md#quota-continuation-performance-20261204)和[来源登记](../source-provenance.md#quota-continuation-performance-20261204)。

核心代码在 `src/main/native-chat/agent-session-wire/recovery/`、`src/renderer/src/components/native-chat/usage/`、`src/main/native-chat/agent-session-wire/options/structured-agent-session-model-selection.ts` 与 `src/main/usage/reporting/usage-event-log.ts`。工作保留在 `tavro-main` 未提交修改中，没有提交或推送，其他会话已有修改保持原样。
