use crate::HistoryError;
use crate::search_cursor::{
    SessionSearchCursorRetrieval, SessionSearchFrozenHit, SessionSearchRankedCursor,
    decode_ranked_session_search_cursor, decode_session_search_cursor,
    encode_ranked_session_search_cursor, encode_session_search_cursor, session_search_page_key,
};
use crate::search_filter::{session_row_filter, split_ai_vault_search_query};
use crate::search_planner::{SessionSearchQueryPlan, plan_session_search_query};
use crate::search_ranking::{MessageRow, RankedSession, rank_session_hits};
use crate::search_retrieval::{
    RetrievalScope, Retrieved, SessionSearchError, SessionSearchRetrieval, hydrate_slice,
};
use crate::search_snippet::{SessionSearchSnippet, session_search_snippet};
use crate::search_types::{
    SESSION_SEARCH_QUERY_MAX_LENGTH, SessionSearchEvidence, SessionSearchHit, SessionSearchPage,
    SessionSearchPlannerReport, SessionSearchRequest, SessionSearchResponse, SessionSearchRoute,
    SessionSearchScope, SessionSearchSort, SessionSearchSourcePresence, SessionSearchTruncation,
    resolve_session_search_limit, slice_at_code_unit_limit,
};
use rusqlite::{Connection, OpenFlags, OptionalExtension, params_from_iter};
use std::collections::{HashMap, HashSet};
use std::path::Path;
use std::time::Instant;

pub const SESSION_SEARCH_CANDIDATE_LIMIT_DEFAULT: usize = 600;

const GENERATION_KEY: &str = "index_generation";
const INCARNATION_KEY: &str = "index_incarnation";
const MAINTENANCE_KEY: &str = "index_maintenance_generation";

const QUERY_SCHEMA_SQL: &str = "
CREATE VIRTUAL TABLE IF NOT EXISTS messages_vocab USING fts5vocab(messages_fts, 'row');
CREATE TRIGGER IF NOT EXISTS search_generation_file_insert AFTER INSERT ON files BEGIN
  INSERT INTO meta(key, value) VALUES ('index_generation', '1')
    ON CONFLICT(key) DO UPDATE SET value = CAST(value AS INTEGER) + 1;
END;
CREATE TRIGGER IF NOT EXISTS search_generation_file_update AFTER UPDATE ON files BEGIN
  INSERT INTO meta(key, value) VALUES ('index_generation', '1')
    ON CONFLICT(key) DO UPDATE SET value = CAST(value AS INTEGER) + 1;
END;
CREATE TRIGGER IF NOT EXISTS search_generation_file_delete AFTER DELETE ON files BEGIN
  INSERT INTO meta(key, value) VALUES ('index_generation', '1')
    ON CONFLICT(key) DO UPDATE SET value = CAST(value AS INTEGER) + 1;
END;
CREATE TRIGGER IF NOT EXISTS search_generation_orphan_reclaim AFTER DELETE ON messages
WHEN NOT EXISTS (SELECT 1 FROM sessions WHERE id = OLD.session_row_id) BEGIN
  INSERT INTO meta(key, value) VALUES ('index_generation', '1')
    ON CONFLICT(key) DO UPDATE SET value = CAST(value AS INTEGER) + 1;
END;
CREATE TRIGGER IF NOT EXISTS search_tool_purge_floor AFTER INSERT ON messages
WHEN NEW.role = 'tool' BEGIN
  INSERT INTO meta(key, value) VALUES ('tool_purge_floor_rowid', NEW.id - 1)
    ON CONFLICT(key) DO UPDATE SET
      value = MIN(CAST(value AS INTEGER), CAST(excluded.value AS INTEGER));
END;
";

const OWNED_OBJECTS: &[&str] = &[
    "messages_vocab",
    "search_generation_file_insert",
    "search_generation_file_update",
    "search_generation_file_delete",
    "search_generation_orphan_reclaim",
    "search_tool_purge_floor",
];
const VOCABULARY_SOURCE: &str = "messages_fts";

