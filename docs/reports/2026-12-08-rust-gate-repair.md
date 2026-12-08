# Rust 重构的整仓门禁修复

本轮继续修复阻塞 Rust 重构验收的真实失败：界面与翻译问题已完成专项，启动命令发现、网络审计和工作区文件操作已改成真实异步 I/O。三个聊天的源码已经冻结，CLI 与完整 Electron 构建通过；最终统一门禁仍在收尾，完整 Rust 迁移尚未完成。

## 做完了什么

本聊天此前已完成 Pi 历史树迁移和损坏 UTF-8 的恢复位置修复。Pi 的活动父链、最近压缩选择交给 Rust，跨进程读取保留背压与取消；历史恢复位置直接按源字节计算，避免损坏输入使后续读取错位。两项分别对应 RUST-03 的 4.1 和 4.3a。

这次继续处理先前整仓门禁失败。把过大的网络启动、侧栏、会话提示和用量组件按现有职责拆分，删除七处行数检查豁免；修复拆分遗漏的三个启动导入和两处无用 lint 声明。用量曲线计算保持原样，生图组件复用已有 Base64 编码器。

宠物心跳接入仓库已有的窗口可见性调度器，保留原来的暂停和恢复判断。真实 Chrome 无头运行验证中，隐藏、停放和销毁均停止心跳，恢复后只有一个活动定时器；四次安装对应四次回收。

生图、更新中心、子工作区合并和保护提示的文案接入现有翻译体系，动态值使用完整句子的占位符。环境检查的指南使用显式翻译键，删除无引用旧目录项，修复日语词条修复规则与通用词校验之间的冲突。品牌和技术单位保留精确豁免及理由，未增加全局忽略。

首次统一门禁仍有 6/54 项失败，分别是格式、同步文件、SQLite、路径字面量、阻塞 helper 和单测。单测根因是插件最低版本字段更名后漏掉旧 `minimumOrca` 的冲突判定；现保留旧新字段同值兼容、不同值拒绝。原失败见 [first-gate.txt](assets/2026-12-08-rust-gate-repair/first-gate.txt)，没有覆盖为成功日志。

运行期阻塞的根因在真实调用链。WorkBuddy／Doubao 与 Codex 命令发现改用已有异步文件和命令解析器，沿 ACP、账号登录、生图及元数据入口传播等待；登录准备结束后再次核对取消。WSL 同步和异步发现共用原 native 优先、Windows-only 拒绝和有界缓存规则，避免引入第二套平台语义。

Claude 配置审计保留单文件句柄、普通文件与大小边界，临时配置异步生成并等待清理；全局配置路径保留原兼容顺序。工作区 YAML、hooks 与 issue-command 采用真实异步读取，按路径复用已有串行队列保护读写与清除；LRU 缓存正在读取的 Promise，失败后移除。云会话组织切换使用 writer 已读到的索引，取消一次重复同步读取。

环境恢复日志和缓存复用现有 `stageCredentialFile`，保留原事务锁、持久写入及 Windows 私有文件要求。该专项最初在沙箱中因 `ps` 不能确认测试进程身份而提前失败；扩大权限执行曾因自动审批超时而未运行。随后同一命令获批，2 文件／20 项全部通过，真实锁、并发所有权、部分写入失败和重启恢复得到验证；未绕过进程身份检查或修改实际系统设置。

独立只读审查确认锁一直覆盖异步发布和清理。Windows 缺少私有 ACL 保护时在发布前失败；发布后目录 fsync 失败仍可能出现“文件已写入但操作报错”，调用方不能把错误当作没有写入。不遵守原锁的外部进程仍存在既有竞争窗口，本轮不声称提供原子 CAS 或消除该旧边界。

SQLite 和 Codex 配置由主线聊天完成，分别有 [SQLite 隔离报告](2026-12-08-sqlite-off-main.md)与 [Codex 配置隔离报告](2026-12-08-codex-config-off-main.md)。两批复用既有 worker、事务与配置权威，故障路径保留显式错误；它们的专项通过不等于整个 Rust 重构完成。

后续统一检查缩小到 5/54 项失败，原日志见 [整合检查](assets/2026-12-08-rust-gate-repair/integrated-gate-sandbox.txt)。五套类型工程、全部主线程阻塞检查、导入边界和本地化通过；剩余是证据格式、lint、测试时钟、改动代码质量和受沙箱限制的单测。该轮单测还触发 60 秒上限，不能视为完整测试已经跑完。

