# 来源与依赖

本 crate 于 2026-12-07 从本机 Tavro 只读工作树迁移。参考仓库 HEAD 为 `972794430564d141f0a714001d9f06db35613d0b`；下列 SHA-256 对应实际读取的工作树文件，避免把已有未提交改动误记为该提交内容。原仓库没有写入。

## 迁移源

知识卡片 codec 与旧库导入源文件声明来自 Dravion Apache-2.0 实现，本 crate 附带原仓库 Apache-2.0 `LICENSE`。原仓库 `NOTICE` 同时声明 Orca 的 MIT 归属与 Lovecast Inc. 版权，本 crate `NOTICE` 保留该声明。

原 `NOTICE` 所指的 `LICENSE.orca` 未出现在本机工作树或可读 Git 路径历史中，记录的历史基线也不是当前本地可读取的 tree。这里没有把重构的许可证文本冒充原件；该材料缺口需在正式分发前补齐。

| 原文件                                                        | SHA-256                                                            |
| ------------------------------------------------------------- | ------------------------------------------------------------------ |
| `src/main/tavro-tools/knowledge/knowledge-card.ts`            | `d3f36f40edfc69cce131ddd807743bcf542ea8728daa6aacfe0a9fcaff59eb81` |
| `src/main/tavro-tools/knowledge/knowledge-store.ts`           | `571d421d17e650b08d80f3f58d661739eecf8fc8b5a4503f055423ce64a2d480` |
| `src/main/tavro-tools/knowledge/knowledge-query.ts`           | `e40f3e864719f28474f0668d1cdd47953c53259a0e877e090707154e557372d4` |
| `src/main/tavro-tools/knowledge/legacy-knowledge-import.ts`   | `46da895aec98d8b1c9f7840b48175f22c55f40dafae3e761a3a3a2024c92ba30` |
| `src/shared/observability/redactor.ts`                        | `494880c02aed99936f1db08f88a3143cbfcda05652edf6013b35312792668a26` |
| `src/shared/observability/credential-assignment-redaction.ts` | `bd1d893a6c7a6bac146e514971a28b293b166711a6be35fabd2fc5cf66a5c3a2` |

其他行为参考包括 `knowledge-contract.ts`、`tavro-tool-db.ts`、`tavro-tool-files.ts`、document-preview 文件边界实现、cross-platform-path 路径比较规则，以及现有 legacy import/redactor 测试。未迁移旧目录自动发现入口。

## 直接依赖

依赖通过 Cargo 引用，没有复制外部 crate 源码。具体解析版本由父工作区 Cargo.lock 锁定。

| 依赖                   | 用途                                                 |
| ---------------------- | ---------------------------------------------------- |
| serde 1 / serde_json 1 | 严格契约、camelCase、对象顺序与原始 UTF-16 JSON 摘要 |
| rusqlite 0.37，bundled | SQLite 事务、CAS 与原有表格式                        |
| sha2 0.10              | 原正文和来源的 SHA-256                               |
| thiserror 2            | 明确错误及回滚失败信息                               |
| chrono 0.4             | ISO 日期校验、UTC 毫秒与旧秒时间戳                   |
| uuid 1，v4             | 新卡来源和修订 ID                                    |
| regex 1                | 原有凭据识别与 YAML 头语法                           |
| serde_yaml 0.9         | YAML 类型解析及重复键拒绝；deprecated，替换未验证    |
| yaml-rust2 0.10        | 解析前扫描并拒绝 YAML 别名                           |
| same-file 1            | 跨平台已打开文件身份核验                             |
| libc 0.2，仅 Unix      | O_NOFOLLOW 与 O_NONBLOCK                             |
| tempfile 3，仅测试     | 隔离合成数据，避免真实用户状态                       |

对 SHA-256、revision CAS、存储格式和失败行为的修改需要重新运行真实 SQLite 不变量测试，并进行父工作区的新旧实现对照。

2026-12-07 的路径边界修复移除了本 crate 的 Unicode 归一化依赖：授权范围使用实际 canonical 路径、逐级符号链接检查与文件身份，不把外观等价的目录名当成同一目录。Windows/Linux 实机证据仍未取得。

2026-12-08 的读取快照修复复用本 crate 的搜索事务和 `finish_transaction`，不新增存储或依赖。并发回归复用 `store/search_cache_tests.rs` 的真实 SQLite authorizer 定位方法。`config/scripts/runtime-verification/rust-knowledge/verify-knowledge-compatibility.mjs` 延续 RUST-02 的 `compare-knowledge.mjs` 对照流程，从本仓库 Git `972794430564d141f0a714001d9f06db35613d0b` 提取旧生产实现；12 份实际参与打包的源码及 SHA-256 随 [本轮报告](../../../../docs/reports/2026-12-08-knowledge-snapshot-compatibility.md) 保存。没有复制新的外部项目源码。

2026-12-08 的 YAML 标量修复在 `src/yaml_header.rs` 复用已安装的 `yaml` 2.9.1 core schema 正则规则，来源为 `dist/schema/core/{int,float,bool}.js` 与 `dist/schema/common/null.js`。该包使用 ISC 许可，完整版权与许可保存在 `LICENSE.yaml`；原文件、版本和 SHA-256 保存在 [知识兼容证据](../../../../docs/reports/assets/2026-12-08-rust-knowledge-compatibility/yaml-scalar-source.json)。scanner 和 serde_yaml 继续负责结构、重复键与非法语法校验，不另建 YAML 解析器。

上文所述的 Orca 许可证缺口在 2026-12-08 补齐：仓库根 `LICENSE.orca` 来自上游固定提交 `dc171e6797e40e66eca047dc355ec43eefae716c`，Git blob 为 `fbf46fc17dacb1f65e03e2b6290eb53ba94b149d`；恢复过程见 [知识兼容报告](../../../../docs/reports/2026-12-08-rust-knowledge-compatibility.md)。

2026-12-09 的 JSON 标签兼容在 `src/yaml_json_tags.rs` 继续复用 `yaml` 2.9.1（ISC）日期词法与解析规则，核对上游 `v2.9.1/src/schema/yaml-1.1/timestamp.ts` 和本机安装包 `dist/schema/yaml-1.1/{timestamp,binary}.js`；原文、许可证与 SHA-256 保存在[本轮来源证据](../../../../docs/reports/assets/2026-12-09-rust-knowledge-tag-json/source-provenance.json)。日期计算复用已有 chrono，保留 Date.UTC 的字段溢出、0–99 年调整、毫秒截断及旧时区规则。二进制 JSON 形状和宽容 base64 行为通过项目 Node `v24.22.3` 的 Buffer 实测固定，没有复制 Node C++ 实现或增加依赖。

结构、重复键与语法校验仍由原 YAML scanner/serde_yaml 承担。归一化阶段为已识别的标签创建与原始标签不冲突的临时标识，只在允许 JSON 值的字段中转换；原始扩展字段和修订 before 文本保留。源码来源、完整旧新读写结果与仍拒绝的边界见[交付报告](../../../../docs/reports/2026-12-09-rust-knowledge-tag-json.md)。