pub fn ensure_session_search_query_schema(db: &Connection) -> Result<(), HistoryError> {
    let mut probed: Vec<&str> = OWNED_OBJECTS.to_vec();
    probed.push(VOCABULARY_SOURCE);
    let placeholders = vec!["?"; probed.len()].join(",");
    let sql = format!("SELECT name FROM sqlite_master WHERE name IN ({placeholders})");
    let mut stmt = db.prepare(&sql)?;
    let present: HashSet<String> = stmt
        .query_map(params_from_iter(probed.iter().copied()), |row| row.get(0))?
        .collect::<rusqlite::Result<HashSet<String>>>()?;

    if !present.contains(VOCABULARY_SOURCE) {
        return Err(HistoryError::Invalid(
            "Session search index unavailable: missing messages_fts".to_string(),
        ));
    }
    if OWNED_OBJECTS.iter().any(|name| !present.contains(*name)) {
        db.execute_batch(QUERY_SCHEMA_SQL)?;
    }
    Ok(())
}

pub fn read_index_generation(db: &Connection) -> Result<i64, HistoryError> {
    let val: Option<String> = db
        .query_row(
            "SELECT value FROM meta WHERE key = ?",
            [GENERATION_KEY],
            |row| row.get(0),
        )
        .optional()?;
    Ok(val
        .and_then(|v| v.parse::<i64>().ok())
        .filter(|&n| n >= 0)
        .unwrap_or(0))
}

pub fn read_index_content_revision(db: &Connection, generation: i64) -> Result<i64, HistoryError> {
    let val: Option<String> = db
        .query_row(
            "SELECT value FROM meta WHERE key = ?",
            [MAINTENANCE_KEY],
            |row| row.get(0),
        )
        .optional()?;
    let maintenance = val
        .and_then(|v| v.parse::<i64>().ok())
        .filter(|&n| n >= 0)
        .unwrap_or(0);
    Ok(generation - maintenance)
}

pub fn read_index_incarnation(db: &Connection) -> Result<String, HistoryError> {
    let val: Option<String> = db
        .query_row(
            "SELECT value FROM meta WHERE key = ?",
            [INCARNATION_KEY],
            |row| row.get(0),
        )
        .optional()?;
    val.ok_or_else(|| HistoryError::Invalid("Session search index has no incarnation.".to_string()))
}

fn session_source_presence(
    db: &Connection,
    session_row_ids: &[i64],
) -> Result<HashMap<i64, SessionSearchSourcePresence>, HistoryError> {
    let mut presence: HashMap<i64, SessionSearchSourcePresence> = session_row_ids
        .iter()
        .map(|&id| (id, SessionSearchSourcePresence::Unverifiable))
        .collect();
    if session_row_ids.is_empty() {
        return Ok(presence);
    }
    let placeholders = vec!["?"; session_row_ids.len()].join(",");
    let sql = format!(
        "SELECT DISTINCT session_row_id FROM files WHERE session_row_id IN ({placeholders})"
    );
    let mut stmt = db.prepare(&sql)?;
    let rows = stmt.query_map(params_from_iter(session_row_ids.iter().copied()), |row| {
        row.get::<_, i64>(0)
    })?;
    for row in rows {
        presence.insert(row?, SessionSearchSourcePresence::Present);
    }
    Ok(presence)
}

pub struct SessionSearchEngine {
    db: Connection,
    candidate_limit: usize,
    retention_cutoff_ms: Option<f64>,
}

impl SessionSearchEngine {
    pub fn open(
        database_path: &Path,
        retention_cutoff_ms: Option<f64>,
        candidate_limit: Option<usize>,
    ) -> Result<Self, HistoryError> {
        let db = Connection::open_with_flags(
            database_path,
            OpenFlags::SQLITE_OPEN_READ_WRITE | OpenFlags::SQLITE_OPEN_NO_MUTEX,
        )?;
        db.busy_timeout(std::time::Duration::from_millis(5000))?;
        ensure_session_search_query_schema(&db)?;
        db.execute_batch(
            "CREATE VIRTUAL TABLE IF NOT EXISTS temp.session_search_vocab USING fts5vocab(main,messages_fts,'instance')",
        )?;
        db.pragma_update(None, "query_only", "ON")?;
        let limit = candidate_limit
            .unwrap_or(SESSION_SEARCH_CANDIDATE_LIMIT_DEFAULT)
            .min(SESSION_SEARCH_CANDIDATE_LIMIT_DEFAULT);
        Ok(Self {
            db,
            candidate_limit: limit,
            retention_cutoff_ms,
        })
    }

