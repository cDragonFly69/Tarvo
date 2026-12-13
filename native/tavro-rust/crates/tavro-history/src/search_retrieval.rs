use crate::HistoryError;
use crate::search_cursor::{SessionSearchFrozenHit, SessionSearchRankedCursor};
use crate::search_filter::{SessionRowFilter, matches_ai_vault_query_operators};
use crate::search_planner::{
    SessionSearchQueryPlan, and_expression, or_expression, phrase_expression,
    plan_session_search_query, scoped_expression,
};
use crate::search_ranking::{MessageRow, RankedSession, SessionRow};
use crate::search_typo::{SessionSearchTypoRepair, SessionSearchVocabularyBudget};
use crate::search_types::{
    SessionSearchCursorError, SessionSearchCursorRejection, SessionSearchRoute, SessionSearchScope,
};
use rusqlite::{Connection, OptionalExtension, Row, params_from_iter, types::Value as SqlValue};
use std::collections::{HashMap, HashSet};

const EXAMINED_POSTINGS_LIMIT: usize = 10_000;
pub const SESSION_SEARCH_MESSAGE_CANDIDATES: usize = 2000;
const RECENT_PAGE_ROWS: usize = 512;
const SESSION_ID_BATCH: usize = 500;
const RECENT_SCAN_FACTOR: usize = 20;

const FULL_WEIGHTS: &str = "3.0, 2.0, 1.0, 1.0";
const CONVERSATION_WEIGHTS: &str = "3.0, 2.0, 0.0, 0.0";

const SESSION_COLUMN_LIST: &str = "id, agent, session_id, file_path, codex_home, title, cwd, cwd_key, branch, created_at, updated_at, message_count, resume_command, content_hash, content_hash_count";

pub fn scoped_weights(scope: SessionSearchScope) -> &'static str {
    match scope {
        SessionSearchScope::All => FULL_WEIGHTS,
        SessionSearchScope::Conversation => CONVERSATION_WEIGHTS,
    }
}

pub struct RetrievalScope {
    pub scope: SessionSearchScope,
    pub filter: SessionRowFilter,
    pub repo_terms: Vec<String>,
    pub path_terms: Vec<String>,
    pub candidate_limit: usize,
}

impl RetrievalScope {
    pub fn matches_operators(&self, session: &SessionRow) -> bool {
        if self.repo_terms.is_empty() && self.path_terms.is_empty() {
            return true;
        }
        matches_ai_vault_query_operators(session, &self.repo_terms, &self.path_terms)
    }
}

pub struct Retrieved {
    pub sessions: Vec<SessionRow>,
    pub rows: Vec<MessageRow>,
    pub incomplete: bool,
    pub route: SessionSearchRoute,
    pub plan: SessionSearchQueryPlan,
    pub repaired_terms: Option<Vec<String>>,
}

struct PostingWindow {
    rows: Vec<MessageRow>,
    after: Option<i64>,
    complete: bool,
}

pub struct SessionSearchPostings<'a> {
    db: &'a Connection,
    scope: SessionSearchScope,
    remaining: usize,
    windows: HashMap<String, PostingWindow>,
    pub exhausted: bool,
    accepts_session: Box<dyn FnMut(i64) -> Result<bool, HistoryError> + 'a>,
}

impl<'a> SessionSearchPostings<'a> {
    pub fn new(
        db: &'a Connection,
        scope: SessionSearchScope,
        accepts_session: impl FnMut(i64) -> Result<bool, HistoryError> + 'a,
    ) -> Self {
        Self {
            db,
            scope,
            remaining: EXAMINED_POSTINGS_LIMIT,
            windows: HashMap::new(),
            exhausted: false,
            accepts_session: Box::new(accepts_session),
        }
    }

    fn examine_posting(&mut self) -> bool {
        if self.remaining == 0 {
            self.exhausted = true;
            return false;
        }
        self.remaining -= 1;
        true
    }

