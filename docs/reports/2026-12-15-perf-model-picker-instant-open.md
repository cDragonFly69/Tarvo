# R97 模型选择器秒开优化

2026-12-15，桌面原生聊天输入区。

## 1. 一句话结论

有历史快照时，选择器第一次渲染就有目标来源的模型。过期重开的首帧中位数从 134.9 毫秒降至 3.4 毫秒。进程重启首次打开仍需 28.7 毫秒，未达到每次都低于 16 毫秒的目标。

## 2. 做完了什么

**切换时保留已知列表。** 过去渲染层 60 秒后把快照当作不存在，切换时重新置为加载中。主进程缓存只有 5 分钟，重启即丢失。两层都过期时，空列表一直等到 HTTP 和 Rust 解析完成。现在过期只触发后台校验，首次没有历史记录才等待。

**按实际配置隔离。** 主机按客户端、来源 ID、完整配置和目录用途生成的 SHA-256 指纹匹配快照。原子文件只保留指纹、时间、模型 ID、名称与推理能力，限制 32 份、16 MiB，读取时检查字段。跨 CLI 共用同一个供应商仍各自校验配置，账号鉴权沿用 BUG-023 的判定。

**减少重复请求。** 列表读取与磁盘恢复并行。输入区挂载后等空闲再预热当前 API，手动打开会直接复用请求。供应商列表、模型选择、思考等级和兼容性检查分别按来源共享在途结果。5 分钟内直接使用，失败退避 30 秒，手动刷新可重试，空响应或错误保留可用列表。

**保留原生账号边界。** Codex 和 Claude 继续读取主机按账号目录保存的观察结果。Antigravity 使用原有主机持久目录，首次先读无需等待探测的结果，再后台校验，切换期间按账号取回内存列表。过期 API 样本的 Rust 解析中位数只有 0.23 毫秒，已使用常驻进程，因此未改 Rust。

## 3. 验证边界

完全没有快照且未预热时，仍需等待供应商。冷开中位数本轮增加 14.6 毫秒，三轮不足以判断冷启动性能变化。重启样本同步拿到模型，首次 React 挂载仍超过 16 毫秒。用户无需配置缓存。

测试使用独立 Electron 窗口、临时数据库和本机 HTTP 服务，未使用个人凭据。没有对真实 Google 登录、远端主机、CLI 登录探测或安装包做实测。两组账号数据由固定输入提供，只验证列表切换。按任务范围未打包、安装或推送。

## 4. 证据

[改前样本](assets/2026-12-15-perf-model-picker-instant-open/before.json)和[改后样本](assets/2026-12-15-perf-model-picker-instant-open/after.json)各有三轮。下表为毫秒中位数，首帧指从切换到首次在 requestAnimationFrame 中读到目标行，包含 React 渲染，不含显示器合成。模型请求次数按每次打开统计，过期后的后台请求也计入。

| 场景             | 改前首帧 | 改后首帧 | 改前 IPC / HTTP | 改后 IPC / HTTP |
| ---------------- | -------: | -------: | --------------: | --------------: |
| 无历史冷开       |    162.4 |    177.0 |           1 / 1 |           1 / 1 |
| 温缓存二次打开   |      9.1 |      9.8 |           1 / 0 |           0 / 0 |
| 首次选新供应商   |    134.9 |    133.5 |           1 / 1 |           1 / 1 |
| 切回已知供应商   |      6.0 |      1.7 |           1 / 0 |           0 / 0 |
| 账号一           |      3.4 |      1.5 |           0 / 0 |           0 / 0 |
| 账号二           |      2.4 |      2.5 |           0 / 0 |           0 / 0 |
| 61 秒后切回      |     13.1 |      3.7 |           1 / 0 |           0 / 0 |
| 切换到过期供应商 |    132.0 |      3.9 |           1 / 1 |           1 / 1 |
| 再开过期来源     |    134.9 |      3.4 |           1 / 1 |           1 / 1 |
| 输入就绪预热后   |      3.3 |      2.9 |           1 / 0 |           0 / 0 |
| 重启后首次打开   |    162.8 |     28.7 |           1 / 1 |           0 / 0 |

**耗时归因。** 基准在供应商列表就绪后开始计时。首次读取列表另耗 30.29 / 47.77 毫秒，含 SQLite 线程启动。旧版过期重开模型 IPC 128.0 毫秒，主进程 127.66 毫秒，其中读取来源 3.56 毫秒、HTTP 123.49 毫秒、Rust 0.23 毫秒。各段独立取中位数。

新版同场景 HTTP 仍耗 122.54 毫秒，列表在同步提交时就已出现。重启后首次提交的中位数为 24.8 毫秒。预热场景两版在点击前均发一次 HTTP。基准复用真实选择器、供应商钩子、preload、IPC、目录服务、SQLite 线程和 Rust 解析，通过测试宿主替换外围账号服务与 HTTP 目的地。

**检查。** Web、Node 类型检查通过，21 个代码文件格式及 lint 通过。模型选择相关 Vitest 共 29 个文件、123 项通过。新增覆盖配置隔离、落盘过滤、单次并发请求、失败保留和相同数据引用稳定，详见[阶段记录](../milestones/OT-desktop.md#picker-instant-20261215)。

**仓库级门禁未通过。** `pnpm check:changed --base=HEAD --maxWorkers=2` 通过 26/42 项，关联单测和改动代码质量通过。16 项失败涉及主进程阻塞调用、React 编译、导入边界和本地化等，输出未指向本次改动的文件。完整项目名见阶段记录，未改动无关基线。

## 6. 怎么自己复核

使用 Node 24、pnpm 12.18.0、已安装的工作区依赖和 Electron 运行时。从仓库根执行下列命令。脚本使用隐藏的 960 × 640 窗口、8 个合成模型、120 毫秒服务延迟，退出时关闭进程并清除临时配置。

```sh
export TAVRO_BACKGROUND_LAUNCH=1
node config/scripts/workspace-package-build/build-workspace-packages.mjs
node config/scripts/native-build/build-rust-runtime.mjs
export TAVRO_RUST_RUNTIME_PATH="$PWD/native/tavro-rust/.build/darwin-arm64/tavro-rust"
timeout 900 node config/scripts/performance/model-picker/run-model-picker.mjs /tmp/picker-after.json
```

在本机 macOS arm64 对照原提交时，可在仓库内临时目录复用依赖，单独导出历史源码。以下命令在子 shell 内运行，结束后临时目录可移至系统临时区。

```sh
base=$(mktemp -d "$PWD/.picker-base-XXXXXX")
git archive -o "$base/src.tar" e992b8b50 src
tar -xf "$base/src.tar" -C "$base"
ln -s "$PWD/resources" "$base/resources"
mkdir -p "$base/config/scripts/performance"
cp -R config/scripts/performance/model-picker "$base/config/scripts/performance/"
(
  cd "$base" || exit 1
  PICKER_BASELINE=1 timeout 900 node config/scripts/performance/model-picker/run-model-picker.mjs /tmp/picker-before.json
)
mv "$base" "$TMPDIR/"
```

## 7. 参考

本轮沿用 [R97 聊天模型选择](../requirements.md)与 [ADR-073](../decisions.md) 的来源边界。主要实现是[主机快照](../../src/main/cc-switch/provider-model-snapshots.ts)、[渲染层缓存](../../src/renderer/src/hooks/provider-model-catalog-store.ts)和[隐藏窗口基准](../../config/scripts/performance/model-picker/run-model-picker.mjs)。未引入外部源码。
