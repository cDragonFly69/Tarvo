use std::collections::{HashMap, HashSet};
use std::path::Path;

use rusqlite::{Connection, OpenFlags, TransactionBehavior};
use serde::Deserialize;
use serde_json::{Value, json};

use crate::card::{card_from_value, epoch_seconds, parse_datetime};
use crate::contract::{
    KnowledgeRevision, KnowledgeSource, MAX_JS_INTEGER, deserialize_integer, optional_non_null,
};
use crate::file_access::{assert_database_files, legacy_root, read_tool_file};
use crate::store::{finish_transaction, has_card, put_card, put_revision, put_source, record};
use crate::{
    CardType, ImportResult, KNOWLEDGE_MAX_MARKDOWN_BYTES, KNOWLEDGE_MAX_SOURCE_BYTES,
    KnowledgeCard, KnowledgeRecord, Result, RevisionSummary, RevisionText, SourceSummary,
    content_sha256, invalid, parse_knowledge_card, render_knowledge_card,
};

const WORKSPACE_APPLICATION_ID: i64 = 0x4452564e;

#[derive(Deserialize)]
struct IndexCard {
    id: String,
    #[serde(deserialize_with = "deserialize_integer")]
    revision: u64,
    markdown: String,
    path: String,
    file_sha: String,
}

struct ImportCard {
    index: IndexCard,
    card: Option<KnowledgeCard>,
}

#[derive(Deserialize)]
struct WorkspaceCard {
    account: String,
    card: Value,
    markdown: String,
    path: String,
    sha256: String,
}

#[derive(Deserialize)]
#[serde(untagged)]
enum CapturedAt {
    Text(String),
    Seconds(f64),
}

#[derive(Deserialize)]
struct LegacySource {
    id: String,
    kind: String,
    origin: String,
    author: String,
    captured_at: CapturedAt,
    content_path: String,
    sha256: String,
}

#[derive(Deserialize)]
struct IndexRevision {
    #[serde(deserialize_with = "deserialize_integer")]
    seq: u64,
    card_id: String,
    #[serde(deserialize_with = "nullable_integer")]
    before_revision: Option<u64>,
    #[serde(deserialize_with = "nullable_integer")]
    after_revision: Option<u64>,
    #[serde(deserialize_with = "required_nullable")]
    before_markdown: Option<String>,
    #[serde(deserialize_with = "required_nullable")]
    after_markdown: Option<String>,
    action: String,
    actor: String,
    created_at: f64,
}

#[derive(Deserialize)]
struct WorkspaceRevision {
    account: String,
    action: String,
    #[serde(deserialize_with = "required_nullable")]
    before: Option<Value>,
    #[serde(deserialize_with = "required_nullable")]
    after: Option<Value>,
    at: String,
    #[serde(default, deserialize_with = "optional_non_null")]
    actor: Option<String>,
}

fn nullable_integer<'de, D: serde::Deserializer<'de>>(
    deserializer: D,
) -> std::result::Result<Option<u64>, D::Error> {
    #[derive(Deserialize)]
    struct Integer(#[serde(deserialize_with = "deserialize_integer")] u64);
    Option::<Integer>::deserialize(deserializer).map(|value| value.map(|integer| integer.0))
}

fn required_nullable<'de, D: serde::Deserializer<'de>, T: Deserialize<'de>>(
    deserializer: D,
) -> std::result::Result<Option<T>, D::Error> {
    Option::<T>::deserialize(deserializer)
}