WorkBuddy 的元数据读取已用逐层对象检查替换类型断言，16 组旧新输出、6 个临时配置边界和 5 个 guest／取消边界复验通过。Antigravity 的两项原测试改为固定统计时间，只有日志过滤使用的宿主时钟被临时固定并在 finally 恢复；真实 worker、SQLite 和定时器仍运行。两项复验不重复累计到原 23 项，源码指纹和证据入口见[时钟修复汇总](assets/2026-12-08-rust-gate-repair/integrated-clock-followup.json)。

生成插件包的三条类型 lint 诊断来自二次扫描没有继承根配置的既有排除范围。知识聊天已让二次扫描复用这条精确规则，并验证手写源码中的同类错误仍被检出；第三方 Zod 及生成包保留原内容。资料迁移的类型断言和证据文件格式也已定向修复，详见[知识兼容报告](2026-12-08-rust-knowledge-compatibility.md)。

启动网络设置是具体的一次性例外：读取必须先于 Electron ready 前的网络开关，运行期保存已异步。四处 descriptor 调用仅接受至多 64 KiB 的普通文件，按[独立审查](assets/2026-12-08-rust-knowledge-compatibility/pre-ready-io-review.md)登记到基线；该上限约束读取字节数，不保证磁盘等待时间有界。

启动路径、HTTP/1 选择和专用恢复同步适配的其他例外逐项记录于[集成边界审查](assets/2026-12-08-rust-gate-repair/startup-boundary-review.md)。相对主线释放后的两份基线，本轮删除 fs 24、helper 118 的旧额度，同时经审查保留启动／恢复 fs 38、helper 34；[逐行变化](assets/2026-12-08-rust-gate-repair/baseline-adjustments.json)分别列出，不宣称全部只减不增。SQL、同步子进程和检查器规则没有放宽。

## 没做完什么

资料迁移已冻结，ready 后复制使用真正异步执行器，Windows ACL 也使用异步加载器；其 62 项专项通过。root 的 WSL helper 为 7（原上限 8）、云会话 owner 为 19（原上限 21），运行期新增诊断已经消除。最后修复后重新执行 CLI、完整 Electron 构建以及 CLI 1,693 个闭包文件／5 条实际命令，全部通过；本次构建期间源码和基线均无漂移，见[最终构建记录](assets/2026-12-08-rust-gate-repair/build-final-verification.json)。当前待统一 gate 最终结果。

完整 Rust 产品迁移仍待办：Claude 跨文件纯累计量的性能验收、其余 provider 与增量缓存、知识的全部平台和真实客户端、journal 持久化和搜索、全会话恢复，以及其余功能域。Claude 最终样本纯累计量为 37.8/38.0 ms、p95 为 38.4/73.6 ms；另一隔离样本慢约 3.3%，2.5b.2 保持未勾选。当前没有总 RSS、三平台安装包或完整桌面用户流程验收结论。

## 证据

这些证据使用合成数据。组件截图证明拆分后在固定视口和状态下可以渲染，不代表真实账号、远程连接或三平台安装包验收。运行验证的可见性变化由脚本触发，使用真实 DOM、浏览器计时器和生产心跳代码。

