use crate::UsageError;
use rusqlite::{Connection, params};
use std::collections::{HashMap, HashSet};

const SESSION_TABLES: [&str; 2] = ["session_v2", "session"];
const METADATA: [(&str, &str); 6] = [
    ("project_id", "NULL"),
    ("directory", "NULL"),
    ("title", "NULL"),
    ("model", "NULL"),
    ("time_created", "0"),
    ("time_updated", "NULL"),
];
const TOKENS: [&str; 5] = [
    "tokens_input",
    "tokens_output",
    "tokens_reasoning",
    "tokens_cache_read",
    "tokens_cache_write",
];

pub(crate) struct Schema {
    columns: HashMap<&'static str, HashSet<String>>,
    sessions: Vec<&'static str>,
    source: String,
}

impl Schema {
    pub(crate) fn read(db: &Connection) -> Result<Self, UsageError> {
        let mut columns = HashMap::new();
        for table in [
            "session_v2",
            "session",
            "session_message",
            "message",
            "project",
        ] {
            let exists = db.query_row(
                "SELECT EXISTS(SELECT 1 FROM sqlite_master WHERE type='table' AND name=?1)",
                [table],
                |row| row.get::<_, bool>(0),
            )?;
            if exists {
                let mut query = db.prepare("SELECT name FROM pragma_table_info(?1)")?;
                let names = query
                    .query_map([table], |row| row.get::<_, String>(0))?
                    .collect::<Result<HashSet<_>, _>>()?;
                columns.insert(table, names);
            }
        }
        let mut schema = Self {
            columns,
            sessions: Vec::new(),
            source: String::new(),
        };
        schema.sessions = SESSION_TABLES
            .into_iter()
            .filter(|table| schema.column(table, "id"))
            .collect();
        schema.source = format!(
            "({})",
            (0..schema.sessions.len())
                .map(|index| schema.session_select(index))
                .collect::<Vec<_>>()
                .join(" UNION ALL ")
        );
        Ok(schema)
    }

    pub(crate) fn is_empty(&self) -> bool {
        self.sessions.is_empty()
    }

    fn column(&self, table: &str, name: &str) -> bool {
        self.columns
            .get(table)
            .is_some_and(|columns| columns.contains(name))
    }

    fn expression(&self, index: usize, name: &str, fallback: &str, usage: bool) -> String {
        let tables = &self.sessions[index..];
        let refs = tables
            .iter()
            .enumerate()
            .filter(|(_, table)| self.column(table, name))
            .map(|(offset, _)| {
                format!(
                    "{}.{}",
                    if offset == 0 {
                        "t".into()
                    } else {
                        format!("o{}", index + offset)
                    },
                    name
                )
            })
            .collect::<Vec<_>>();
        if usage && name == "cost" {
            return match refs.len() {
                0 => "NULL".into(),
                1 => refs[0].clone(),
                _ => format!(
                    "NULLIF(MAX({}), -1)",
                    refs.iter()
                        .map(|r| format!("COALESCE({r}, -1)"))
                        .collect::<Vec<_>>()
                        .join(", ")
                ),
            };
        }
        if refs.is_empty() || tables.len() == 1 {
            return refs.first().cloned().unwrap_or_else(|| fallback.into());
        }
        if usage {
            let guarded = refs
                .iter()
                .map(|r| format!("COALESCE({r}, 0)"))
                .collect::<Vec<_>>();
            return if guarded.len() == 1 {
                guarded[0].clone()
            } else {
                format!("MAX({})", guarded.join(", "))
            };
        }
        let mut refs = refs;
        if fallback != "NULL" {
            refs.push(fallback.into());
        }
        // SQLite requires at least two COALESCE arguments; a sole nullable column is unchanged.
        if refs.len() == 1 {
            refs[0].clone()
        } else {
            format!("COALESCE({})", refs.join(", "))
        }
    }