pub(crate) fn import_legacy(file: &Path, target: &mut Connection) -> Result<ImportResult> {
    let workspace = file
        .file_name()
        .is_some_and(|name| name == "workspace.sqlite");
    if !workspace
        && !(file.file_name().is_some_and(|name| name == "index.sqlite")
            && file
                .parent()
                .and_then(Path::file_name)
                .is_some_and(|name| name == "local"))
    {
        return Err(invalid(
            "请选择旧版 workspace.sqlite 或 knowledge/local/index.sqlite。",
        ));
    }
    assert_database_files(file, false)?;
    let canonical_file = std::fs::canonicalize(file)?;
    let source = Connection::open_with_flags(
        &canonical_file,
        OpenFlags::SQLITE_OPEN_READ_ONLY
            | OpenFlags::SQLITE_OPEN_NO_MUTEX
            | OpenFlags::SQLITE_OPEN_NOFOLLOW,
    )?;
    source.execute_batch("PRAGMA trusted_schema=OFF; BEGIN;")?;
    let version: i64 = source.query_row("PRAGMA user_version", [], |row| row.get(0))?;
    let application: i64 = source.query_row("PRAGMA application_id", [], |row| row.get(0))?;
    if version != 1 || workspace && application != WORKSPACE_APPLICATION_ID {
        return Err(invalid("旧版知识库索引版本不受支持。"));
    }
    let mut cards = Vec::new();
    for row in indexed_cards(&source, workspace)? {
        if parse_knowledge_card(&row.index.markdown)?.card_type != CardType::Memory {
            cards.push(row);
        }
    }
    if cards.is_empty() {
        return Ok(ImportResult {
            imported: 0,
            already_present: 0,
        });
    }
    let root = legacy_root(file, workspace)?;
    let mut history: HashMap<String, Vec<KnowledgeRevision>> = HashMap::new();
    for revision in indexed_revisions(&source, workspace)? {
        history
            .entry(revision.card_id.clone())
            .or_default()
            .push(revision);
    }
    let sources = indexed_sources(&source, workspace)?;
    let transaction = target.transaction_with_behavior(TransactionBehavior::Immediate)?;
    let result = import_cards(&transaction, &root, &cards, &sources, &history);
    finish_transaction(transaction, result)
}

fn workspace_family(db: &Connection, family: &str) -> Result<Vec<(String, Value)>> {
    let mut statement =
        db.prepare("SELECT id, body FROM records WHERE family = ? ORDER BY rowid")?;
    let rows = statement.query_map([family], |row| {
        Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?))
    })?;
    let mut result = Vec::new();
    for row in rows {
        let (id, body) = row?;
        let body: Value = serde_json::from_str(&body)?;
        let object = body
            .as_object()
            .ok_or_else(|| invalid("旧知识记录必须是对象。"))?;
        let account = match object.get("account").filter(|value| !value.is_null()) {
            Some(value) => Some(value.clone()),
            None if id.starts_with('[') => {
                let parts: Vec<Value> = serde_json::from_str(&id)?;
                parts.first().cloned()
            }
            None => None,
        };
        if account.as_ref().and_then(Value::as_str) == Some("local") {
            result.push((id, body));
        }
    }
    Ok(result)
}

fn indexed_cards(db: &Connection, workspace: bool) -> Result<Vec<ImportCard>> {
    let mut result = Vec::new();
    if workspace {
        for (id, body) in workspace_family(db, "knowledge:card")? {
            let row: WorkspaceCard = serde_json::from_value(body)?;
            check_account(&row.account)?;
            let card = card_from_value(row.card)?;
            if id != serde_json::to_string(&["local", &card.id])? {
                return Err(invalid("知识索引与卡片身份不一致。"));
            }
            validate_hash(&row.sha256)?;
            result.push(ImportCard {
                index: IndexCard {
                    id: card.id.clone(),
                    revision: card.revision,
                    markdown: row.markdown,
                    path: row.path,
                    file_sha: row.sha256,
                },
                card: Some(card),
            });
        }
    } else {
        let mut statement =
            db.prepare("SELECT id, revision, markdown, path, file_sha FROM cards ORDER BY id")?;
        let rows = statement.query_map([], |row| {
            Ok(IndexCard {
                id: row.get(0)?,
                revision: row.get(1)?,
                markdown: row.get(2)?,
                path: row.get(3)?,
                file_sha: row.get(4)?,
            })
        })?;
        for row in rows {
            let row = row?;
            positive_integer(row.revision)?;
            validate_hash(&row.file_sha)?;
            result.push(ImportCard {
                index: row,
                card: None,
            });
        }
    }
    Ok(result)
}

fn indexed_revisions(db: &Connection, workspace: bool) -> Result<Vec<KnowledgeRevision>> {
    let old = if workspace {
        workspace_family(db, "desktop:knowledge-table:revisions")?
            .into_iter()
            .map(|(_, body)| body)
            .collect()
    } else {
        let mut statement = db.prepare("SELECT seq, card_id, before_revision, after_revision, before_markdown, after_markdown, action, actor, created_at FROM revisions ORDER BY seq")?;
        statement.query_map([], |row| Ok(json!({
            "seq": row.get::<_, u64>(0)?, "card_id": row.get::<_, String>(1)?,
            "before_revision": row.get::<_, Option<u64>>(2)?, "after_revision": row.get::<_, Option<u64>>(3)?,
            "before_markdown": row.get::<_, Option<String>>(4)?, "after_markdown": row.get::<_, Option<String>>(5)?,
            "action": row.get::<_, String>(6)?, "actor": row.get::<_, String>(7)?, "created_at": row.get::<_, f64>(8)?,
        })))?.collect::<std::result::Result<Vec<_>, _>>()?
    };
    let mut result = Vec::new();
    for raw in old {
        if let Some(revision) = indexed_revision(serde_json::from_value(raw)?)? {
            result.push(revision);
        }
    }
    if workspace {
        for (id, body) in workspace_family(db, "knowledge:revision")? {
            if let Some(revision) = workspace_revision(id, serde_json::from_value(body)?)? {
                result.push(revision);
            }
        }
    }
    Ok(result)
}

