# Antigravity 额度刷新优化

日期：2026-12-03。范围：R97 官方 Antigravity 额度刷新、既有优化收尾与本机 macOS App 构建。

## 1. 当前结论

重复刷新已复用通过验证的官方 CLI 版本，避免每轮重复启动版本探测。CLI 更新或降级后必须重新验证，版本验证过程中发生替换会明确拒绝继续查询。真实额度读取已成功，新版 App 已后台构建并通过签名与包内代码核验，尚未安装；整仓门禁仍存在既有失败。

## 2. 完成的改动

额度查询继续使用原来的官方 `/usage` 链路。版本缓存按执行器和可执行文件身份隔离，只缓存成功验证；身份包含设备、inode、文件大小、修改时间、变更时间与权限。文件读取改为异步，移除了注入执行器时跳过缓存的特殊路径和吞掉文件错误的分支。

验证前后的文件身份必须一致。旧版、截断输出、取消及账号切换继续沿用既有失败处理，不缓存额度，也不改变账号权限。此次没有新增外部源码；复用了项目已有异步文件身份与进程执行模式。

## 3. 验证范围与限制

第一次新增回归因样本缺少额度窗口字段失败，补全真实响应所需字段后通过，原始失败记录保留。首次沙箱调用受执行环境限制退出 1；随后在正常执行环境中，两次官方额度查询均成功，耗时分别 9386 ms、8477 ms，仅执行一次 57 ms 的版本探测。

此次可确定的收益是每次重复刷新省掉版本探测。两次 `/usage` 本身分别耗时 9321 ms、8476 ms，约 0.9 秒的差异包含官方调用波动，不能归功于缓存，也不能声称主要等待已消除。

共享工作区的最终 `check:changed --base=HEAD --timeout=1` 在 53.5 秒内完成，42 项检查中 24 项失败；关联单测通过。失败包括既有更新器的三个类型错误、旧路径规则基线、其他用量页代码及本地化。完整输出中没有定位到本次两个源码文件的错误；目标文件及验证脚本 lint 与 diff 检查独立通过，未改无关基线，也未宣称整仓全绿。提交钩子首次发现验证脚本的字符串拼接风格问题，已修正并重新执行门禁，没有跳过钩子。

## 4. 证据

Node 24.22.3、pnpm 12.18.0，60 秒硬超时下，两个测试文件共 11 项通过。新增回归保护 CLI 降级与验证中替换的安全边界，现有测试覆盖取消、截断版本、启动环境与账号切换。

- [定向测试结果](assets/2026-12-03-antigravity-quota-refresh/targeted-tests.json)
- [测试输出](assets/2026-12-03-antigravity-quota-refresh/targeted-tests.txt)
- [首轮失败记录](assets/2026-12-03-antigravity-quota-refresh/targeted-tests-initial.txt)
- [实际 CLI 缓存验证脚本](assets/2026-12-03-antigravity-quota-refresh/verify-cli-cache.mts)
- [实际 CLI 结果](assets/2026-12-03-antigravity-quota-refresh/cli-cache.json)
- [整仓增量门禁回执](assets/2026-12-03-antigravity-quota-refresh/gate.json)及[完整输出](assets/2026-12-03-antigravity-quota-refresh/gate.txt)
- [最终门禁回执](assets/2026-12-03-antigravity-quota-refresh/gate-final.json)及[完整输出](assets/2026-12-03-antigravity-quota-refresh/gate-final.txt)

代码提交为 `051ee1f457705fbf285ebd02d50ce2923559d5f0`。JavaScript 发布构建、Electron runtime 检查及 arm64 打包均成功；首次沙箱打包无法读取签名身份，使用本机已有固定签名身份重新打包后成功。深度严格签名验证通过，包内主程序与本次构建输出 SHA-256 一致，且包含版本验证中替换的拒绝逻辑。

本机产物为 `/Users/dragonfly/codeproject/Dravion/.dravion/antigravity-quota-refresh/package/mac-arm64/Tavro.app`，版本 `1.4.214-local.1796303603318.051ee1f45770`，ASAR SHA-256 为 `0c024ba13eed0ccf8b29264fa33a60391523eed5937dcad359903a4a30069337`。此次没有启动、安装或替换用户正在使用的 App；构建和验签不等同于新版界面运行验证。

- [构建回执与源码指纹](assets/2026-12-03-antigravity-quota-refresh/build-result.json)及[首次打包失败](assets/2026-12-03-antigravity-quota-refresh/build-initial.json)
- [签名验证](assets/2026-12-03-antigravity-quota-refresh/signature.txt)及[签名详情](assets/2026-12-03-antigravity-quota-refresh/signature-details.txt)
- [包内代码核验](assets/2026-12-03-antigravity-quota-refresh/packaged-code.json)

## 5. 自行复核

在仓库根目录使用 Node 24 与 pnpm 12.18.0 执行定向验证。真实 CLI 验证需当前机器已登录的官方 `agy`，脚本只保存状态、命令参数及耗时，不保存账号、额度正文或凭据。

```sh
TAVRO_BACKGROUND_LAUNCH=1 timeout 60 pnpm test src/main/rate-limits/providers/antigravity/antigravity-usage-fetcher.test.ts src/main/rate-limits/service/service-antigravity-account-race.test.ts --maxWorkers=2
TAVRO_BACKGROUND_LAUNCH=1 timeout 90 node --import tsx docs/reports/assets/2026-12-03-antigravity-quota-refresh/verify-cli-cache.mts /absolute/path/to/agy /tmp/antigravity-cli-cache.json
```

## 6. 需求与交付记录

本次只提交额度刷新优化及对应文档、证据，其他会话的用量页改动保持原状。后台 App 按当前共享工作目录构建，包含构建时存在的其他未提交改动；回执记录了 64 项源码指纹，构建前后稳定。完整构建日志位于本机 `.dravion/antigravity-quota-refresh/`，随构建目录清理；关键退出码、耗时、指纹及验签结果已保存在上述仓内证据中。

[R97 需求](../requirements.md#r97-antigravity-quota-refresh-20261203) · [OT 阶段记录](../milestones/OT-desktop.md#antigravity-quota-refresh-20261203)