    pub fn generation(&self) -> Result<i64, HistoryError> {
        read_index_generation(&self.db)
    }

    pub fn search(
        &self,
        request: &SessionSearchRequest,
    ) -> Result<SessionSearchResponse, SessionSearchError> {
        self.db.execute_batch("BEGIN")?;
        match self.read_page(request) {
            Ok(resp) => {
                self.db.execute_batch("COMMIT")?;
                Ok(resp)
            }
            Err(err) => {
                let _ = self.db.execute_batch("ROLLBACK");
                Err(err)
            }
        }
    }

    fn read_page(
        &self,
        request: &SessionSearchRequest,
    ) -> Result<SessionSearchResponse, SessionSearchError> {
        let started = Instant::now();
        ensure_session_search_query_schema(&self.db)?;
        let generation = read_index_generation(&self.db)?;
        let incarnation = read_index_incarnation(&self.db)?;
        let scope = request.scope.unwrap_or(SessionSearchScope::All);
        let filters = request.filters.clone().unwrap_or_default();
        let sort = filters.sort.unwrap_or(SessionSearchSort::Relevance);
        let capped = slice_at_code_unit_limit(&request.query, SESSION_SEARCH_QUERY_MAX_LENGTH);
        let split = split_ai_vault_search_query(capped);
        let retrieval_scope = RetrievalScope {
            scope,
            filter: session_row_filter(&filters, self.retention_cutoff_ms),
            repo_terms: split.repo_terms.clone(),
            path_terms: split.path_terms.clone(),
            candidate_limit: self.candidate_limit,
        };
        let retrieval = SessionSearchRetrieval::new(&self.db)?;
        let page_key = session_search_page_key(request);
        let revision = read_index_content_revision(&self.db, generation)?;

        if let Some(cursor_str) = &request.cursor
            && let Some(frozen) = decode_ranked_session_search_cursor(
                cursor_str,
                generation,
                revision,
                &page_key,
                &incarnation,
            )?
        {
            let limit = resolve_session_search_limit(request.limit);
            let slice = hydrate_slice(&frozen, limit);
            let page = retrieval.hydrate(slice, &retrieval_scope, generation)?;
            return self.frozen_page(&frozen, &page, scope, limit, started, false);
        }

        let offset = match &request.cursor {
            Some(cursor_str) => {
                decode_session_search_cursor(cursor_str, generation, &page_key, &incarnation)?
            }
            None => 0,
        };

        let plan = plan_session_search_query(&split.text, None);
        let (ranked, retrieved, incomplete) = if plan.terms.is_empty() {
            if !split.has_operators() {
                (Vec::new(), None, false)
            } else {
                let (sessions, inc) = retrieval.recent(&retrieval_scope)?;
                (
                    rank_session_hits(sessions, &HashMap::new(), SessionSearchSort::Newest),
                    None,
                    inc,
                )
            }
        } else {
            let ret = retrieval.run(&plan, &retrieval_scope)?;
            let mut best: HashMap<i64, MessageRow> = HashMap::new();
            for row in &ret.rows {
                let replace = match best.get(&row.session_row_id) {
                    None => true,
                    Some(prev) => {
                        row.score > prev.score
                            || (row.score == prev.score && row.rowid < prev.rowid)
                    }
                };
                if replace {
                    best.insert(row.session_row_id, row.clone());
                }
            }
            let mut ranked = rank_session_hits(ret.sessions.clone(), &best, sort);
            let ranked_truncated = ranked.len() >= self.candidate_limit;
            ranked.truncate(self.candidate_limit);
            let inc = ret.incomplete || ranked_truncated;
            (ranked, Some(ret), inc)
        };

        let limit = resolve_session_search_limit(request.limit);
        let snapshot = SessionSearchRankedCursor {
            v: 2,
            i: incarnation,
            g: generation,
            r: revision,
            k: page_key,
            o: offset,
            hits: ranked
                .iter()
                .map(|entry| SessionSearchFrozenHit {
                    s: entry.session.id,
                    m: entry.message.as_ref().map(|m| m.rowid),
                    score: entry.score,
                    d: entry.duplicate_count,
                })
                .collect(),
            retrieval: retrieved.as_ref().map(|r| SessionSearchCursorRetrieval {
                plan: r.plan.clone(),
                route: r.route,
                repaired_terms: r.repaired_terms.clone(),
            }),
            incomplete,
            query_truncated: capped.len() < request.query.len() || plan.truncated,
        };
        let end = (offset + limit).min(ranked.len());
        let page_slice = if offset < end { &ranked[offset..end] } else { &[] };
        self.frozen_page(
            &snapshot,
            page_slice,
            scope,
            limit,
            started,
            request.cursor.is_some(),
        )
    }