fn indexed_revision(row: IndexRevision) -> Result<Option<KnowledgeRevision>> {
    positive_integer(row.seq)?;
    for revision in [row.before_revision, row.after_revision]
        .into_iter()
        .flatten()
    {
        positive_integer(revision)?;
    }
    check_action(&row.action)?;
    let before = parse_optional_markdown(row.before_markdown.as_deref())?;
    let after = parse_optional_markdown(row.after_markdown.as_deref())?;
    if before.as_ref().map(|card| card.revision) != row.before_revision
        || after.as_ref().map(|card| card.revision) != row.after_revision
        || [&before, &after]
            .into_iter()
            .flatten()
            .any(|card| card.id != row.card_id)
    {
        return Err(invalid("迁入的知识修订身份或版本不一致。"));
    }
    let Some(point) = after.as_ref().or(before.as_ref()) else {
        return Ok(None);
    };
    if point.card_type == CardType::Memory {
        return Ok(None);
    }
    Ok(Some(KnowledgeRevision {
        card_id: row.card_id,
        summary: RevisionSummary {
            id: format!("legacy:{}", row.seq),
            revision: point.revision,
            action: row.action,
            actor: row.actor,
            created_at: epoch_seconds(row.created_at)?,
        },
        text: RevisionText {
            before: row.before_markdown,
            after: row.after_markdown,
        },
    }))
}

fn workspace_revision(id: String, row: WorkspaceRevision) -> Result<Option<KnowledgeRevision>> {
    check_account(&row.account)?;
    check_action(&row.action)?;
    parse_datetime(&row.at)?;
    let before = row.before.map(card_from_value).transpose()?;
    let after = row.after.map(card_from_value).transpose()?;
    let point = after
        .as_ref()
        .or(before.as_ref())
        .ok_or_else(|| invalid("迁入的知识修订缺少一致的卡片身份。"))?;
    if let (Some(before), Some(after)) = (&before, &after)
        && before.id != after.id
    {
        return Err(invalid("迁入的知识修订缺少一致的卡片身份。"));
    }
    if point.card_type == CardType::Memory {
        return Ok(None);
    }
    Ok(Some(KnowledgeRevision {
        card_id: point.id.clone(),
        summary: RevisionSummary {
            id,
            revision: point.revision,
            action: row.action,
            actor: row.actor.unwrap_or_else(|| "user".into()),
            created_at: row.at,
        },
        text: RevisionText {
            before: before.as_ref().map(render_knowledge_card).transpose()?,
            after: after.as_ref().map(render_knowledge_card).transpose()?,
        },
    }))
}

fn indexed_sources(db: &Connection, workspace: bool) -> Result<HashMap<String, LegacySource>> {
    let raw = if workspace {
        workspace_family(db, "knowledge:source")?
            .into_iter()
            .map(|(_, body)| body)
            .collect()
    } else {
        let mut statement = db.prepare("SELECT id, kind, origin, author, captured_at, content_path, sha256 FROM sources ORDER BY id")?;
        statement.query_map([], |row| {
            let captured: rusqlite::types::Value = row.get(4)?;
            let captured = match captured {
                rusqlite::types::Value::Text(value) => Value::String(value),
                rusqlite::types::Value::Integer(value) => json!(value),
                rusqlite::types::Value::Real(value) => json!(value),
                _ => return Err(rusqlite::Error::InvalidColumnType(4, "captured_at".into(), row.get_ref(4)?.data_type())),
            };
            Ok(json!({
                "id": row.get::<_, String>(0)?, "kind": row.get::<_, String>(1)?, "origin": row.get::<_, String>(2)?, "author": row.get::<_, String>(3)?,
                "captured_at": captured, "content_path": row.get::<_, String>(5)?, "sha256": row.get::<_, String>(6)?,
            }))
        })?.collect::<std::result::Result<Vec<_>, _>>()?
    };
    let mut result = HashMap::new();
    for value in raw {
        let row: LegacySource = serde_json::from_value(value)?;
        if row.id.is_empty() {
            return Err(invalid("知识来源 ID 不能为空。"));
        }
        validate_hash(&row.sha256)?;
        match &row.captured_at {
            CapturedAt::Text(value) => {
                parse_datetime(value)?;
            }
            CapturedAt::Seconds(value) if !value.is_finite() => {
                return Err(invalid("旧知识时间必须是有限秒数。"));
            }
            CapturedAt::Seconds(_) => {}
        }
        result.insert(row.id.clone(), row);
    }
    Ok(result)
}

