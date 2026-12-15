# Tavro 长聊天与空闲会话内存优化

已修复工具输出反复更新时旧内容持续驻留的问题，也让一个卡住的会话不再妨碍其他空闲进程退出。

## 现场与修复

12 月 15 日 20:10 和 20:34（北京时间）只读采样已安装的 Tavro。系统内存占用（footprint）分别为 5.12 和 5.16 GiB，受管智能体进程占 3.00 和 3.03 GiB，应用占 2.11 和 2.12 GiB。采样期间有活跃任务，无法从这些数字推算可释放总量。

聊天列表的最新版本通过历史操作链引用了每次旧输出，消息数量不变也会增长。现在消息来源和内容块复用同一套不可变树，只复制改写路径。仍有调用方使用的旧快照可以按原顺序读取。

主进程原先等所有会话扫描完成才允许下一轮。改为每个会话独立防止重复扫描。保持用户设置的超时、永不停止、工作检查和停止前确认，不强制结束阻塞或忙碌的进程。

## 实测

基线为 `e992b8b50`，在 macOS arm64、Node 24.24.0 下各测三轮。下表为中位数，见[逐轮采样和输出摘要](assets/2026-12-15-runtime-memory-footprint/measurements.json)。

| 测量项                                      |     修改前 |     修改后 |
| ------------------------------------------- | ---------: | ---------: |
| 改写 500 次后回收仍保留的堆增量             |  16.00 MiB |   0.21 MiB |
| 改写 2,000 次后回收仍保留的堆增量           |  63.39 MiB |   0.18 MiB |
| 改写 2,000 次后测试进程 RSS                 | 194.48 MiB | 151.36 MiB |
| 一路阻塞时到期扫描后的子进程数              |          6 |          2 |
| 同一时刻六个测试子进程中仍存活者的 RSS 合计 | 273.67 MiB |  91.31 MiB |

聊天基准每轮使用独立进程，预热 100 次。调用生产渲染投影函数，固定两条消息，反复替换同一条 32 KiB 工具输出，每 500 次跨事件循环后强制回收。每次输出都与输入匹配，六轮摘要相同。

进程基准调用生产扫描器，用可控时钟和六个本地 Node 子进程模拟一个等待、一个忙碌、四个空闲的会话。解除阻塞再扫描后，两版均只留下忙碌进程，最后全部退出。会话宿主回归在旧版复现失败，修复后能重新打开原记录。

两项实验衡量不同资源，不能相加。未调用付费模型、打包或替换已安装应用，未测新版完整桌面进程树降幅，也未实测其他平台及远程设备。

## 复核

使用 Node 24、pnpm 12.18.0 和已安装的工作区依赖。在仓库根目录运行以下命令。复测基线时让相同的两个脚本加载基线源码即可。

```sh
export TAVRO_BACKGROUND_LAUNCH=1
node config/scripts/workspace-package-build/build-workspace-packages.mjs
timeout 60 node --expose-gc --import tsx config/scripts/performance/native-chat/tool-revision-memory-benchmark.mjs
timeout 60 node --import tsx config/scripts/performance/native-chat/idle-sweep-memory-benchmark.mjs
```

主进程和渲染端类型检查通过，6 个文件的 20 项针对性测试通过。另做 1,024 次追加和 2,048 次改写，重置后核对 48 个延迟读取快照的长度、顺序和对象身份，全部一致。

`timeout 900 pnpm check:changed --base=HEAD` 在提交前通过 19/31 项，包含格式、lint、四个类型检查项目和受影响的单元测试。12 项失败涉及阻塞调用、焦点读取、布局写入、路径、定时器、本地化和导入边界。报错所列文件均在本次改动之外，未修改检查基线。提交后复核可用 `--base=e992b8b50`。

实现见[增量折叠](../../src/shared/native-chat/tools/native-chat-tool-fold-incremental.ts)、[空闲回收](../../src/main/native-chat/agent-session-wire/termination/structured-agent-session-idle-sweep.ts)和 [R97 完成记录](../milestones/OT-desktop.md#runtime-memory-20261215)。
