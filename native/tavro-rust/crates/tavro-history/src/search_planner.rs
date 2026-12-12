use crate::search_types::SessionSearchScope;
use regex::Regex;
use serde::{Deserialize, Serialize};
use std::collections::HashSet;
use std::sync::OnceLock;

const MAX_BODY_TERMS: usize = 48;
const MAX_TERMS: usize = 64;
const MIN_TOKEN: usize = 3;
const MAX_TOKEN: usize = 120;
const MIN_PIECE: usize = 2;

const STOP_WORDS: &[&str] = &[
    "a", "an", "and", "are", "as", "at", "be", "but", "by", "for", "from", "how", "i", "if",
    "in", "into", "is", "it", "its", "of", "on", "or", "that", "the", "this", "to", "was",
    "were", "what", "when", "where", "which", "who", "why", "with", "you", "your", "we", "my",
    "me", "do", "does", "did", "not", "no", "can", "could", "should", "would", "about", "our",
    "us", "they", "them", "there", "their", "has", "have", "had", "been", "being", "so", "such",
    "then", "than", "these", "those", "there's", "im", "ive", "dont",
];

fn stop_words() -> &'static HashSet<&'static str> {
    static SET: OnceLock<HashSet<&'static str>> = OnceLock::new();
    SET.get_or_init(|| STOP_WORDS.iter().copied().collect())
}

fn index_token_re() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| Regex::new(r"[\p{L}\p{N}\p{M}\p{Co}_./+-]+").unwrap())
}

fn non_punct_re() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| Regex::new(r"[\p{L}\p{N}\p{Co}]").unwrap())
}

fn literal_re() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| {
        Regex::new(concat!(
            r"[A-Za-z0-9_]*[a-z][A-Z][A-Za-z0-9_]*|",
            r"\b[A-Z][A-Z0-9]{2,}(_[A-Z0-9]+)+\b|",
            r"\b\w{2,}[._]\w{2,}\b|",
            r"\b[\w.-]+/[\w/.-]+\b|",
            r"\b\w+\.(ts|tsx|js|jsx|py|rs|go|json|md|sh|yml|yaml|toml|c|cc|h|java|sql)\b|",
            r"#\d{3,}|",
            r"\b[A-Z]{2,6}-\d{2,}\b|",
            r"[(){};=]|::|->|--\w|",
            r"\b(Error|Exception|Traceback|error:|warning:)\b",
        ))
        .unwrap()
    })
}

fn quoted_re() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| Regex::new(r#""[^"]{3,}"|'[^']{3,}'"#).unwrap())
}

fn raw_token_re() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| Regex::new(r"[A-Za-z0-9_./-]+").unwrap())
}

fn interesting_re() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| Regex::new(r"[_./-]|[a-z0-9][A-Z]|^[A-Z]{2,}[0-9_]*$").unwrap())
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SessionSearchQueryPlan {
    pub literal: bool,
    pub truncated: bool,
    pub terms: Vec<String>,
    pub body: Vec<String>,
    pub phrase: Vec<String>,
}

pub fn is_literal_query(query: &str) -> bool {
    quoted_re().is_match(query) || literal_re().is_match(query)
}

pub fn index_tokens(query: &str, limit: usize) -> Vec<String> {
    let mut out = Vec::new();
    let non_punct = non_punct_re();
    for m in index_token_re().find_iter(query) {
        let token = m.as_str();
        if non_punct.is_match(token) {
            out.push(token.to_string());
            if out.len() >= limit {
                break;
            }
        }
    }
    out
}

