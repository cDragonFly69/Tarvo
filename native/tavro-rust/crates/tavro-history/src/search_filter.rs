use crate::search_ranking::SessionRow;
use crate::search_types::SessionSearchFilters;
use regex::Regex;
use rusqlite::types::Value as SqlValue;
use std::collections::HashSet;
use std::sync::OnceLock;
use unicode_normalization::UnicodeNormalization;

#[derive(Debug, Clone)]
pub struct AiVaultSearchQuerySplit {
    pub text: String,
    pub repo_terms: Vec<String>,
    pub path_terms: Vec<String>,
}

impl AiVaultSearchQuerySplit {
    pub fn has_operators(&self) -> bool {
        !self.repo_terms.is_empty() || !self.path_terms.is_empty()
    }
}

pub fn split_ai_vault_search_query(query: &str) -> AiVaultSearchQuerySplit {
    let mut spans = Vec::new();
    let mut repo_terms = Vec::new();
    let mut path_terms = Vec::new();
    let bytes = query.as_bytes();
    let mut index = 0;

    while index < query.len() {
        let ch = query[index..].chars().next().unwrap();
        if ch.is_whitespace() {
            index += ch.len_utf8();
            continue;
        }
        let rest = &query[index..];
        let op = if rest.len() >= 5 && rest[..5].eq_ignore_ascii_case("repo:") {
            Some(("repo", 5))
        } else if rest.len() >= 5 && rest[..5].eq_ignore_ascii_case("path:") {
            Some(("path", 5))
        } else {
            None
        };

        if let Some((kind, op_len)) = op {
            let at = index + op_len;
            let (value, next_idx) = if let Some((val, end)) = read_quoted(query, at) {
                (val, end)
            } else {
                let val = read_bare(query, at);
                (val, at + val.len())
            };
            index = next_idx;
            let operand = value.trim();
            if !operand.is_empty() {
                if kind == "repo" {
                    repo_terms.push(operand.to_string());
                } else {
                    path_terms.push(operand.to_string());
                }
            }
            continue;
        }

        let (_val, end) = if let Some((val, end)) = read_quoted(query, index) {
            (val, end)
        } else {
            let val = read_bare(query, index);
            (val, index + val.len())
        };
        spans.push(&query[index..end]);
        index = end;
        let _ = bytes;
    }

    AiVaultSearchQuerySplit {
        text: spans.join(" "),
        repo_terms,
        path_terms,
    }
}

fn read_quoted(query: &str, at: usize) -> Option<(&str, usize)> {
    let rest = query.get(at..)?;
    let quote = rest.chars().next()?;
    if quote != '"' && quote != '\'' {
        return None;
    }
    let after_open = at + quote.len_utf8();
    let close_rel = query[after_open..].find(quote)?;
    let close = after_open + close_rel;
    Some((&query[after_open..close], close + quote.len_utf8()))
}

fn read_bare(query: &str, at: usize) -> &str {
    let mut end = at;
    for (rel, ch) in query[at..].char_indices() {
        if ch.is_whitespace() {
            return &query[at..at + rel];
        }
        end = at + rel + ch.len_utf8();
    }
    &query[at..end]
}

fn is_windows_absolute_path_like(value: &str) -> bool {
    let bytes = value.as_bytes();
    (bytes.len() >= 3
        && bytes[0].is_ascii_alphabetic()
        && bytes[1] == b':'
        && (bytes[2] == b'\\' || bytes[2] == b'/'))
        || value.starts_with("\\\\")
        || value.starts_with("//")
}

fn collapse_slashes(value: &str) -> String {
    if !value.contains("//") {
        return value.to_string();
    }
    let mut out = String::with_capacity(value.len());
    let mut prev_slash = false;
    for ch in value.chars() {
        if ch == '/' {
            if !prev_slash {
                out.push('/');
            }
            prev_slash = true;
        } else {
            prev_slash = false;
            out.push(ch);
        }
    }
    out
}

fn normalize_runtime_path_separators(value: &str) -> String {
    let replaced = if value.contains('\\') {
        value.replace('\\', "/")
    } else {
        value.to_string()
    };
    let collapsed = collapse_slashes(&replaced);
    if value.starts_with("\\\\") || value.starts_with("//") {
        format!("//{}", collapsed.trim_start_matches('/'))
    } else {
        collapsed
    }
}

fn trim_trailing_slash(value: &str) -> String {
    if value == "/" || value == "//" {
        return value.to_string();
    }
    let bytes = value.as_bytes();
    if bytes.len() == 3 && bytes[0].is_ascii_alphabetic() && bytes[1] == b':' && bytes[2] == b'/' {
        return value.to_string();
    }
    let trimmed = value.trim_end_matches('/');
    if trimmed.is_empty() {
        "/".to_string()
    } else {
        trimmed.to_string()
    }
}

fn wsl_unc_re() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| Regex::new(r"(?is)^//(?:wsl\.localhost|wsl\$)/([^/]+)(/.*)?$").unwrap())
}

pub fn normalize_runtime_path_for_comparison(raw_value: &str) -> String {
    let value: String = raw_value.nfc().collect();
    let is_windows = is_windows_absolute_path_like(&value);
    let sep_norm = if is_windows {
        normalize_runtime_path_separators(&value)
    } else {
        collapse_slashes(&value)
    };
    let normalized = trim_trailing_slash(&sep_norm);
    if let Some(caps) = wsl_unc_re().captures(&normalized) {
        let distro = caps.get(1).map_or("", |m| m.as_str()).to_lowercase();
        let tail = caps.get(2).map_or("", |m| m.as_str());
        return format!("//wsl/{distro}{tail}");
    }
    if is_windows {
        normalized.to_lowercase()
    } else {
        normalized
    }
}