    pub fn matching_up_to(
        &mut self,
        expression: &str,
        limit: usize,
    ) -> Result<Vec<MessageRow>, HistoryError> {
        if !self.windows.contains_key(expression) {
            self.windows.insert(
                expression.to_string(),
                PostingWindow {
                    rows: Vec::new(),
                    after: None,
                    complete: false,
                },
            );
        }

        let already = self.windows[expression].rows.len();
        if already >= limit || self.windows[expression].complete || self.exhausted {
            return Ok(self.windows[expression]
                .rows
                .iter()
                .take(limit)
                .cloned()
                .collect());
        }

        let after = self.windows[expression].after;
        let sql = if after.is_none() {
            "SELECT rowid FROM messages_fts WHERE messages_fts MATCH ? ORDER BY rowid DESC"
        } else {
            "SELECT rowid FROM messages_fts WHERE messages_fts MATCH ? AND rowid < CAST(? AS INTEGER) ORDER BY rowid DESC"
        };
        let mut stmt = self.db.prepare(sql)?;
        let mut msg_stmt = self.db.prepare_cached(
            "SELECT m.id AS rowid, m.session_row_id, m.role, m.ts FROM messages m
             JOIN sessions s ON s.id = m.session_row_id WHERE m.id = ? AND m.role != 'tool'",
        )?;
        let mut scoped_stmt = self.db.prepare_cached(
            "SELECT rowid FROM messages_fts WHERE messages_fts MATCH ? AND rowid IN (SELECT ?)",
        )?;
        let scoped_expr = scoped_expression(self.scope, expression);

        let mut rows_iter = if let Some(after_id) = after {
            stmt.query(rusqlite::params![expression, after_id])?
        } else {
            stmt.query(rusqlite::params![expression])?
        };

        let mut hit_limit = false;
        let mut hit_exhausted = false;
        while let Some(posting) = rows_iter.next()? {
            if !self.examine_posting() {
                hit_exhausted = true;
                break;
            }
            let rowid: i64 = posting.get(0)?;
            self.windows.get_mut(expression).unwrap().after = Some(rowid);

            let msg_opt: Option<(i64, String, Option<String>)> = msg_stmt
                .query_row([rowid], |r| Ok((r.get(1)?, r.get(2)?, r.get(3)?)))
                .optional()?;
            let Some((session_row_id, role, ts)) = msg_opt else {
                continue;
            };
            if !(self.accepts_session)(session_row_id)? {
                continue;
            }
            if self.scope == SessionSearchScope::Conversation {
                let in_scope: Option<i64> = scoped_stmt
                    .query_row(rusqlite::params![scoped_expr, rowid], |r| r.get(0))
                    .optional()?;
                if in_scope.is_none() {
                    continue;
                }
            }
            let matched = MessageRow {
                rowid,
                session_row_id,
                role,
                ts,
                score: 0.0,
            };
            let window = self.windows.get_mut(expression).unwrap();
            window.rows.push(matched);
            if window.rows.len() >= limit {
                hit_limit = true;
                break;
            }
        }
        if !hit_limit && !hit_exhausted {
            self.windows.get_mut(expression).unwrap().complete = true;
        }

        Ok(self.windows[expression]
            .rows
            .iter()
            .take(limit)
            .cloned()
            .collect())
    }
}

fn map_session_row(row: &Row<'_>) -> rusqlite::Result<SessionRow> {
    Ok(SessionRow {
        id: row.get(0)?,
        agent: row.get(1)?,
        session_id: row.get(2)?,
        file_path: row.get(3)?,
        codex_home: row.get(4)?,
        title: row.get(5)?,
        cwd: row.get(6)?,
        cwd_key: row.get(7)?,
        branch: row.get(8)?,
        // created_at at index 9
        updated_at: row.get(10)?,
        message_count: row.get(11)?,
        resume_command: row.get(12)?,
        content_hash: row.get(13)?,
        content_hash_count: row.get(14)?,
    })
}

pub struct SessionSearchRetrieval<'a> {
    db: &'a Connection,
    typo_repair: SessionSearchTypoRepair<'a>,
}

impl<'a> SessionSearchRetrieval<'a> {
    pub fn new(db: &'a Connection) -> Result<Self, HistoryError> {
        let typo_repair = SessionSearchTypoRepair::new(db)?;
        Ok(Self { db, typo_repair })
    }