fn camel_pieces(piece: &str) -> Vec<&str> {
    let bytes = piece.as_bytes();
    let mut out = Vec::new();
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i].is_ascii_uppercase() {
            let start = i;
            while i < bytes.len() && bytes[i].is_ascii_uppercase() {
                i += 1;
            }
            let upper_len = i - start;
            if i < bytes.len() && bytes[i].is_ascii_lowercase() {
                if upper_len > 1 {
                    out.push(&piece[start..i - 1]);
                    i -= 1;
                }
                let word_start = i;
                i += 1;
                while i < bytes.len() && (bytes[i].is_ascii_lowercase() || bytes[i].is_ascii_digit())
                {
                    i += 1;
                }
                out.push(&piece[word_start..i]);
            } else {
                out.push(&piece[start..i]);
            }
        } else if bytes[i].is_ascii_lowercase() || bytes[i].is_ascii_digit() {
            let start = i;
            while i < bytes.len() && (bytes[i].is_ascii_lowercase() || bytes[i].is_ascii_digit()) {
                i += 1;
            }
            out.push(&piece[start..i]);
        } else {
            i += 1;
        }
    }
    out
}

pub fn identifier_shadow_terms(text: &str, limit: usize) -> Vec<String> {
    let mut out = Vec::new();
    let mut seen = HashSet::new();
    let interesting = interesting_re();
    for m in raw_token_re().find_iter(text) {
        let token = m.as_str();
        if token.len() < MIN_TOKEN || token.len() > MAX_TOKEN || !interesting.is_match(token) {
            continue;
        }
        let mut parts: Vec<&str> = Vec::new();
        for piece in token.split(['_', '.', '/', '-']) {
            if piece.is_empty() {
                continue;
            }
            parts.push(piece);
            let has_lower = piece.bytes().any(|b| b.is_ascii_lowercase());
            let has_upper = piece.bytes().any(|b| b.is_ascii_uppercase());
            if has_lower && has_upper {
                parts.extend(camel_pieces(piece));
            }
        }
        for part in parts {
            let lowered = part.to_ascii_lowercase();
            if lowered.len() < MIN_PIECE || !seen.insert(lowered.clone()) {
                continue;
            }
            out.push(lowered);
            if out.len() >= limit {
                return out;
            }
        }
    }
    out
}

pub fn plan_session_search_query(query: &str, literal: Option<bool>) -> SessionSearchQueryPlan {
    let literal = literal.unwrap_or_else(|| is_literal_query(query));
    let over_cap = index_tokens(query, MAX_BODY_TERMS + 1);
    let truncated = over_cap.len() > MAX_BODY_TERMS;
    let raw: Vec<String> = over_cap.into_iter().take(MAX_BODY_TERMS).collect();
    let stops = stop_words();
    let mut body: Vec<String> = if literal {
        raw.clone()
    } else {
        raw.iter()
            .filter(|token| !stops.contains(token.to_lowercase().as_str()))
            .cloned()
            .collect()
    };
    if body.len() < 2 {
        body = raw.clone();
    }
    let mut terms = Vec::new();
    let mut seen = HashSet::new();
    for t in &body {
        if seen.insert(t.clone()) {
            terms.push(t.clone());
        }
    }
    let mut extra = Vec::new();
    for term in &terms {
        for piece in identifier_shadow_terms(term, 12) {
            if !seen.contains(&piece) && !stops.contains(piece.as_str()) {
                seen.insert(piece.clone());
                extra.push(piece);
            }
        }
    }
    terms.extend(extra);
    terms.truncate(MAX_TERMS);
    body.truncate(MAX_BODY_TERMS);
    SessionSearchQueryPlan {
        literal,
        truncated,
        terms,
        body,
        phrase: raw,
    }
}

pub fn quote_fts_term(term: &str) -> String {
    format!("\"{}\"", term.replace('"', "\"\""))
}

pub fn phrase_expression(terms: &[String]) -> String {
    quote_fts_term(&terms.join(" "))
}

pub fn and_expression(terms: &[String]) -> String {
    terms
        .iter()
        .map(|t| quote_fts_term(t))
        .collect::<Vec<_>>()
        .join(" AND ")
}

pub fn or_expression(terms: &[String]) -> String {
    terms
        .iter()
        .map(|t| quote_fts_term(t))
        .collect::<Vec<_>>()
        .join(" OR ")
}

pub fn scoped_expression(scope: SessionSearchScope, expression: &str) -> String {
    match scope {
        SessionSearchScope::All => expression.to_string(),
        SessionSearchScope::Conversation => format!("{{user_text assistant_text}}: ({expression})"),
    }
}