fn import_cards(
    db: &Connection,
    root: &Path,
    cards: &[ImportCard],
    sources: &HashMap<String, LegacySource>,
    history: &HashMap<String, Vec<KnowledgeRevision>>,
) -> Result<ImportResult> {
    let mut result = ImportResult {
        imported: 0,
        already_present: 0,
    };
    let mut imported_sources = HashSet::new();
    for row in cards {
        let index = &row.index;
        let bytes = read_tool_file(root, &index.path, KNOWLEDGE_MAX_MARKDOWN_BYTES)?;
        let sha256 = content_sha256(&bytes);
        let markdown = String::from_utf8(bytes)?;
        if index.markdown != markdown || index.file_sha != sha256 {
            return Err(invalid("知识卡片正文与旧索引不一致。"));
        }
        let card = parse_knowledge_card(&markdown)?;
        if card.id != index.id
            || card.revision != index.revision
            || row.card.as_ref().is_some_and(|stored| stored != &card)
        {
            return Err(invalid("知识卡片正文、身份或修订与旧索引不一致。"));
        }
        if has_card(db, &card.id)? {
            if record(db, &card.id)?.sha256 != sha256 {
                return Err(invalid(format!(
                    "知识卡片 {} 已有不同版本，整个导入未写入。",
                    card.id
                )));
            }
            result.already_present += 1;
            continue;
        }
        for id in &card.sources {
            if imported_sources.insert(id.clone()) {
                put_source(db, &load_source(root, id, sources)?)?;
            }
        }
        put_card(
            db,
            &KnowledgeRecord {
                card: card.clone(),
                markdown,
                sha256,
            },
        )?;
        if let Some(revisions) = history.get(&card.id) {
            for revision in revisions {
                put_revision(db, revision)?;
            }
        }
        result.imported += 1;
    }
    Ok(result)
}

fn load_source(
    root: &Path,
    id: &str,
    sources: &HashMap<String, LegacySource>,
) -> Result<KnowledgeSource> {
    let source = sources
        .get(id)
        .ok_or(crate::KnowledgeError::MissingSource)?;
    let content = read_tool_file(root, &source.content_path, KNOWLEDGE_MAX_SOURCE_BYTES)?;
    if content_sha256(&content) != source.sha256 {
        return Err(crate::KnowledgeError::SourceChecksum);
    }
    let captured_at = match &source.captured_at {
        CapturedAt::Text(value) => value.clone(),
        CapturedAt::Seconds(value) => epoch_seconds(*value)?,
    };
    Ok(KnowledgeSource {
        metadata: SourceSummary {
            id: id.into(),
            kind: source.kind.clone(),
            origin: source.origin.clone(),
            author: source.author.clone(),
            captured_at,
        },
        content,
        sha256: source.sha256.clone(),
    })
}

fn parse_optional_markdown(markdown: Option<&str>) -> Result<Option<KnowledgeCard>> {
    markdown
        .filter(|value| !value.is_empty())
        .map(parse_knowledge_card)
        .transpose()
}

fn check_account(account: &str) -> Result<()> {
    if account != "local" {
        return Err(invalid("旧知识记录的账户必须为 local。"));
    }
    Ok(())
}

fn positive_integer(value: u64) -> Result<()> {
    if value == 0 || value > MAX_JS_INTEGER {
        return Err(invalid("旧知识修订必须为正安全整数。"));
    }
    Ok(())
}

fn validate_hash(value: &str) -> Result<()> {
    if value.len() != 64
        || !value
            .bytes()
            .all(|byte| byte.is_ascii_digit() || (b'a'..=b'f').contains(&byte))
    {
        return Err(invalid("旧知识 SHA-256 格式无效。"));
    }
    Ok(())
}

fn check_action(action: &str) -> Result<()> {
    if ![
        "create",
        "update",
        "merge",
        "delete",
        "external-edit",
        "undo",
    ]
    .contains(&action)
    {
        return Err(invalid("旧知识修订 action 不受支持。"));
    }
    Ok(())
}
