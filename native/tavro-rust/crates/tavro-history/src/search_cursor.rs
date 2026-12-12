use crate::search_planner::SessionSearchQueryPlan;
use crate::search_types::{
    SessionSearchCursorError, SessionSearchCursorRejection, SessionSearchRequest,
    SessionSearchRoute, SessionSearchScope, SessionSearchSort, SESSION_SEARCH_QUERY_MAX_LENGTH,
};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::HashSet;

pub const SESSION_SEARCH_MAX_CANDIDATES: usize = 600;
const PREFIX: &str = "ss2.";
const MAX_CURSOR_CHARS: usize = 256 * 1024;
const MAX_TOKENS: usize = 64;

#[derive(Debug, Serialize, Deserialize)]
struct LegacyCursorPayload {
    i: String,
    g: i64,
    o: usize,
    k: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionSearchFrozenHit {
    pub s: i64,
    pub m: Option<i64>,
    pub score: f64,
    pub d: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionSearchCursorRetrieval {
    pub route: SessionSearchRoute,
    pub plan: SessionSearchQueryPlan,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub repaired_terms: Option<Vec<String>>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionSearchRankedCursor {
    pub v: u32,
    pub i: String,
    pub g: i64,
    pub r: i64,
    pub k: String,
    pub o: usize,
    pub hits: Vec<SessionSearchFrozenHit>,
    pub retrieval: Option<SessionSearchCursorRetrieval>,
    pub incomplete: bool,
    pub query_truncated: bool,
}

const B64URL_ALPHABET: &[u8; 64] =
    b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";

pub fn encode_base64url(input: &[u8]) -> String {
    let mut out = String::with_capacity((input.len() * 4).div_ceil(3));
    let mut i = 0;
    while i + 3 <= input.len() {
        let n = ((input[i] as u32) << 16) | ((input[i + 1] as u32) << 8) | (input[i + 2] as u32);
        out.push(B64URL_ALPHABET[((n >> 18) & 63) as usize] as char);
        out.push(B64URL_ALPHABET[((n >> 12) & 63) as usize] as char);
        out.push(B64URL_ALPHABET[((n >> 6) & 63) as usize] as char);
        out.push(B64URL_ALPHABET[(n & 63) as usize] as char);
        i += 3;
    }
    let rem = input.len() - i;
    if rem == 1 {
        let n = (input[i] as u32) << 16;
        out.push(B64URL_ALPHABET[((n >> 18) & 63) as usize] as char);
        out.push(B64URL_ALPHABET[((n >> 12) & 63) as usize] as char);
    } else if rem == 2 {
        let n = ((input[i] as u32) << 16) | ((input[i + 1] as u32) << 8);
        out.push(B64URL_ALPHABET[((n >> 18) & 63) as usize] as char);
        out.push(B64URL_ALPHABET[((n >> 12) & 63) as usize] as char);
        out.push(B64URL_ALPHABET[((n >> 6) & 63) as usize] as char);
    }
    out
}

pub fn decode_base64url(input: &str) -> Option<Vec<u8>> {
    let trimmed = input.trim_end_matches('=');
    let mut out = Vec::with_capacity((trimmed.len() * 3) / 4);
    let mut buf = 0u32;
    let mut bits = 0u8;
    for b in trimmed.bytes() {
        let val = match b {
            b'A'..=b'Z' => b - b'A',
            b'a'..=b'z' => b - b'a' + 26,
            b'0'..=b'9' => b - b'0' + 52,
            b'-' | b'+' => 62,
            b'_' | b'/' => 63,
            _ => return None,
        };
        buf = (buf << 6) | (val as u32);
        bits += 6;
        if bits >= 8 {
            bits -= 8;
            out.push(((buf >> bits) & 0xff) as u8);
        }
    }
    if bits > 0 && (buf & ((1 << bits) - 1)) != 0 {
        return None;
    }
    Some(out)
}

pub fn session_search_page_key(request: &SessionSearchRequest) -> String {
    let filters = request.filters.as_ref();
    let scope = match request.scope.unwrap_or(SessionSearchScope::All) {
        SessionSearchScope::All => "all",
        SessionSearchScope::Conversation => "conversation",
    };
    let sort = match filters.and_then(|f| f.sort).unwrap_or(SessionSearchSort::Relevance) {
        SessionSearchSort::Relevance => "relevance",
        SessionSearchSort::Newest => "newest",
    };
    let since = filters.and_then(|f| f.since.as_deref());
    let mut agents = filters
        .and_then(|f| f.agents.as_ref())
        .cloned()
        .unwrap_or_default();
    agents.sort();
    let mut scope_paths = filters
        .and_then(|f| f.scope_paths.as_ref())
        .cloned()
        .unwrap_or_default();
    scope_paths.sort();

    let identity = serde_json::json!([
        request.query,
        scope,
        sort,
        since,
        agents,
        scope_paths,
    ]);
    let serialized = serde_json::to_string(&identity).unwrap_or_default();
    let digest = Sha256::digest(serialized.as_bytes());
    let encoded = encode_base64url(&digest);
    encoded.chars().take(16).collect()
}

pub fn encode_session_search_cursor(
    generation: i64,
    offset: usize,
    key: &str,
    incarnation: &str,
) -> String {
    let payload = LegacyCursorPayload {
        i: incarnation.to_string(),
        g: generation,
        o: offset,
        k: key.to_string(),
    };
    let json = serde_json::to_vec(&payload).unwrap_or_default();
    encode_base64url(&json)
}

pub fn decode_session_search_cursor(
    cursor: &str,
    generation: i64,
    key: &str,
    incarnation: &str,
) -> Result<usize, SessionSearchCursorError> {
    let bytes = decode_base64url(cursor)
        .ok_or_else(|| SessionSearchCursorError::new(SessionSearchCursorRejection::Malformed, generation, None))?;
    let val: serde_json::Value = serde_json::from_slice(&bytes)
        .map_err(|_| SessionSearchCursorError::new(SessionSearchCursorRejection::Malformed, generation, None))?;
    let obj = val
        .as_object()
        .ok_or_else(|| SessionSearchCursorError::new(SessionSearchCursorRejection::Malformed, generation, None))?;

    let claimed = obj
        .get("g")
        .and_then(|v| v.as_i64())
        .filter(|&g| g >= 0);
    let offset = obj
        .get("o")
        .and_then(|v| v.as_u64())
        .and_then(|o| usize::try_from(o).ok());
    let k = obj.get("k").and_then(|v| v.as_str());
    let i = obj.get("i").and_then(|v| v.as_str());

    let (Some(claimed), Some(offset), Some(k)) = (claimed, offset, k) else {
        return Err(SessionSearchCursorError::new(
            SessionSearchCursorRejection::Malformed,
            generation,
            claimed,
        ));
    };

    if claimed != generation {
        return Err(SessionSearchCursorError::new(
            SessionSearchCursorRejection::StaleGeneration,
            generation,
            Some(claimed),
        ));
    }
    if i != Some(incarnation) {
        return Err(SessionSearchCursorError::new(
            SessionSearchCursorRejection::StaleGeneration,
            generation,
            Some(claimed),
        ));
    }
    if k != key {
        return Err(SessionSearchCursorError::new(
            SessionSearchCursorRejection::DifferentQuery,
            generation,
            Some(claimed),
        ));
    }
    Ok(offset)
}

pub fn encode_ranked_session_search_cursor(cursor: &SessionSearchRankedCursor) -> String {
    let json = serde_json::to_vec(cursor).unwrap_or_default();
    format!("{PREFIX}{}", encode_base64url(&json))
}

pub fn decode_ranked_session_search_cursor(
    raw: &str,
    generation: i64,
    revision: i64,
    key: &str,
    incarnation: &str,
) -> Result<Option<SessionSearchRankedCursor>, SessionSearchCursorError> {
    let Some(rest) = raw.strip_prefix(PREFIX) else {
        return Ok(None);
    };
    if raw.len() > MAX_CURSOR_CHARS {
        return Err(SessionSearchCursorError::new(
            SessionSearchCursorRejection::Malformed,
            generation,
            None,
        ));
    }
    let bytes = decode_base64url(rest).ok_or_else(|| {
        SessionSearchCursorError::new(SessionSearchCursorRejection::Malformed, generation, None)
    })?;
    let cursor: SessionSearchRankedCursor = serde_json::from_slice(&bytes).map_err(|_| {
        SessionSearchCursorError::new(SessionSearchCursorRejection::Malformed, generation, None)
    })?;

    if !validate_ranked_cursor(&cursor) {
        return Err(SessionSearchCursorError::new(
            SessionSearchCursorRejection::Malformed,
            generation,
            None,
        ));
    }

    if cursor.o >= cursor.hits.len() {
        return Err(SessionSearchCursorError::new(
            SessionSearchCursorRejection::Malformed,
            generation,
            Some(cursor.g),
        ));
    }
    let mut seen_sessions = HashSet::with_capacity(cursor.hits.len());
    for hit in &cursor.hits {
        if !seen_sessions.insert(hit.s) {
            return Err(SessionSearchCursorError::new(
                SessionSearchCursorRejection::Malformed,
                generation,
                Some(cursor.g),
            ));
        }
    }

    if cursor.r != revision || cursor.i != incarnation {
        return Err(SessionSearchCursorError::new(
            SessionSearchCursorRejection::StaleGeneration,
            generation,
            Some(cursor.g),
        ));
    }
    if cursor.k != key {
        return Err(SessionSearchCursorError::new(
            SessionSearchCursorRejection::DifferentQuery,
            generation,
            Some(cursor.g),
        ));
    }
    Ok(Some(cursor))
}

fn validate_ranked_cursor(cursor: &SessionSearchRankedCursor) -> bool {
    if cursor.v != 2
        || cursor.i.is_empty()
        || cursor.i.len() > 128
        || cursor.g < 0
        || cursor.k.len() > 128
        || cursor.hits.len() > SESSION_SEARCH_MAX_CANDIDATES
    {
        return false;
    }
    for hit in &cursor.hits {
        if hit.s <= 0
            || hit.m.is_some_and(|m| m <= 0)
            || !hit.score.is_finite()
            || hit.d == 0
            || hit.d > SESSION_SEARCH_MAX_CANDIDATES
        {
            return false;
        }
    }
    if let Some(retrieval) = &cursor.retrieval {
        if retrieval.plan.terms.len() > MAX_TOKENS
            || retrieval.plan.body.len() > MAX_TOKENS
            || retrieval.plan.phrase.len() > MAX_TOKENS
            || retrieval.plan.terms.iter().any(|t| t.len() > SESSION_SEARCH_QUERY_MAX_LENGTH)
            || retrieval.plan.body.iter().any(|t| t.len() > SESSION_SEARCH_QUERY_MAX_LENGTH)
            || retrieval.plan.phrase.iter().any(|t| t.len() > SESSION_SEARCH_QUERY_MAX_LENGTH)
        {
            return false;
        }
        if let Some(repaired) = &retrieval.repaired_terms
            && (repaired.len() > MAX_TOKENS
                || repaired.iter().any(|t| t.len() > SESSION_SEARCH_QUERY_MAX_LENGTH))
        {
            return false;
        }
    }
    true
}
