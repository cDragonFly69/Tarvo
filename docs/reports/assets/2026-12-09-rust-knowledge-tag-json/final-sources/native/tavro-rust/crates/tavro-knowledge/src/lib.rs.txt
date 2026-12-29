//! Explicit-path SQLite knowledge storage; no profile discovery or background access.

mod card;
mod contract;
mod file_access;
mod legacy;
mod query;
mod redaction;
mod store;
mod yaml_header;
mod yaml_json_tags;

pub use card::{content_sha256, parse_knowledge_card, render_knowledge_card};
pub use contract::*;
pub use file_access::read_tool_file as read_scoped_file;
pub use store::KnowledgeStore;

pub type Result<T> = std::result::Result<T, KnowledgeError>;

#[derive(Debug, thiserror::Error)]
pub enum KnowledgeError {
    #[error("{0}")]
    Validation(String),
    #[error("找不到知识卡片。")]
    NotFound,
    #[error("知识卡片已被修改，请重新读取。")]
    RevisionConflict,
    #[error("知识正文、身份或修订与索引不一致。")]
    CorruptCard,
    #[error("知识原始来源缺失。")]
    MissingSource,
    #[error("知识原始来源身份不一致。")]
    SourceIdentity,
    #[error("知识原始来源与 SHA-256 不一致。")]
    SourceChecksum,
    #[error("知识原始来源 ID 与已有记录冲突。")]
    SourceConflict,
    #[error("该来源不属于这张卡片。")]
    UnauthorizedSource,
    #[error("找不到知识修订。")]
    MissingRevision,
    #[error("SQLite 操作失败：{0}")]
    Sqlite(#[from] rusqlite::Error),
    #[error("文件操作失败：{0}")]
    Io(#[from] std::io::Error),
    #[error("JSON 数据无效：{0}")]
    Json(#[from] serde_json::Error),
    #[error("YAML 数据无效：{0}")]
    Yaml(#[from] serde_yaml::Error),
    #[error("正文不是有效 UTF-8：{0}")]
    Utf8(#[from] std::string::FromUtf8Error),
    #[error("事务失败：{original}；回滚也失败：{rollback}")]
    Rollback {
        original: Box<KnowledgeError>,
        rollback: rusqlite::Error,
    },
}

pub(crate) fn invalid(message: impl Into<String>) -> KnowledgeError {
    KnowledgeError::Validation(message.into())
}

pub const KNOWLEDGE_RECENT_LIMIT: usize = 60;
pub const KNOWLEDGE_MAX_QUERY_LENGTH: usize = 8000;
pub const KNOWLEDGE_MAX_MARKDOWN_BYTES: usize = 2 * 1024 * 1024;
pub const KNOWLEDGE_MAX_SOURCE_BYTES: usize = 32 * 1024 * 1024;