    pub fn run(
        &self,
        plan: &SessionSearchQueryPlan,
        scope: &RetrievalScope,
    ) -> Result<Retrieved, HistoryError> {
        let mut session_cache: HashMap<i64, Option<SessionRow>> = HashMap::new();
        let db = self.db;
        let mut postings = SessionSearchPostings::new(db, scope.scope, |id| {
            if let std::collections::hash_map::Entry::Vacant(entry) = session_cache.entry(id) {
                let loaded = load_sessions(db, &[id], scope)?;
                entry.insert(loaded.into_iter().next());
            }
            Ok(session_cache.get(&id).is_some_and(Option::is_some))
        });

        let mut incomplete = false;
        let exact = phrase_then_and(db, plan, scope, &mut postings, &mut incomplete)?;
        if let Some((rows, route)) = exact {
            let exhausted = postings.exhausted;
            drop(postings);
            let sessions = collect_sessions(&rows, &session_cache);
            return Ok(Retrieved {
                sessions,
                rows,
                incomplete: incomplete || exhausted,
                route,
                plan: plan.clone(),
                repaired_terms: None,
            });
        }

        let original_rows = match_expr(
            db,
            &or_expression(&plan.terms),
            scope,
            &mut postings,
            &mut incomplete,
        )?;
        let mut vocabulary = SessionSearchVocabularyBudget::new();
        let repaired = repair(
            &self.typo_repair,
            plan,
            scope.scope,
            &mut postings,
            &mut vocabulary,
        )?;

        let attempted = if let Some(rep) = &repaired {
            if let Some((rows, route)) =
                phrase_then_and(db, rep, scope, &mut postings, &mut incomplete)?
            {
                Some((rows, route))
            } else {
                let rows = match_expr(
                    db,
                    &or_expression(&rep.terms),
                    scope,
                    &mut postings,
                    &mut incomplete,
                )?;
                Some((rows, SessionSearchRoute::Or))
            }
        } else {
            None
        };

        let use_repaired = attempted
            .as_ref()
            .is_some_and(|(rows, _)| !rows.is_empty());
        let (rows, base_route, effective_plan, repaired_terms) = if use_repaired {
            let (rows, route) = attempted.unwrap();
            let rep = repaired.unwrap();
            let repaired_body = rep.body.clone();
            (rows, route.with_typo(), rep, Some(repaired_body))
        } else {
            (original_rows, SessionSearchRoute::Or, plan.clone(), None)
        };

        let exhausted = postings.exhausted;
        drop(postings);
        let sessions = collect_sessions(&rows, &session_cache);
        Ok(Retrieved {
            sessions,
            rows,
            incomplete: incomplete || exhausted || vocabulary.exhausted(),
            route: base_route,
            plan: effective_plan,
            repaired_terms,
        })
    }

    pub fn recent(
        &self,
        scope: &RetrievalScope,
    ) -> Result<(Vec<SessionRow>, bool), HistoryError> {
        let where_clause = if scope.filter.conditions.is_empty() {
            String::new()
        } else {
            format!("WHERE {}", scope.filter.conditions.join(" AND "))
        };
        let sql = format!(
            "SELECT {SESSION_COLUMN_LIST} FROM sessions {where_clause}
             ORDER BY updated_at DESC, id DESC LIMIT ? OFFSET ?"
        );
        let mut stmt = self.db.prepare(&sql)?;
        let ceiling = scope.candidate_limit * RECENT_SCAN_FACTOR;
        let mut sessions = Vec::new();
        let mut scanned = 0usize;
        let mut incomplete = false;

        while sessions.len() < scope.candidate_limit {
            if scanned >= ceiling {
                incomplete = true;
                break;
            }
            let mut params = scope.filter.values.clone();
            params.push(SqlValue::Integer(RECENT_PAGE_ROWS as i64));
            params.push(SqlValue::Integer(scanned as i64));

            let rows: Vec<SessionRow> = stmt
                .query_map(params_from_iter(params), map_session_row)?
                .collect::<rusqlite::Result<Vec<_>>>()?;
            if rows.is_empty() {
                break;
            }
            scanned += rows.len();
            for row in rows {
                if sessions.len() < scope.candidate_limit && scope.matches_operators(&row) {
                    sessions.push(row);
                }
            }
        }
        let truncated = incomplete || sessions.len() >= scope.candidate_limit;
        Ok((sessions, truncated))
    }