pub fn cwd_key(cwd: Option<&str>) -> Option<String> {
    cwd.filter(|s| !s.is_empty())
        .map(normalize_runtime_path_for_comparison)
}

pub fn folder_label(path_value: Option<&str>) -> String {
    let Some(path_value) = path_value.filter(|s| !s.is_empty()) else {
        return "Unknown location".to_string();
    };
    let nfc: String = path_value.nfc().collect();
    let norm = normalize_runtime_path_separators(&nfc);
    let parts: Vec<&str> = norm.split('/').filter(|s| !s.is_empty()).collect();
    if parts.len() >= 2 {
        format!("{}/{}", parts[parts.len() - 2], parts[parts.len() - 1])
    } else {
        parts.first().copied().unwrap_or(path_value).to_string()
    }
}

pub fn matches_ai_vault_query_operators(
    session: &SessionRow,
    repo_terms: &[String],
    path_terms: &[String],
) -> bool {
    if !repo_terms.is_empty() {
        let label = folder_label(session.cwd.as_deref()).to_lowercase();
        if repo_terms
            .iter()
            .any(|term| !label.contains(&term.to_lowercase()))
        {
            return false;
        }
    }
    if !path_terms.is_empty() {
        let path_search = format!(
            "{} {}",
            session.cwd.as_deref().unwrap_or(""),
            session.file_path
        )
        .to_lowercase();
        if path_terms
            .iter()
            .any(|term| !path_search.contains(&term.to_lowercase()))
        {
            return false;
        }
    }
    true
}

#[derive(Debug, Clone)]
pub struct SessionRowPredicate {
    pub conditions: Vec<String>,
    pub values: Vec<SqlValue>,
}

#[derive(Debug, Clone)]
pub struct SessionRowFilter {
    pub conditions: Vec<String>,
    pub values: Vec<SqlValue>,
    pub candidate: SessionRowPredicate,
    exact_keys: Option<HashSet<String>>,
    child_prefixes: Vec<String>,
}

impl SessionRowFilter {
    pub fn matches_scope(&self, key: Option<&str>) -> bool {
        let Some(exact) = &self.exact_keys else {
            return true;
        };
        let Some(key) = key else {
            return false;
        };
        if exact.contains(key) {
            return true;
        }
        self.child_prefixes
            .iter()
            .any(|prefix| key.starts_with(prefix))
    }
}

const SCOPE_CONDITION: &str = "id IN (
  SELECT scoped.id FROM json_each(?) AS scope JOIN sessions AS scoped
    ON scoped.cwd_key = scope.value ->> 0
    OR (scoped.cwd_key >= scope.value ->> 1 AND scoped.cwd_key < scope.value ->> 2)
)";

fn child_prefix(key: &str) -> String {
    if key.ends_with('/') {
        key.to_string()
    } else {
        format!("{key}/")
    }
}

fn next_after_prefix(prefix: &str) -> String {
    let mut units: Vec<u16> = prefix.encode_utf16().collect();
    if let Some(last) = units.last_mut() {
        *last = last.wrapping_add(1);
    }
    String::from_utf16_lossy(&units)
}

pub fn session_row_filter(filters: &SessionSearchFilters, cutoff_ms: Option<f64>) -> SessionRowFilter {
    let mut cand_conditions = Vec::new();
    let mut cand_values = Vec::new();

    if let Some(cutoff) = cutoff_ms {
        cand_conditions.push(
            "EXISTS (SELECT 1 FROM files WHERE session_row_id = sessions.id AND mtime_ms >= ?)"
                .to_string(),
        );
        cand_values.push(SqlValue::Real(cutoff));
    }
    if let Some(agents) = &filters.agents
        && !agents.is_empty()
    {
        let placeholders = vec!["?"; agents.len()].join(",");
        cand_conditions.push(format!("agent IN ({placeholders})"));
        for agent in agents {
            cand_values.push(SqlValue::Text(agent.clone()));
        }
    }
    if let Some(since) = &filters.since
        && !since.is_empty()
    {
        cand_conditions.push("updated_at >= ?".to_string());
        cand_values.push(SqlValue::Text(since.clone()));
    }

    let mut conditions = cand_conditions.clone();
    let mut values = cand_values.clone();
    let mut exact_keys = None;
    let mut child_prefixes = Vec::new();

    if let Some(scope_paths) = &filters.scope_paths
        && !scope_paths.is_empty()
    {
        let keys: Vec<String> = scope_paths
            .iter()
            .filter_map(|p| cwd_key(Some(p)))
            .collect();
        let exact: HashSet<String> = keys.iter().cloned().collect();
        child_prefixes = keys.iter().map(|k| child_prefix(k)).collect();
        exact_keys = Some(exact);

        if keys.is_empty() {
            conditions.push("0 = 1".to_string());
        } else {
            let ranges: Vec<[String; 3]> = keys
                .iter()
                .map(|k| {
                    let c = child_prefix(k);
                    let n = next_after_prefix(&c);
                    [k.clone(), c, n]
                })
                .collect();
            conditions.push(SCOPE_CONDITION.to_string());
            values.push(SqlValue::Text(
                serde_json::to_string(&ranges).unwrap_or_else(|_| "[]".to_string()),
            ));
        }
    }

    SessionRowFilter {
        conditions,
        values,
        candidate: SessionRowPredicate {
            conditions: cand_conditions,
            values: cand_values,
        },
        exact_keys,
        child_prefixes,
    }
}
