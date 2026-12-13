use crate::search_planner::{
    SessionSearchQueryPlan, and_expression, or_expression, phrase_expression, scoped_expression,
};
use crate::search_types::{
    SESSION_SEARCH_SNIPPET_MARK_CLOSE, SESSION_SEARCH_SNIPPET_MARK_OPEN, SessionSearchRoute,
    SessionSearchScope,
};
use rusqlite::Connection;

const MARK_OPEN: char = '\u{E000}';
const MARK_CLOSE: char = '\u{E001}';
const SNIPPET_TOKENS: usize = 12;
const SNIPPET_MAX_CHARS: usize = 512;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SessionSearchSnippet {
    pub text: String,
    pub truncated: bool,
}

impl SessionSearchSnippet {
    pub fn empty() -> Self {
        Self {
            text: String::new(),
            truncated: false,
        }
    }
}

pub fn session_search_snippet(
    db: &Connection,
    scope: SessionSearchScope,
    rowid: i64,
    plan: &SessionSearchQueryPlan,
    route: SessionSearchRoute,
) -> SessionSearchSnippet {
    let columns = [0, 1, 2, -1];
    let select = columns
        .iter()
        .enumerate()
        .map(|(index, column)| {
            format!(
                "snippet(messages_fts, {column}, '{MARK_OPEN}', '{MARK_CLOSE}', '…', {SNIPPET_TOKENS}) AS c{index}, \
                 snippet(messages_fts, {column}, '', '', '…', {SNIPPET_TOKENS}) AS p{index}"
            )
        })
        .collect::<Vec<_>>()
        .join(", ");

    let sql = format!(
        "SELECT {select} FROM messages_fts
         JOIN messages m ON m.id = messages_fts.rowid
         JOIN sessions s ON s.id = m.session_row_id
         WHERE messages_fts MATCH ? AND messages_fts.rowid IN (SELECT ?)"
    );
    let expr = scoped_expression(scope, &route_expression(plan, route));

    let Ok(mut stmt) = db.prepare(&sql) else {
        return SessionSearchSnippet::empty();
    };
    let Ok(row_vals) = stmt.query_row(rusqlite::params![expr, rowid], |row| {
        let mut pairs = Vec::with_capacity(columns.len());
        for i in 0..columns.len() {
            let c: String = row.get(i * 2)?;
            let p: String = row.get(i * 2 + 1)?;
            pairs.push((c, p));
        }
        Ok(pairs)
    }) else {
        return SessionSearchSnippet::empty();
    };

    for (marked, plain) in row_vals {
        if marked != plain {
            if let Some(pieces) = split_marks(&marked, &plain) {
                return render_snippet(&pieces);
            }
            return SessionSearchSnippet::empty();
        }
    }
    SessionSearchSnippet::empty()
}

fn route_expression(plan: &SessionSearchQueryPlan, route: SessionSearchRoute) -> String {
    if route.ends_with_phrase() {
        phrase_expression(&plan.phrase)
    } else if route.ends_with_and() {
        and_expression(&plan.phrase)
    } else {
        or_expression(&plan.terms)
    }
}

enum SnippetPiece {
    Text(String),
    Mark(char),
}

fn split_marks(marked: &str, plain: &str) -> Option<Vec<SnippetPiece>> {
    let mut pieces = Vec::new();
    let rest: Vec<char> = plain.chars().collect();
    let mut at = 0;
    let mut run = String::new();
    for point in marked.chars() {
        if at < rest.len() && point == rest[at] {
            run.push(point);
            at += 1;
            continue;
        }
        if point != MARK_OPEN && point != MARK_CLOSE {
            return None;
        }
        pieces.push(SnippetPiece::Text(std::mem::take(&mut run)));
        pieces.push(SnippetPiece::Mark(point));
    }
    if at != rest.len() {
        return None;
    }
    pieces.push(SnippetPiece::Text(run));
    Some(pieces)
}

fn render_snippet(pieces: &[SnippetPiece]) -> SessionSearchSnippet {
    let mut text = String::new();
    let mut shown = 0usize;
    let mut opened_at: Option<usize> = None;
    for piece in pieces {
        match piece {
            SnippetPiece::Mark(ch) => {
                let open = *ch == MARK_OPEN;
                opened_at = if open { Some(text.len()) } else { None };
                text.push_str(if open {
                    SESSION_SEARCH_SNIPPET_MARK_OPEN
                } else {
                    SESSION_SEARCH_SNIPPET_MARK_CLOSE
                });
            }
            SnippetPiece::Text(val) => {
                let points: Vec<char> = val.chars().collect();
                if shown + points.len() <= SNIPPET_MAX_CHARS {
                    shown += points.len();
                    text.push_str(val);
                    continue;
                }
                let take = SNIPPET_MAX_CHARS - shown;
                for ch in points.into_iter().take(take) {
                    text.push(ch);
                }
                if let Some(cut) = opened_at {
                    text.truncate(cut);
                }
                return SessionSearchSnippet {
                    text,
                    truncated: true,
                };
            }
        }
    }
    SessionSearchSnippet {
        text,
        truncated: false,
    }
}
