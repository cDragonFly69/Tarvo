use crate::HistoryError;
use crate::pi_json::SqliteText;
use rusqlite::{Connection, OptionalExtension, params};
use serde::Serialize;
use serde_json::value::RawValue;
use std::collections::{BTreeMap, VecDeque};

const COMMIT_INTERVAL: i64 = 1024;
const PAGE_ROWS: usize = 256;
const PAGE_BYTES: usize = 128 * 1024;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Entry {
    line: String,
    fallback_id: String,
    line_index: u64,
}

#[derive(Serialize)]
pub(crate) struct Page {
    kind: &'static str,
    entries: Vec<Entry>,
    done: bool,
}

pub(crate) struct PiBranch {
    db: Connection,
    file_index: i64,
    version: f64,
    leaf_id: Option<String>,
    ranges: VecDeque<(i64, i64)>,
    projected: bool,
}

impl PiBranch {
    pub(crate) fn new() -> Result<Self, HistoryError> {
        // An empty SQLite filename is private temporary storage, removed when this connection closes.
        let db = Connection::open("")?;
        db.execute_batch(
            "PRAGMA journal_mode=OFF; PRAGMA synchronous=OFF;
             PRAGMA temp_store=FILE; PRAGMA cache_size=-4096;
             CREATE TABLE entries (
               id TEXT PRIMARY KEY, file_index INTEGER NOT NULL UNIQUE,
               parent_id TEXT, type TEXT, first_kept_id TEXT, raw_line TEXT NOT NULL,
               fallback_id TEXT NOT NULL, line_index INTEGER NOT NULL, branch_depth INTEGER);
             CREATE INDEX entries_branch_depth ON entries(branch_depth)
               WHERE branch_depth IS NOT NULL;
             BEGIN;",
        )?;
        Ok(Self {
            db,
            file_index: 0,
            version: 1.0,
            leaf_id: None,
            ranges: VecDeque::new(),
            projected: false,
        })
    }

