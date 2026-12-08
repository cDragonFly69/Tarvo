# 资料迁移源码冻结

2026-12-08：本批生产源码已冻结，没有工具受阻，可以进入协调聊天的统一构建与门禁。以下结果对应 Windows ACL 加载链修复后的最终源码；本聊天只继续整理报告和指纹，不再扩大测试或修改共享基线。

资料内容迁移在桌面 ready foundation、tavrod 初始化和离线 CLI 修改中全部 await。同步恢复与异步启动复用同一生成器决策，异步文件执行器使用 fs/promises；真实临时文件测试禁止 node:fs 的全部 Sync 导出后仍成功。根目录导入的直接同步/helper 计数均为零。

最后发现并修复了 grantDirAclAsync 调用同步 loadWindowsSecurity 的间接 realpathSync：现在使用现有 loadWindowsSecurityAsync。迁移模块 helper 从 9 降为 8；这 8 个引用全部来自同步恢复适配器及旧源只读选择，grantDirAclAsync 不再出现在 reaches 中。Windows 冷加载仍需 Node 原生模块加载及 SID 查询，未在 Windows 实机验证，不将 macOS 证据扩写为 Windows 零阻塞验收。

7 文件 62 项专项通过，最终类型感知 lint 与格式检查通过。Node/CLI 类型在 ACL 最后一行接入前已通过，ACL 改动后 62 项及 lint 已复验；最终五套类型与产品构建由协调聊天统一验证。

## 剩余原始计数

下面为 profile-migration-async-counts-final.json 的快照，baseline 是当时读到的值；协调者后续 prune 不应改写这份历史证据。SSH 行未重算 worker 归属，不能当作新增主线程违规。

| 文件                                  | direct / 当时上限 | helper / 当时上限 | 当前边界                                         |
| ------------------------------------- | ----------------: | ----------------: | ------------------------------------------------ |
| profile-index-store                   |           11 / 11 |           20 / 21 | 身份索引仍同步；资料内容复制已经异步。           |
| profile-state-active-location         |             2 / 2 |             2 / 0 | 只读索引与旧源选择，不再复制。                   |
| profile-state-recovery-command        |             6 / 6 |           40 / 36 | 显式离线恢复或恢复 preflight，持维护所有权。     |
| profile-state-startup-recovery-dialog |             1 / 1 |             4 / 3 | ready 失败后的单次恢复时间展示，不是 pre-ready。 |
| profile-state-legacy-path-migration   |             5 / 0 |             8 / 0 | 同步适配器留在受扫描原模块，异步复制不调用它。   |
| profile-state-migration-steps         |             0 / 0 |             0 / 0 | 共用迁移决策，无 I/O。                           |
| profile-legacy-state-import           |             0 / 5 |             0 / 3 | 根资料和恢复文件全异步导入。                     |
| serve-profile-ssh-targets             |             1 / 0 |             6 / 0 | 既有 serve-selection worker 的原始计数。         |

## 可直接读取的证据

完整结果保存在 [62 项专项](profile-migration-async-acl-tests.txt)、[最终计数](profile-migration-async-counts-final.json)、[类型感知 lint](profile-migration-async-acl-lint.txt)、[格式检查](profile-migration-async-format-final.txt)。源码快照及依赖指纹在 [冻结清单](profile-migration-async-freeze.json)，主报告在 [知识兼容报告](../../2026-12-08-rust-knowledge-compatibility.md)。

本批没有修改 baseline、worker 配置、共享入口或里程碑，也没有运行全仓 gate、启动桌面应用或使用真实用户资料。仍需协调者对上述具体同步恢复/只读边界复核，不应给 ready 后复制增加额度。