    pub fn hydrate(
        &self,
        hits: &[SessionSearchFrozenHit],
        scope: &RetrievalScope,
        generation: i64,
    ) -> Result<Vec<RankedSession>, SessionSearchError> {
        let session_ids: Vec<i64> = hits.iter().map(|h| h.s).collect();
        let loaded_sessions = load_sessions(self.db, &session_ids, scope)
            .map_err(SessionSearchError::History)?;
        let sessions: HashMap<i64, SessionRow> =
            loaded_sessions.into_iter().map(|s| (s.id, s)).collect();

        let msg_ids: Vec<i64> = hits.iter().filter_map(|h| h.m).collect();
        let mut messages: HashMap<i64, MessageRow> = HashMap::new();
        if !msg_ids.is_empty() {
            let placeholders = vec!["?"; msg_ids.len()].join(",");
            let sql = format!(
                "SELECT id AS rowid, session_row_id, role, ts FROM messages
                 WHERE id IN ({placeholders}) AND role != 'tool'"
            );
            let mut stmt = self
                .db
                .prepare(&sql)
                .map_err(|e| SessionSearchError::History(HistoryError::Sqlite(e)))?;
            let rows = stmt
                .query_map(params_from_iter(msg_ids.iter().copied()), |row| {
                    Ok(MessageRow {
                        rowid: row.get(0)?,
                        session_row_id: row.get(1)?,
                        role: row.get(2)?,
                        ts: row.get(3)?,
                        score: 0.0,
                    })
                })
                .map_err(|e| SessionSearchError::History(HistoryError::Sqlite(e)))?;
            for r in rows {
                let m = r.map_err(|e| SessionSearchError::History(HistoryError::Sqlite(e)))?;
                messages.insert(m.rowid, m);
            }
        }

        let mut out = Vec::with_capacity(hits.len());
        for hit in hits {
            let Some(session) = sessions.get(&hit.s).cloned() else {
                return Err(SessionSearchError::Cursor(SessionSearchCursorError::new(
                    SessionSearchCursorRejection::Malformed,
                    generation,
                    None,
                )));
            };
            let message = match hit.m {
                None => None,
                Some(mid) => {
                    let Some(m) = messages.get(&mid).cloned() else {
                        return Err(SessionSearchError::Cursor(SessionSearchCursorError::new(
                            SessionSearchCursorRejection::Malformed,
                            generation,
                            None,
                        )));
                    };
                    if m.session_row_id != hit.s {
                        return Err(SessionSearchError::Cursor(SessionSearchCursorError::new(
                            SessionSearchCursorRejection::Malformed,
                            generation,
                            None,
                        )));
                    }
                    Some(m)
                }
            };
            out.push(RankedSession {
                session,
                message,
                score: hit.score,
                duplicate_count: hit.d,
            });
        }
        Ok(out)
    }
}

#[derive(Debug)]
pub enum SessionSearchError {
    Cursor(SessionSearchCursorError),
    History(HistoryError),
}

impl From<HistoryError> for SessionSearchError {
    fn from(value: HistoryError) -> Self {
        Self::History(value)
    }
}

impl From<SessionSearchCursorError> for SessionSearchError {
    fn from(value: SessionSearchCursorError) -> Self {
        Self::Cursor(value)
    }
}

impl From<rusqlite::Error> for SessionSearchError {
    fn from(value: rusqlite::Error) -> Self {
        Self::History(HistoryError::Sqlite(value))
    }
}

pub fn hydrate_slice(cursor: &SessionSearchRankedCursor, limit: usize) -> &[SessionSearchFrozenHit] {
    let start = cursor.o.min(cursor.hits.len());
    let end = (cursor.o + limit).min(cursor.hits.len());
    &cursor.hits[start..end]
}

fn collect_sessions(
    rows: &[MessageRow],
    cache: &HashMap<i64, Option<SessionRow>>,
) -> Vec<SessionRow> {
    let mut seen = HashSet::new();
    let mut sessions = Vec::new();
    for row in rows {
        if seen.insert(row.session_row_id)
            && let Some(Some(session)) = cache.get(&row.session_row_id)
        {
            sessions.push(session.clone());
        }
    }
    sessions
}

fn load_sessions(
    db: &Connection,
    ids: &[i64],
    scope: &RetrievalScope,
) -> Result<Vec<SessionRow>, HistoryError> {
    let mut rows = Vec::new();
    for batch in ids.chunks(SESSION_ID_BATCH) {
        let placeholders = vec!["?"; batch.len()].join(",");
        let mut conditions = vec![format!("id IN ({placeholders})")];
        conditions.extend(scope.filter.candidate.conditions.iter().cloned());

        let sql = format!(
            "SELECT {SESSION_COLUMN_LIST} FROM sessions WHERE {}",
            conditions.join(" AND ")
        );
        let mut params: Vec<SqlValue> = batch.iter().map(|&id| SqlValue::Integer(id)).collect();
        params.extend(scope.filter.candidate.values.iter().cloned());

        let mut stmt = db.prepare(&sql)?;
        let fetched = stmt
            .query_map(params_from_iter(params), map_session_row)?
            .collect::<rusqlite::Result<Vec<_>>>()?;

        for row in fetched {
            if scope.filter.matches_scope(row.cwd_key.as_deref()) && scope.matches_operators(&row)
            {
                rows.push(row);
            }
        }
    }
    Ok(rows)
}

