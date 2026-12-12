use crate::search_types::SessionSearchSort;
use std::collections::HashMap;

const LENGTH_PRIOR: f64 = 0.02;
const CONTENT_HASH_MIN_MESSAGES: i64 = 2;

#[derive(Debug, Clone)]
pub struct SessionRow {
    pub id: i64,
    pub agent: String,
    pub session_id: String,
    pub file_path: String,
    pub codex_home: Option<String>,
    pub title: String,
    pub cwd: Option<String>,
    pub cwd_key: Option<String>,
    pub branch: Option<String>,
    pub updated_at: Option<String>,
    pub message_count: i64,
    pub resume_command: String,
    pub content_hash: Option<String>,
    pub content_hash_count: i64,
}

#[derive(Debug, Clone)]
pub struct MessageRow {
    pub rowid: i64,
    pub score: f64,
    pub session_row_id: i64,
    pub role: String,
    pub ts: Option<String>,
}

#[derive(Debug, Clone)]
pub struct RankedSession {
    pub session: SessionRow,
    pub message: Option<MessageRow>,
    pub score: f64,
    pub duplicate_count: usize,
}

pub fn is_collapsible_content_hash(hash: Option<&str>, count: i64) -> Option<&str> {
    if count >= CONTENT_HASH_MIN_MESSAGES {
        hash
    } else {
        None
    }
}

pub fn rank_session_hits(
    sessions: Vec<SessionRow>,
    matches: &HashMap<i64, MessageRow>,
    sort: SessionSearchSort,
) -> Vec<RankedSession> {
    let scored: Vec<RankedSession> = sessions
        .into_iter()
        .map(|session| {
            let message = matches.get(&session.id).cloned();
            let msg_score = message.as_ref().map_or(0.0, |m| m.score);
            let prior = LENGTH_PRIOR * (1.0 + session.message_count.max(0) as f64).ln();
            RankedSession {
                session,
                message,
                score: msg_score - prior,
                duplicate_count: 1,
            }
        })
        .collect();

    let mut collapsed = collapse_forks(scored);
    collapsed.sort_by(|left, right| {
        if sort != SessionSearchSort::Newest {
            let score_cmp = right
                .score
                .partial_cmp(&left.score)
                .unwrap_or(std::cmp::Ordering::Equal);
            if score_cmp != std::cmp::Ordering::Equal {
                return score_cmp;
            }
        }
        let left_ts = left.session.updated_at.as_deref().unwrap_or("");
        let right_ts = right.session.updated_at.as_deref().unwrap_or("");
        let ts_cmp = right_ts.cmp(left_ts);
        if ts_cmp != std::cmp::Ordering::Equal {
            return ts_cmp;
        }
        left.session.id.cmp(&right.session.id)
    });
    collapsed
}

fn collapse_forks(scored: Vec<RankedSession>) -> Vec<RankedSession> {
    let mut order: Vec<String> = Vec::new();
    let mut groups: HashMap<String, Vec<RankedSession>> = HashMap::new();
    for entry in scored {
        let key = match is_collapsible_content_hash(
            entry.session.content_hash.as_deref(),
            entry.session.content_hash_count,
        ) {
            Some(hash) => format!("hash:{hash}"),
            None => format!("session:{}", entry.session.id),
        };
        if let Some(group) = groups.get_mut(&key) {
            group.push(entry);
        } else {
            order.push(key.clone());
            groups.insert(key, vec![entry]);
        }
    }

    let mut collapsed = Vec::with_capacity(order.len());
    for key in order {
        let mut group = groups.remove(&key).unwrap_or_default();
        if group.len() == 1 {
            collapsed.push(group.pop().unwrap());
            continue;
        }
        let count = group.len();
        let mut iter = group.into_iter();
        let mut best = iter.next().unwrap();
        for entry in iter {
            if is_newer(&entry, &best) {
                best = entry;
            }
        }
        best.duplicate_count = count;
        collapsed.push(best);
    }
    collapsed
}

fn is_newer(entry: &RankedSession, best: &RankedSession) -> bool {
    let entry_ts = entry.session.updated_at.as_deref().unwrap_or("");
    let best_ts = best.session.updated_at.as_deref().unwrap_or("");
    match entry_ts.cmp(best_ts) {
        std::cmp::Ordering::Equal => entry.score > best.score,
        ord => ord == std::cmp::Ordering::Greater,
    }
}
