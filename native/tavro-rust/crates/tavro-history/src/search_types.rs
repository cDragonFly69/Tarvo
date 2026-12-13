use serde::{Deserialize, Serialize};

pub const SESSION_SEARCH_QUERY_MAX_LENGTH: usize = 512;
pub const SESSION_SEARCH_SNIPPET_MARK_OPEN: &str = "[[";
pub const SESSION_SEARCH_SNIPPET_MARK_CLOSE: &str = "]]";

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "lowercase")]
pub enum SessionSearchScope {
    Conversation,
    #[default]
    All,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "lowercase")]
pub enum SessionSearchSort {
    #[default]
    Relevance,
    Newest,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum SessionSearchRoute {
    #[serde(rename = "phrase")]
    Phrase,
    #[serde(rename = "and")]
    And,
    #[serde(rename = "or")]
    Or,
    #[serde(rename = "typo+phrase")]
    TypoPhrase,
    #[serde(rename = "typo+and")]
    TypoAnd,
    #[serde(rename = "typo+or")]
    TypoOr,
}

impl SessionSearchRoute {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Phrase => "phrase",
            Self::And => "and",
            Self::Or => "or",
            Self::TypoPhrase => "typo+phrase",
            Self::TypoAnd => "typo+and",
            Self::TypoOr => "typo+or",
        }
    }

    pub fn with_typo(self) -> Self {
        match self {
            Self::Phrase | Self::TypoPhrase => Self::TypoPhrase,
            Self::And | Self::TypoAnd => Self::TypoAnd,
            Self::Or | Self::TypoOr => Self::TypoOr,
        }
    }

    pub fn ends_with_phrase(self) -> bool {
        matches!(self, Self::Phrase | Self::TypoPhrase)
    }

    pub fn ends_with_and(self) -> bool {
        matches!(self, Self::And | Self::TypoAnd)
    }
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionSearchFilters {
    pub agents: Option<Vec<String>>,
    pub scope_paths: Option<Vec<String>>,
    pub since: Option<String>,
    pub sort: Option<SessionSearchSort>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionSearchRequest {
    pub query: String,
    pub scope: Option<SessionSearchScope>,
    pub limit: Option<i64>,
    pub cursor: Option<String>,
    pub filters: Option<SessionSearchFilters>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum SessionSearchSourcePresence {
    Present,
    Unverifiable,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionSearchEvidence {
    pub role: String,
    pub timestamp: Option<String>,
    pub snippet: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub snippet_truncated: Option<bool>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionSearchHit {
    pub agent: String,
    pub session_id: String,
    pub file_path: String,
    pub codex_home: Option<String>,
    pub title: String,
    pub cwd: Option<String>,
    pub branch: Option<String>,
    pub updated_at: Option<String>,
    pub message_count: i64,
    pub resume_command: String,
    pub score: f64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub duplicate_count: Option<usize>,
    pub source: SessionSearchSourcePresence,
    pub evidence: Option<SessionSearchEvidence>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionSearchPlannerReport {
    pub route: SessionSearchRoute,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub repaired_terms: Option<Vec<String>>,
    pub tier: SessionSearchScope,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionSearchPage {
    pub cursor: Option<String>,
    pub has_more: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionSearchTruncation {
    pub candidates: bool,
    pub snippets: usize,
    pub query: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionSearchResponse {
    pub hits: Vec<SessionSearchHit>,
    pub planner: SessionSearchPlannerReport,
    pub page: SessionSearchPage,
    pub truncated: SessionSearchTruncation,
    pub generation: i64,
    pub duration_ms: f64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum SessionSearchCursorRejection {
    #[serde(rename = "stale-generation")]
    StaleGeneration,
    #[serde(rename = "different-query")]
    DifferentQuery,
    #[serde(rename = "malformed")]
    Malformed,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionSearchCursorError {
    pub rejection: SessionSearchCursorRejection,
    pub actual_generation: i64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub expected_generation: Option<i64>,
}

impl SessionSearchCursorError {
    pub fn new(
        rejection: SessionSearchCursorRejection,
        actual_generation: i64,
        expected_generation: Option<i64>,
    ) -> Self {
        Self {
            rejection,
            actual_generation,
            expected_generation,
        }
    }
}

pub const SESSION_SEARCH_LIMIT_DEFAULT: i64 = 20;
pub const SESSION_SEARCH_LIMIT_MAX: i64 = 100;

pub fn resolve_session_search_limit(limit: Option<i64>) -> usize {
    let requested = limit.unwrap_or(SESSION_SEARCH_LIMIT_DEFAULT);
    requested.clamp(1, SESSION_SEARCH_LIMIT_MAX) as usize
}

/// Slice a string at a UTF-16 code unit limit without splitting a surrogate pair.
pub fn slice_at_code_unit_limit(text: &str, max_units: usize) -> &str {
    if text.len() <= max_units {
        return text;
    }
    let mut units = 0usize;
    let mut end = 0usize;
    for (idx, ch) in text.char_indices() {
        let ch_units = ch.len_utf16();
        if units + ch_units > max_units {
            break;
        }
        units += ch_units;
        end = idx + ch.len_utf8();
    }
    &text[..end]
}