fn repair(
    typo_repair: &SessionSearchTypoRepair<'_>,
    plan: &SessionSearchQueryPlan,
    scope: SessionSearchScope,
    postings: &mut SessionSearchPostings<'_>,
    vocabulary: &mut SessionSearchVocabularyBudget,
) -> Result<Option<SessionSearchQueryPlan>, HistoryError> {
    let mut changed = false;
    let repairable: HashSet<String> = plan.body.iter().map(|t| t.to_lowercase()).collect();
    let mut phrase = Vec::with_capacity(plan.phrase.len());
    for token in &plan.phrase {
        if !repairable.contains(&token.to_lowercase()) {
            phrase.push(token.clone());
            continue;
        }
        if let Some(fix) = typo_repair.correct(token, scope, postings, vocabulary)?
            && fix != token.to_lowercase()
        {
            changed = true;
            phrase.push(fix);
            continue;
        }
        phrase.push(token.clone());
    }
    if changed {
        Ok(Some(plan_session_search_query(
            &phrase.join(" "),
            Some(plan.literal),
        )))
    } else {
        Ok(None)
    }
}

fn phrase_then_and(
    db: &Connection,
    plan: &SessionSearchQueryPlan,
    scope: &RetrievalScope,
    postings: &mut SessionSearchPostings<'_>,
    incomplete: &mut bool,
) -> Result<Option<(Vec<MessageRow>, SessionSearchRoute)>, HistoryError> {
    let tokens = &plan.phrase;
    if tokens.is_empty() || (tokens.len() < 2 && !plan.literal) {
        return Ok(None);
    }
    let phrase = match_expr(
        db,
        &phrase_expression(tokens),
        scope,
        postings,
        incomplete,
    )?;
    if !phrase.is_empty() {
        return Ok(Some((phrase, SessionSearchRoute::Phrase)));
    }
    if tokens.len() < 2 {
        return Ok(None);
    }
    let and = match_expr(db, &and_expression(tokens), scope, postings, incomplete)?;
    if !and.is_empty() {
        Ok(Some((and, SessionSearchRoute::And)))
    } else {
        Ok(None)
    }
}

fn match_expr(
    db: &Connection,
    expression: &str,
    scope: &RetrievalScope,
    postings: &mut SessionSearchPostings<'_>,
    incomplete: &mut bool,
) -> Result<Vec<MessageRow>, HistoryError> {
    let mut rows = postings.matching_up_to(expression, SESSION_SEARCH_MESSAGE_CANDIDATES)?;
    if rows.len() >= SESSION_SEARCH_MESSAGE_CANDIDATES {
        *incomplete = true;
    }
    if rows.is_empty() {
        return Ok(rows);
    }
    let min_id = rows.iter().map(|r| r.rowid).min().unwrap();
    let max_id = rows.iter().map(|r| r.rowid).max().unwrap();

    let sql = format!(
        "SELECT rowid, -bm25(messages_fts, {}) AS score
         FROM messages_fts WHERE messages_fts MATCH ?
         AND rowid >= CAST(? AS INTEGER) AND rowid <= CAST(? AS INTEGER)",
        scoped_weights(scope.scope)
    );
    let mut stmt = db.prepare_cached(&sql)?;
    let scoped = scoped_expression(scope.scope, expression);
    let mut score_map: HashMap<i64, f64> = HashMap::with_capacity(rows.len());
    let mut score_rows = stmt.query(rusqlite::params![scoped, min_id, max_id])?;
    while let Some(r) = score_rows.next()? {
        let rowid: i64 = r.get(0)?;
        let score: f64 = r.get(1)?;
        score_map.insert(rowid, score);
    }
    for row in &mut rows {
        if let Some(&score) = score_map.get(&row.rowid) {
            row.score = score;
        }
    }
    Ok(rows)
}
