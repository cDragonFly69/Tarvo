use std::{cell::RefCell, path::Path};

use chrono::{SecondsFormat, Utc};
use rusqlite::{Connection, OptionalExtension, TransactionBehavior, params};
use uuid::Uuid;

use crate::card::iso_utc;
use crate::contract::{KnowledgeRevision, KnowledgeSource};
use crate::file_access::{DatabaseAccess, open_database};
use crate::query::{search_cards, summarize_card};
use crate::redaction::redact_string;
use crate::{
    CardDetails, CardType, ImportResult, KNOWLEDGE_MAX_MARKDOWN_BYTES, KNOWLEDGE_RECENT_LIMIT,
    KnowledgeCard, KnowledgeError, KnowledgeRecord, Result, RevisionSummary, RevisionText,
    SaveInput, SearchInput, SearchResult, SourceSummary, content_sha256, invalid,
    parse_knowledge_card, render_knowledge_card,
};

const SCHEMA: &str = "
CREATE TABLE IF NOT EXISTS knowledge_cards (
 id TEXT PRIMARY KEY, revision INTEGER NOT NULL, updated_at TEXT NOT NULL,
 markdown TEXT NOT NULL, sha256 TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS knowledge_cards_recent ON knowledge_cards (updated_at DESC, id DESC);
CREATE TABLE IF NOT EXISTS knowledge_sources (
 id TEXT PRIMARY KEY, metadata TEXT NOT NULL, content BLOB NOT NULL, sha256 TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS knowledge_revisions (
 card_id TEXT NOT NULL, id TEXT NOT NULL, revision INTEGER NOT NULL, action TEXT NOT NULL,
 changed_at TEXT NOT NULL, actor TEXT NOT NULL, before_markdown TEXT, after_markdown TEXT,
 PRIMARY KEY (card_id, id)
);";

pub struct KnowledgeStore {
    db: Connection,
    recent: RefCell<Option<RecentCards>>,
}

struct RecentCards {
    version: i64,
    total: u64,
    cards: Vec<KnowledgeCard>,
}

impl KnowledgeStore {
    pub fn open(path: impl AsRef<Path>) -> Result<Self> {
        let db = open_database(path.as_ref(), DatabaseAccess::ReadWrite)?;
        db.execute_batch(SCHEMA)?;
        Ok(Self {
            db,
            recent: RefCell::new(None),
        })
    }

    pub fn open_read_only(path: impl AsRef<Path>) -> Result<Self> {
        let db = open_database(path.as_ref(), DatabaseAccess::ReadOnly)?;
        Ok(Self {
            db,
            recent: RefCell::new(None),
        })
    }

    pub fn search(&self, input: &SearchInput) -> Result<SearchResult> {
        let input = input.validated()?;
        let version = data_version(&self.db)?;
        let mut recent = self.recent.borrow_mut();
        if recent.as_ref().is_none_or(|cards| cards.version != version) {
            *recent = None;
            *recent = Some(self.read_snapshot(read_recent_cards)?);
        }
        let recent = recent
            .as_ref()
            .expect("recent snapshot loaded successfully");
        Ok(SearchResult {
            total: recent.total,
            cards: search_cards(&recent.cards, &input)?,
        })
    }

    pub fn read(&self, id: &str) -> Result<CardDetails> {
        self.read_snapshot(|db| read_card(db, id))
    }

    pub fn record(&self, id: &str) -> Result<KnowledgeRecord> {
        record(&self.db, id)
    }

    pub fn has_card(&self, id: &str) -> Result<bool> {
        has_card(&self.db, id)
    }

    pub fn source(&self, card_id: &str, source_id: &str) -> Result<String> {
        self.read_snapshot(|db| read_source(db, card_id, source_id))
    }

    pub fn revision(&self, card_id: &str, revision_id: &str) -> Result<RevisionText> {
        self.db.query_row("SELECT before_markdown, after_markdown FROM knowledge_revisions WHERE card_id = ? AND id = ?", params![card_id, revision_id], |row| {
            Ok(RevisionText { before: row.get(0)?, after: row.get(1)? })
        }).optional()?.ok_or(KnowledgeError::MissingRevision)
    }

    pub fn save(&mut self, input: &SaveInput) -> Result<CardDetails> {
        let input = input.validated()?;
        *self.recent.get_mut() = None;
        let transaction = self
            .db
            .transaction_with_behavior(TransactionBehavior::Immediate)?;
        let result = save_card(&transaction, &input);
        finish_transaction(transaction, result)
    }

    pub fn import_legacy(&mut self, file: impl AsRef<Path>) -> Result<ImportResult> {
        *self.recent.get_mut() = None;
        crate::legacy::import_legacy(file.as_ref(), &mut self.db)
    }

    fn read_snapshot<T>(&self, read: impl FnOnce(&Connection) -> Result<T>) -> Result<T> {
        let transaction = self.db.unchecked_transaction()?;
        let result = read(&transaction);
        finish_transaction(transaction, result)
    }
}

fn data_version(db: &Connection) -> Result<i64> {
    Ok(db
        .prepare_cached("PRAGMA data_version")?
        .query_row([], |row| row.get(0))?)
}

fn read_recent_cards(db: &Connection) -> Result<RecentCards> {
    // The version, count and card window must describe the same read transaction.
    let version = data_version(db)?;
    let total = db.query_row("SELECT COUNT(*) FROM knowledge_cards", [], |row| row.get(0))?;
    let mut statement = db.prepare("SELECT id, revision, markdown, sha256 FROM knowledge_cards ORDER BY updated_at DESC, id DESC LIMIT ?")?;
    let cards = statement
        .query_map([KNOWLEDGE_RECENT_LIMIT as u64], card_row)?
        .map(|row| Ok(verified_record(row?)?.card))
        .collect::<Result<Vec<_>>>()?;
    Ok(RecentCards {
        version,
        total,
        cards,
    })
}

type CardRow = (String, u64, String, String);

fn card_row(row: &rusqlite::Row<'_>) -> rusqlite::Result<CardRow> {
    Ok((row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?))
}

fn verified_record(row: CardRow) -> Result<KnowledgeRecord> {
    let (id, revision, markdown, sha256) = row;
    let card = parse_knowledge_card(&markdown)?;
    if card.id != id
        || card.revision != revision
        || card.card_type == CardType::Memory
        || content_sha256(&markdown) != sha256
    {
        return Err(KnowledgeError::CorruptCard);
    }
    Ok(KnowledgeRecord {
        card,
        markdown,
        sha256,
    })
}

pub(crate) fn record(db: &Connection, id: &str) -> Result<KnowledgeRecord> {
    optional_record(db, id)?.ok_or(KnowledgeError::NotFound)
}

fn optional_record(db: &Connection, id: &str) -> Result<Option<KnowledgeRecord>> {
    db.query_row(
        "SELECT id, revision, markdown, sha256 FROM knowledge_cards WHERE id = ?",
        [id],
        card_row,
    )
    .optional()?
    .map(verified_record)
    .transpose()
}

fn read_source(db: &Connection, card_id: &str, source_id: &str) -> Result<String> {
    if !record(db, card_id)?
        .card
        .sources
        .iter()
        .any(|id| id == source_id)
    {
        return Err(KnowledgeError::UnauthorizedSource);
    }
    let row: Option<(Vec<u8>, String)> = db
        .query_row(
            "SELECT content, sha256 FROM knowledge_sources WHERE id = ?",
            [source_id],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .optional()?;
    let Some((bytes, sha256)) = row else {
        return Err(KnowledgeError::SourceChecksum);
    };
    if content_sha256(&bytes) != sha256 {
        return Err(KnowledgeError::SourceChecksum);
    }
    let text = String::from_utf8(bytes)?;
    Ok(text.strip_prefix('\u{feff}').unwrap_or(&text).to_owned())
}

fn read_card(db: &Connection, id: &str) -> Result<CardDetails> {
    let card = record(db, id)?.card;
    let sources = card
        .sources
        .iter()
        .map(|id| {
            let raw: Option<String> = db
                .query_row(
                    "SELECT metadata FROM knowledge_sources WHERE id = ?",
                    [id],
                    |row| row.get(0),
                )
                .optional()?;
            let metadata: SourceSummary =
                serde_json::from_str(&raw.ok_or(KnowledgeError::MissingSource)?)?;
            if metadata.id.is_empty() {
                return Err(KnowledgeError::MissingSource);
            }
            if metadata.id != *id {
                return Err(KnowledgeError::SourceIdentity);
            }
            Ok(metadata)
        })
        .collect::<Result<Vec<_>>>()?;
    let mut statement = db.prepare("SELECT id, revision, action, changed_at, actor FROM knowledge_revisions WHERE card_id = ? ORDER BY changed_at DESC, revision DESC")?;
    let history = statement
        .query_map([id], |row| {
            Ok(RevisionSummary {
                id: row.get(0)?,
                revision: row.get(1)?,
                action: row.get(2)?,
                created_at: row.get(3)?,
                actor: row.get(4)?,
            })
        })?
        .collect::<std::result::Result<Vec<_>, _>>()?;
    Ok(CardDetails {
        summary: summarize_card(&card, &[])?,
        body: card.body,
        sources,
        history,
    })
}

fn save_card(db: &Connection, input: &SaveInput) -> Result<CardDetails> {
    let before = optional_record(db, &input.id)?;
    if before
        .as_ref()
        .map(|record| record.card.revision)
        .unwrap_or(0)
        != input.expected_revision
    {
        return Err(KnowledgeError::RevisionConflict);
    }
    let title = redact_string(&input.title);
    let body = redact_string(&input.body);
    if before
        .as_ref()
        .is_some_and(|record| record.card.title == title && record.card.body == body)
    {
        return read_card(db, &input.id);
    }
    let at = Utc::now().to_rfc3339_opts(SecondsFormat::Millis, true);
    let source_id = format!("src_{}", Uuid::new_v4());
    let mut card = before
        .as_ref()
        .map(|record| record.card.clone())
        .unwrap_or_else(|| KnowledgeCard {
            id: input.id.clone(),
            card_type: CardType::Note,
            revision: 0,
            created_by: "user".into(),
            created_at: at.clone(),
            importance: 0.6,
            tags: Vec::new(),
            links: Vec::new(),
            sources: vec![source_id.clone()],
            extra: Vec::new(),
            title: String::new(),
            body: String::new(),
            updated_at: at.clone(),
            project: None,
            personal_memory: None,
        });
    card.revision += 1;
    card.title = title;
    card.body = body;
    card.updated_at = at.clone();
    let markdown = render_knowledge_card(&card)?;
    if markdown.len() > KNOWLEDGE_MAX_MARKDOWN_BYTES {
        return Err(invalid("知识卡片超过 2 MiB 文件上限。"));
    }
    if before.is_none() {
        put_source(
            db,
            &KnowledgeSource {
                metadata: SourceSummary {
                    id: source_id,
                    kind: "note".into(),
                    origin: "desktop:user".into(),
                    author: "user".into(),
                    captured_at: at.clone(),
                },
                content: card.body.as_bytes().to_vec(),
                sha256: content_sha256(&card.body),
            },
        )?;
    }
    put_card(
        db,
        &KnowledgeRecord {
            card: card.clone(),
            markdown: markdown.clone(),
            sha256: content_sha256(&markdown),
        },
    )?;
    put_revision(
        db,
        &KnowledgeRevision {
            card_id: card.id.clone(),
            summary: RevisionSummary {
                id: Uuid::new_v4().to_string(),
                revision: card.revision,
                action: if before.is_some() { "update" } else { "create" }.into(),
                actor: "user".into(),
                created_at: at,
            },
            text: RevisionText {
                before: before.map(|record| record.markdown),
                after: Some(markdown),
            },
        },
    )?;
    read_card(db, &card.id)
}

pub(crate) fn has_card(db: &Connection, id: &str) -> Result<bool> {
    Ok(db
        .query_row("SELECT 1 FROM knowledge_cards WHERE id = ?", [id], |_| {
            Ok(())
        })
        .optional()?
        .is_some())
}

pub(crate) fn put_card(db: &Connection, record: &KnowledgeRecord) -> Result<()> {
    db.execute("INSERT INTO knowledge_cards (id, revision, updated_at, markdown, sha256) VALUES (?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET revision = excluded.revision, updated_at = excluded.updated_at, markdown = excluded.markdown, sha256 = excluded.sha256",
        params![record.card.id, record.card.revision, iso_utc(&record.card.updated_at)?, record.markdown, record.sha256])?;
    Ok(())
}

pub(crate) fn put_source(db: &Connection, source: &KnowledgeSource) -> Result<()> {
    let metadata = serde_json::to_string(&source.metadata)?;
    let existing: Option<(String, String)> = db
        .query_row(
            "SELECT metadata, sha256 FROM knowledge_sources WHERE id = ?",
            [&source.metadata.id],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .optional()?;
    if existing.is_some_and(|(text, hash)| text != metadata || hash != source.sha256) {
        return Err(KnowledgeError::SourceConflict);
    }
    db.execute("INSERT OR IGNORE INTO knowledge_sources (id, metadata, content, sha256) VALUES (?, ?, ?, ?)", params![source.metadata.id, metadata, source.content, source.sha256])?;
    Ok(())
}

pub(crate) fn put_revision(db: &Connection, revision: &KnowledgeRevision) -> Result<()> {
    let summary = &revision.summary;
    db.execute("INSERT INTO knowledge_revisions (card_id, id, revision, action, changed_at, actor, before_markdown, after_markdown) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
        params![revision.card_id, summary.id, summary.revision, summary.action, summary.created_at, summary.actor, revision.text.before, revision.text.after])?;
    Ok(())
}

pub(crate) fn finish_transaction<T>(
    transaction: rusqlite::Transaction<'_>,
    result: Result<T>,
) -> Result<T> {
    match result {
        Ok(value) => {
            transaction.commit()?;
            Ok(value)
        }
        Err(original) => match transaction.rollback() {
            Ok(()) => Err(original),
            Err(rollback) => Err(KnowledgeError::Rollback {
                original: Box::new(original),
                rollback,
            }),
        },
    }
}

#[cfg(test)]
mod search_cache_tests;

#[cfg(test)]
mod read_snapshot_tests;