    fn session_select(&self, index: usize) -> String {
        let mut fields = METADATA
            .iter()
            .map(|(name, default)| {
                format!("{} AS {name}", self.expression(index, name, default, false))
            })
            .collect::<Vec<_>>();
        fields.extend(std::iter::once("cost").chain(TOKENS).map(|name| {
            format!(
                "{} AS {name}",
                self.expression(index, name, if name == "cost" { "NULL" } else { "0" }, true)
            )
        }));
        let joins = self
            .sessions
            .iter()
            .enumerate()
            .skip(index + 1)
            .map(|(i, table)| format!(" LEFT JOIN {table} o{i} ON o{i}.id=t.id"))
            .collect::<String>();
        let exclusions = self.sessions[..index]
            .iter()
            .map(|table| format!("NOT EXISTS (SELECT 1 FROM {table} o WHERE o.id=t.id)"))
            .collect::<Vec<_>>();
        format!(
            "SELECT t.id, {} FROM {} t{joins}{}",
            fields.join(", "),
            self.sessions[index],
            if exclusions.is_empty() {
                String::new()
            } else {
                format!(" WHERE {}", exclusions.join(" AND "))
            }
        )
    }

    fn project_join(&self) -> &str {
        if self.columns.contains_key("project") {
            "LEFT JOIN project p ON p.id=s.project_id"
        } else {
            "LEFT JOIN (SELECT NULL AS id, NULL AS worktree) p ON 1=0"
        }
    }

    pub(crate) fn totals_query(&self, db: &Connection) -> Result<Option<String>, UsageError> {
        let has_totals = self.sessions.iter().any(|table| {
            [
                "cost",
                "tokens_input",
                "tokens_output",
                "tokens_reasoning",
                "tokens_cache_read",
            ]
            .into_iter()
            .all(|name| self.column(table, name))
        });
        if !has_totals {
            return Ok(None);
        }
        let predicate = format!("{} > 0", TOKENS.map(|name| format!("s.{name}")).join(" + "));
        let count = db.query_row(
            &format!("SELECT COUNT(*) FROM {} s WHERE {predicate}", self.source),
            [],
            |row| row.get::<_, i64>(0),
        )?;
        Ok((count > 0).then(|| format!(
            "SELECT s.id AS session_id, s.time_created, s.time_updated, s.directory, p.worktree, s.model AS session_model, s.cost, {} FROM {} s {} WHERE {predicate} ORDER BY s.time_created, s.id",
            TOKENS.map(|name| format!("s.{name}")).join(", "), self.source, self.project_join(),
        )))
    }

    pub(crate) fn message_queries(
        &self,
        db: &Connection,
    ) -> Result<Vec<(bool, String)>, UsageError> {
        let mut queries = Vec::new();
        if self.columns.contains_key("session_message") {
            let has_type = self.column("session_message", "type");
            let count = db.query_row(&format!(
                "SELECT COUNT(*) FROM session_message WHERE {}json_extract(data, '$.tokens.input') IS NOT NULL",
                if has_type { "type='assistant' AND " } else { "" },
            ), params![], |row| row.get::<_, i64>(0))?;
            if count > 0 {
                queries.push((
                    true,
                    self.message_query(
                        "session_message",
                        if has_type {
                            "m.type='assistant'"
                        } else {
                            "json_extract(m.data, '$.tokens.input') IS NOT NULL"
                        },
                    ),
                ));
            }
        }
        if self.columns.contains_key("message") {
            queries.push((
                false,
                self.message_query("message", "json_extract(m.data, '$.role')='assistant'"),
            ));
        }
        Ok(queries)
    }

    fn message_query(&self, table: &str, predicate: &str) -> String {
        format!(
            "SELECT m.session_id, m.time_created, m.time_updated, m.data, s.directory, p.worktree, s.model AS session_model FROM {table} m JOIN {} s ON s.id=m.session_id {} WHERE {predicate} ORDER BY m.time_created, m.id",
            self.source,
            self.project_join()
        )
    }
}