    fn frozen_page(
        &self,
        frozen: &SessionSearchRankedCursor,
        page: &[RankedSession],
        scope: SessionSearchScope,
        limit: usize,
        started: Instant,
        legacy: bool,
    ) -> Result<SessionSearchResponse, SessionSearchError> {
        let hits = self.build_hits(page, scope, frozen.retrieval.as_ref())?;
        let next = frozen.o + limit;
        let has_more = next < frozen.hits.len();
        let cursor = if has_more {
            if legacy {
                Some(encode_session_search_cursor(
                    frozen.g,
                    next,
                    &frozen.k,
                    &frozen.i,
                ))
            } else {
                let mut next_cursor = frozen.clone();
                next_cursor.o = next;
                Some(encode_ranked_session_search_cursor(&next_cursor))
            }
        } else {
            None
        };

        let snippets_truncated = hits
            .iter()
            .filter(|h| h.evidence.as_ref().is_some_and(|e| e.snippet_truncated == Some(true)))
            .count();

        Ok(SessionSearchResponse {
            hits,
            planner: SessionSearchPlannerReport {
                route: frozen
                    .retrieval
                    .as_ref()
                    .map_or(SessionSearchRoute::Or, |r| r.route),
                repaired_terms: frozen
                    .retrieval
                    .as_ref()
                    .and_then(|r| r.repaired_terms.clone()),
                tier: scope,
            },
            page: SessionSearchPage { cursor, has_more },
            truncated: SessionSearchTruncation {
                candidates: frozen.incomplete,
                snippets: snippets_truncated,
                query: frozen.query_truncated,
            },
            generation: frozen.g,
            duration_ms: started.elapsed().as_secs_f64() * 1000.0,
        })
    }

    fn build_hits(
        &self,
        page: &[RankedSession],
        scope: SessionSearchScope,
        retrieval: Option<&SessionSearchCursorRetrieval>,
    ) -> Result<Vec<SessionSearchHit>, HistoryError> {
        let ids: Vec<i64> = page.iter().map(|e| e.session.id).collect();
        let presence = session_source_presence(&self.db, &ids)?;
        let mut hits = Vec::with_capacity(page.len());
        for entry in page {
            let snippet = match (&entry.message, retrieval) {
                (Some(msg), Some(ret)) => {
                    session_search_snippet(&self.db, scope, msg.rowid, &ret.plan, ret.route)
                }
                _ => SessionSearchSnippet::empty(),
            };
            let evidence = entry.message.as_ref().map(|msg| SessionSearchEvidence {
                role: msg.role.clone(),
                timestamp: msg.ts.clone(),
                snippet: snippet.text,
                snippet_truncated: if snippet.truncated { Some(true) } else { None },
            });
            hits.push(SessionSearchHit {
                agent: entry.session.agent.clone(),
                session_id: entry.session.session_id.clone(),
                file_path: entry.session.file_path.clone(),
                codex_home: entry.session.codex_home.clone(),
                title: entry.session.title.clone(),
                cwd: entry.session.cwd.clone(),
                branch: entry.session.branch.clone(),
                updated_at: entry.session.updated_at.clone(),
                message_count: entry.session.message_count,
                resume_command: entry.session.resume_command.clone(),
                score: entry.score,
                duplicate_count: if entry.duplicate_count > 1 {
                    Some(entry.duplicate_count)
                } else {
                    None
                },
                source: presence
                    .get(&entry.session.id)
                    .copied()
                    .unwrap_or(SessionSearchSourcePresence::Unverifiable),
                evidence,
            });
        }
        Ok(hits)
    }
}

pub type _RetrievedUnused = Retrieved;
pub type _PlanUnused = SessionSearchQueryPlan;