    pub(crate) fn record(
        &mut self,
        line: &str,
        fallback_id: &str,
        line_index: u64,
    ) -> Result<(), HistoryError> {
        if self.projected {
            return Err(HistoryError::Invalid(
                "Pi history is already projected".into(),
            ));
        }
        // Keep message bodies verbatim, including JSON strings JavaScript can decode losslessly.
        let record: BTreeMap<SqliteText<'_>, &RawValue> = match serde_json::from_str(line) {
            Ok(value) => value,
            Err(_) => return Ok(()),
        };
        let kind = string_field(&record, "type")?;
        if kind.as_deref() == Some("session") {
            self.version = number_field(&record, "version").unwrap_or(1.0);
            self.file_index += 1;
            return Ok(());
        }
        let legacy = self.version < 2.0;
        let id = if legacy {
            format!("#{}", self.file_index)
        } else {
            string_field(&record, "id")?.ok_or_else(invalid_identity)?
        };
        let parent = if legacy {
            self.leaf_id.clone()
        } else {
            let raw = record.get("parentId").ok_or_else(invalid_identity)?;
            if raw.get() == "null" {
                None
            } else {
                Some(string_field(&record, "parentId")?.ok_or_else(invalid_identity)?)
            }
        };
        let kept_index = number_field(&record, "firstKeptEntryIndex");
        let kept_id: Option<String> = if let Some(index) = kept_index.filter(|_| legacy) {
            self.db
                .prepare_cached("SELECT id FROM entries WHERE file_index=?")?
                .query_row([index], |row| row.get(0))
                .optional()?
        } else {
            string_field(&record, "firstKeptEntryId")?
        };
        let inserted = self
            .db
            .prepare_cached(
                "INSERT INTO entries
             (id,file_index,parent_id,type,first_kept_id,raw_line,fallback_id,line_index)
             VALUES (?,?,?,?,?,?,?,?)",
            )?
            .execute(params![
                id,
                self.file_index,
                parent,
                kind,
                kept_id,
                line,
                fallback_id,
                line_index
            ]);
        if let Err(error) = inserted {
            if error
                .to_string()
                .contains("UNIQUE constraint failed: entries.id")
            {
                return Err(HistoryError::Invalid(
                    "Pi session has duplicate branch identities".into(),
                ));
            }
            return Err(error.into());
        }
        self.leaf_id = Some(id);
        self.file_index += 1;
        if self.file_index % COMMIT_INTERVAL == 0 {
            self.db.execute_batch("COMMIT; BEGIN;")?;
        }
        Ok(())
    }

    pub(crate) fn project(&mut self) -> Result<(), HistoryError> {
        if self.projected {
            return Err(HistoryError::Invalid(
                "Pi history is already projected".into(),
            ));
        }
        self.projected = true;
        self.db.execute_batch("COMMIT; BEGIN;")?;
        let mut current = self.leaf_id.clone();
        let mut depth = 0;
        let mut compaction = None;
        let mut first_kept_id = None;
        while let Some(id) = current {
            let row = self
                .db
                .prepare_cached(
                    "SELECT parent_id,type,first_kept_id,branch_depth FROM entries WHERE id=?",
                )?
                .query_row([&id], |row| {
                    Ok((
                        row.get::<_, Option<String>>(0)?,
                        row.get::<_, Option<String>>(1)?,
                        row.get::<_, Option<String>>(2)?,
                        row.get::<_, Option<i64>>(3)?,
                    ))
                })
                .optional()?;
            let Some((parent, kind, kept, marked)) = row else {
                break;
            };
            if marked.is_some() {
                return Err(HistoryError::Invalid(
                    "Pi session branch contains a cycle".into(),
                ));
            }
            self.db
                .prepare_cached("UPDATE entries SET branch_depth=? WHERE id=?")?
                .execute(params![depth, id])?;
            if compaction.is_none() && kind.as_deref() == Some("compaction") {
                compaction = Some(depth);
                first_kept_id = kept;
            }
            current = parent.filter(|value| !value.is_empty());
            depth += 1;
        }
        self.db.execute_batch("COMMIT;")?;
        let Some(compaction) = compaction else {
            if depth > 0 {
                self.ranges.push_back((0, depth - 1));
            }
            return Ok(());
        };
        self.ranges.push_back((compaction, compaction));
        if let Some(id) = first_kept_id {
            let kept: Option<i64> = self
                .db
                .prepare_cached("SELECT branch_depth FROM entries WHERE id=?")?
                .query_row([id], |row| row.get(0))
                .optional()?
                .flatten();
            if let Some(kept) = kept.filter(|kept| *kept > compaction) {
                self.ranges.push_back((compaction + 1, kept));
            }
        }
        if compaction > 0 {
            self.ranges.push_back((0, compaction - 1));
        }
        Ok(())
    }

    pub(crate) fn next(&mut self) -> Result<Page, HistoryError> {
        if !self.projected {
            return Err(HistoryError::Invalid(
                "Pi history has not been projected".into(),
            ));
        }
        let mut entries = Vec::new();
        let mut bytes = 0;
        while let Some(&(from, through)) = self.ranges.front() {
            let mut statement = self.db.prepare_cached(
                "SELECT raw_line,fallback_id,line_index,branch_depth FROM entries
                 WHERE branch_depth>=? AND branch_depth<=?
                 ORDER BY branch_depth DESC LIMIT ?",
            )?;
            let mut rows = statement.query(params![from, through, PAGE_ROWS - entries.len()])?;
            let mut next_through = None;
            let mut budget_reached = false;
            while let Some(row) = rows.next()? {
                let entry = Entry {
                    line: row.get(0)?,
                    fallback_id: row.get(1)?,
                    line_index: row.get(2)?,
                };
                let depth: i64 = row.get(3)?;
                let size = entry.line.len() + entry.fallback_id.len();
                if !entries.is_empty() && bytes + size > PAGE_BYTES {
                    budget_reached = true;
                    break;
                }
                bytes += size;
                entries.push(entry);
                next_through = Some(depth - 1);
                if entries.len() == PAGE_ROWS || bytes >= PAGE_BYTES {
                    break;
                }
            }
            if let Some(next) = next_through.filter(|next| *next >= from) {
                self.ranges.front_mut().unwrap().1 = next;
            } else if next_through.is_some() || !budget_reached {
                self.ranges.pop_front();
            }
            if budget_reached || entries.len() == PAGE_ROWS || bytes >= PAGE_BYTES {
                break;
            }
        }
        Ok(Page {
            kind: "piHistoryPage",
            entries,
            done: self.ranges.is_empty(),
        })
    }

    pub(crate) fn complete(&self) -> bool {
        self.projected && self.ranges.is_empty()
    }
}

fn invalid_identity() -> HistoryError {
    HistoryError::Invalid("Pi session entry has no valid branch identity".into())
}

fn string_field(
    record: &BTreeMap<SqliteText<'_>, &RawValue>,
    key: &str,
) -> Result<Option<String>, HistoryError> {
    let Some(raw) = record.get(key).filter(|raw| raw.get().starts_with('"')) else {
        return Ok(None);
    };
    Ok(Some(
        serde_json::from_str::<SqliteText<'_>>(raw.get())?
            .0
            .into_owned(),
    ))
}

fn number_field(record: &BTreeMap<SqliteText<'_>, &RawValue>, key: &str) -> Option<f64> {
    record.get(key).and_then(|raw| raw.get().parse().ok())
}