| 检查               | 结果与证据                                                                                                                                                                                                |
| ------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 定向格式与 lint    | [格式日志](assets/2026-12-08-rust-gate-repair/format-final.txt)、[lint 日志](assets/2026-12-08-rust-gate-repair/lint-final.txt)通过                                                                       |
| 图表与网络边界     | 60 组拆分前后完整输出一致，17 个目标校验边界通过；[运行结果](assets/2026-12-08-rust-gate-repair/behavior-results.json)                                                                                    |
| 心跳生命周期       | 10 个状态通过，4 次安装、4 次回收，浏览器错误为空；[浏览器日志](assets/2026-12-08-rust-gate-repair/behavior-chrome.txt)                                                                                   |
| 桌面翻译目录       | 28,637 处键引用和已有译文验证通过；[目录日志](assets/2026-12-08-rust-gate-repair/catalog-final-clean.txt)                                                                                                 |
| 翻译提取           | 25,246 个提取键，零默认文案漂移、零无引用键；[提取日志](assets/2026-12-08-rust-gate-repair/extraction-final.txt)                                                                                          |
| 文案覆盖与移动端   | [桌面覆盖](assets/2026-12-08-rust-gate-repair/coverage-after.txt)、[移动端目录](assets/2026-12-08-rust-gate-repair/mobile-sync.txt)通过                                                                   |
| 组件截图           | 四张图无渲染错误；[截图日志](assets/2026-12-08-rust-gate-repair/fixtures-localhost.txt)、[服务关闭记录](assets/2026-12-08-rust-gate-repair/fixtures-stop.txt)                                             |
| 异步启动与临时配置 | WorkBuddy 16 组完整旧新对照、Claude 临时配置 6 个边界、WSL/取消 5 个边界通过；[完整结果](assets/2026-12-08-rust-gate-repair/async-launch-results.json)                                                    |
| 工作区文件         | YAML 与 issue-command 的 7 项真实文件/并发不变量通过；[日志](assets/2026-12-08-rust-gate-repair/workspace-config-async.txt)                                                                               |
| 网络与平台路径     | Claude 网络审计原 5 项通过；Windows relay 原 4 项与 WSL 真实路径专项通过；[网络](assets/2026-12-08-rust-gate-repair/network-async.txt)、[WSL](assets/2026-12-08-rust-gate-repair/guest-command-async.txt) |
| 云会话并发         | 组织切换与提交 14 项、刷新 17 项通过；[提交](assets/2026-12-08-rust-gate-repair/cloud-session-relink.txt)、[刷新与 WSL](assets/2026-12-08-rust-gate-repair/guest-cloud-state.txt)                         |
| 环境安全写入       | 2 文件／20 项真实事务验证通过；[复验](assets/2026-12-08-rust-gate-repair/secure-launch-async-retry.txt)。[原沙箱失败](assets/2026-12-08-rust-gate-repair/secure-launch-async.txt)保留                     |

深色总览保留模型明细与曲线。浅色按日明细保留费用未知的语义。

![深色用量总览](assets/2026-12-08-rust-gate-repair/screenshots/stats__t3-code__T3UsageModal--costOverview.dark.png)

![浅色按日明细](assets/2026-12-08-rust-gate-repair/screenshots/stats__t3-code__T3UsageModal--geminiByDay.light.png)

初次组件截图的失败来自沙箱禁止监听本机回环端口，见[原日志](assets/2026-12-08-rust-gate-repair/fixtures.txt)。允许本地验证端口后，同一截图命令通过。心跳脚本初次缺少 Playwright 专用浏览器，见[原日志](assets/2026-12-08-rust-gate-repair/behavior.txt)；显式选用本机 Chrome 后通过，无需下载浏览器或读取日常配置。

翻译目录通过不等于所有语言已翻译完。目录日志保留各语言缺失数，缺失项沿用项目的英文回退约定。本次没有放宽缺失项检查策略。

## 用户怎么自己复核

在仓库根目录执行。需要本机 Node 24 工具链、仓库依赖和 Chrome；以下验证只打开无头浏览器，脚本结束时自动关闭它。

```sh
export PATH="$PWD/.dravion/orca-toolchain/node_modules/.bin:$PATH"
TAVRO_BACKGROUND_LAUNCH=1 TAVRO_SMOKE_BROWSER_CHANNEL=chrome timeout 60 node --input-type=module < docs/reports/assets/2026-12-08-rust-gate-repair/verify-behavior.mjs.txt
```

路径检查只认可 Git 索引中的文件。新源码尚未进入真实暂存区，因此统一门禁使用临时索引和临时对象目录记录当前待交付改动，校验前后真实索引哈希不变；不提交、推送或改变路径检查规则。门禁入口保存为可复用脚本，默认命令仍是仓库规定的增量检查。

```sh
python3 docs/reports/assets/2026-12-08-rust-gate-repair/run-candidate-gate.py.txt
```

## 参考

工作对应 [RUST-03](../milestones/RUST-03.md) 的整仓验收 1.5，以及 [RUST-REQ-012](../requirements.md#rust-full-refactor-20261208)。本轮修改清单和修改前源码见[源码路径](assets/2026-12-08-rust-gate-repair/source-paths.json)及[基线指纹](assets/2026-12-08-rust-gate-repair/baseline-sha256.json)。

此前交付分别见 [Pi 历史树报告](2026-12-08-rust-pi-history.md)和[历史恢复位置报告](2026-12-08-rust-history-byte-integrity.md)。旧报告中的失败日志保留原状，后续统一检查结果记录在本报告。
