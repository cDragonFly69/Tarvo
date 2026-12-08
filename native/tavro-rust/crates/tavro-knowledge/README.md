# Tavro Rust 知识库存储

这个 crate 迁移 Tavro 当前知识库服务的持久化与查询核心。调用方必须显式传入 SQLite 文件路径；crate 不定位真实 profile，不扫描用户目录，也不调用模型或网络服务。

## 接口

`KnowledgeStore::open(path)` 打开或创建同一套 `knowledge_cards`、`knowledge_sources`、`knowledge_revisions` 表。输入和输出使用 serde camelCase；详情中的 summary 在 JSON 中展开为原契约字段。

`KnowledgeStore::open_read_only(path)` 只打开已存在的数据库，不创建 schema 或调整权限、日志模式；SQLite 只读连接与 `query_only` 阻止写入，用于 MCP 读取。

| Rust 方法                        | 对应行为                                                |
| -------------------------------- | ------------------------------------------------------- |
| `search(&SearchInput)`           | 只检索按更新时间、ID 倒序的最近 60 条，返回全表 total   |
| `read(id)`                       | 读取正文、来源元数据和历史摘要                          |
| `save(&mut self, &SaveInput)`    | BEGIN IMMEDIATE、expectedRevision CAS、脱敏及事务内读回 |
| `source(card_id, source_id)`     | 校验卡片归属、SHA-256 后严格解码 UTF-8                  |
| `revision(card_id, revision_id)` | 返回原始 before/after Markdown                          |
| `record(id)` / `has_card(id)`    | 核实卡片记录或检查 ID 是否存在                          |
| `import_legacy(&mut self, path)` | 显式导入旧 workspace.sqlite 或 local/index.sqlite       |

`SearchInput` 的 Rust 字段为 `query`、`card_type`；`SaveInput` 为 `id`、`expected_revision`、`title`、`body`。搜索不允许 memory 类型。未知字段、显式 null、不安全整数或超限输入返回错误。

```rust
use tavro_knowledge::{KnowledgeStore, SaveInput, SearchInput};

# fn example(path: &std::path::Path) -> tavro_knowledge::Result<()> {
let mut store = KnowledgeStore::open(path)?;
let card = store.save(&SaveInput {
    id: "kc_example".into(), expected_revision: 0,
    title: "示例".into(), body: "内容".into(),
})?;
assert_eq!(card.summary.revision, 1);
let found = store.search(&SearchInput { query: "内容".into(), card_type: None })?;
assert_eq!(found.total, 1);
# Ok(())
# }
```

## 保留的行为

导入保留原 Markdown、SHA-256、来源字节、时间和修订；所有卡片与索引身份必须一致。新建卡片保存原始来源，后续编辑继续引用该来源。未改变正文和标题的保存不增加修订，但仍验证 CAS。保存或导入中的错误会回滚；业务错误与显式回滚同时失败时保留两个错误。

查询保留 AND 分词、去重、标题 8 / 标签 4 / 正文 1 的权重、项目命中、稳定排序及最近 60 条窗口。连接内缓存已解析的候选与 total；每次查询检查 `data_version`，其他连接提交或本连接写入/导入后失效。刷新在同一读事务中完成，失败不返回旧结果，不需要另一份持久索引或后台同步。

详情的正文、来源元数据和修订历史也使用同一读事务；来源正文与卡片归属检查共用快照。其他连接在查询之间提交时，本次请求保持原版本，下次请求看到新提交；失败显式回滚。保存仍在原 `BEGIN IMMEDIATE` 事务中读取回执，不嵌套事务。

YAML 保留未知顶层字段原文，拒绝别名和重复键。正文按原实现去掉最多一个首尾换行；BOM、CRLF、UTF-16 长度校验与摘要截断均有兼容处理。`Utf16Snippet` 对普通文本使用标准 JSON 字符串编码，对截断产生的孤立 surrogate 使用 RawValue；RPC 应直接序列化结果或使用 `to_raw_value`，不能先转换为 `serde_json::Value`。

数据库与旁路日志文件拒绝符号链接，Unix 新目录和数据库采用 0700/0600。数据库使用 WAL、FULL synchronous、foreign_keys 与 trusted_schema=OFF。旧文件读取核验授权路径、真实文件身份、字节上限及读取前后版本；macOS 目录别名先规范化后交给 SQLite NOFOLLOW。

## 明确范围与兼容边界

原服务启动时的 RelayNative/Dravion 自动候选扫描没有接入 `open`，只能显式导入调用方选定的文件。UI、IPC 注册、文件选择器和调度由外层适配器负责。这个 crate 是知识核心，不代表整个桌面应用迁移完成。

尚未穷尽的边界包括 YAML 自定义标签和特殊数值、JSON 输入中的孤立 UTF-16 surrogate、personalMemory 任意数值的 JavaScript 格式细节，以及 Windows 文件变更时间语义。Rust 输入字符串要求有效 Unicode；摘要输出的 JS 截断结果已有专门兼容。Windows 使用文件身份和修改时间，ctime 的纳秒检查目前仅在 Unix 执行。未在 Windows/Linux 实机运行验证。

`serde_yaml 0.9` 已标为 deprecated。当前保留它的类型解析和重复键检查，另用 yaml-rust2 scanner 在解析前拒绝 aliases；这两步没有独立数据权威。已检查 yaml-rust2 loader 自带重复键错误，但改为单 parser 仍需要覆盖标量和 tag 的等价性，不能直接视为可互换。依赖和来源见 [SOURCE_PROVENANCE.md](SOURCE_PROVENANCE.md)。

## 验证

2026-12-07 本轮在 macOS 以临时 SQLite 数据执行 16 项知识测试，全部通过：持久化/CAS/回滚、来源完整性、最近窗口与缓存失效、只读连接、YAML round-trip、UTF-16 JSON、两种旧库、Unicode 路径与脱敏。未读取真实用户数据库。

```sh
timeout 60 cargo test -p tavro-knowledge --offline -- --test-threads=2
```

父工作区的跨语言对照、统一格式化、clippy、构建与 MCP 运行也已通过，详见[验证记录](../../docs/reports/assets/2026-12-07-knowledge-mcp-memory/verification.json)与[交付报告](../../docs/reports/2026-12-07-knowledge-mcp-memory.md)。
