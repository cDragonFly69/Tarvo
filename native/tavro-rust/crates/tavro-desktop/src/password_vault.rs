use crate::browser_policy::parse_http_url;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::{HashMap, HashSet};
use std::io::{BufRead, Write};

pub const BROWSER_PASSWORD_CSV_MAX_BYTES: usize = 1024 * 1024;
pub const BROWSER_PASSWORD_CSV_MAX_ROWS: usize = 3_000;
pub const BROWSER_PASSWORD_MAX_URL_LENGTH: usize = 2_048;
pub const BROWSER_PASSWORD_MAX_FIELD_LENGTH: usize = 1_000;
pub const MAX_VAULT_ENTRIES: usize = 10_000;
pub const VAULT_FORMAT: &str = "tavro-browser-passwords-v1";

// Common multi-label public/private suffixes for eTLD+1 matching without network/heavy PSL crates.
const MULTI_LABEL_PUBLIC_SUFFIXES: &[&str] = &[
    "github.io",
    "gitlab.io",
    "pages.dev",
    "vercel.app",
    "netlify.app",
    "herokuapp.com",
    "blogspot.com",
    "co.uk",
    "org.uk",
    "ac.uk",
    "gov.uk",
    "com.au",
    "net.au",
    "org.au",
    "co.jp",
    "or.jp",
    "ne.jp",
    "com.cn",
    "net.cn",
    "org.cn",
    "gov.cn",
    "edu.cn",
    "com.hk",
    "com.tw",
    "com.br",
    "com.sg",
    "co.kr",
];

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct BrowserPasswordMatchCandidate {
    pub id: String,
    pub origin: String,
    pub updated_at: i64,
    pub last_used_at: Option<i64>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct BrowserPasswordMatchesResult {
    pub exact_ids: Vec<String>,
    pub same_site_ids: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct BrowserPasswordCsvRow {
    pub url: String,
    pub username: String,
    pub password: String,
    pub note: String,
    pub name: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct BrowserPasswordCsvParseResult {
    pub rows: Vec<BrowserPasswordCsvRow>,
    pub invalid: usize,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ExistingVaultKey {
    pub id: String,
    pub origin: String,
    pub username: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ImportMergeCandidate {
    pub origin: String,
    pub username: String,
    pub password: String,
    pub note: Option<String>,
    pub created_at: Option<i64>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ImportMergeAction {
    pub index: usize,
    pub action: String,
    pub origin: Option<String>,
    pub existing_id: Option<String>,
    pub batch_duplicate_of_index: Option<usize>,
    pub created_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SavedLoginCandidate {
    pub id: String,
    pub username: String,
    pub password: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SaveDecisionResult {
    pub kind: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub used_entry_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub entry_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub username: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub password: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct VaultValidationResult {
    pub valid: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub reason: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(tag = "op", rename_all = "snake_case", rename_all_fields = "camelCase")]
pub enum PasswordVaultRequest {
    ToOrigin {
        url: String,
    },
    RegistrableDomain {
        origin: String,
    },
    MatchEntries {
        entries: Vec<BrowserPasswordMatchCandidate>,
        page_origin: String,
    },
    ParseCsv {
        text: String,
    },
    PlanImportMerge {
        existing: Vec<ExistingVaultKey>,
        rows: Vec<ImportMergeCandidate>,
        now: i64,
    },
    DecideSave {
        username: Option<String>,
        password: String,
        form_kind: String,
        saved: Vec<SavedLoginCandidate>,
    },
    ValidateVaultEnvelope {
        raw_json: String,
    },
    ValidateVaultIndex {
        raw_json: String,
    },
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PasswordVaultResponse {
    pub ok: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub result: Option<Value>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

pub fn to_browser_password_origin(url: &str) -> Option<String> {
    parse_http_url(url).map(|u| u.origin)
}

fn is_ipv4(host: &str) -> bool {
    host.parse::<std::net::Ipv4Addr>().is_ok()
}

fn is_bracketed_ipv6(host: &str) -> bool {
    host.starts_with('[')
        && host.ends_with(']')
        && host[1..host.len() - 1]
            .parse::<std::net::Ipv6Addr>()
            .is_ok()
}

pub fn registrable_domain_from_host(host: &str) -> String {
    let lower = host.to_ascii_lowercase();
    if is_ipv4(&lower) || is_bracketed_ipv6(&lower) {
        return lower;
    }
    let labels: Vec<&str> = lower.split('.').collect();
    if labels.len() <= 2 {
        return lower;
    }
    for suffix in MULTI_LABEL_PUBLIC_SUFFIXES {
        let suffix_dot = format!(".{suffix}");
        if lower.ends_with(&suffix_dot) {
            let prefix = &lower[..lower.len() - suffix_dot.len()];
            if let Some(last_label) = prefix.rsplit('.').next()
                && !last_label.is_empty()
            {
                return format!("{last_label}.{suffix}");
            }
        } else if lower == *suffix {
            return lower;
        }
    }
    format!(
        "{}.{}",
        labels[labels.len() - 2],
        labels[labels.len() - 1]
    )
}

pub fn registrable_domain_of(origin: &str) -> Option<String> {
    let parsed = parse_http_url(origin)?;
    Some(registrable_domain_from_host(&parsed.host))
}

pub fn match_browser_password_entries(
    entries: &[BrowserPasswordMatchCandidate],
    page_origin: &str,
) -> BrowserPasswordMatchesResult {
    let Some(page) = parse_http_url(page_origin) else {
        return BrowserPasswordMatchesResult {
            exact_ids: Vec::new(),
            same_site_ids: Vec::new(),
        };
    };
    let page_site = registrable_domain_from_host(&page.host);
    let mut exact: Vec<&BrowserPasswordMatchCandidate> = Vec::new();
    let mut same_site: Vec<&BrowserPasswordMatchCandidate> = Vec::new();

    for entry in entries.iter().take(MAX_VAULT_ENTRIES) {
        let Some(candidate) = parse_http_url(&entry.origin) else {
            continue;
        };
        if candidate.origin == page.origin {
            exact.push(entry);
        } else if candidate.scheme == page.scheme
            && candidate.port == page.port
            && registrable_domain_from_host(&candidate.host) == page_site
        {
            same_site.push(entry);
        }
    }

    let cmp_recency = |a: &&BrowserPasswordMatchCandidate, b: &&BrowserPasswordMatchCandidate| {
        let b_used = b.last_used_at.unwrap_or(-1);
        let a_used = a.last_used_at.unwrap_or(-1);
        b_used
            .cmp(&a_used)
            .then_with(|| b.updated_at.cmp(&a.updated_at))
    };
    exact.sort_by(cmp_recency);
    same_site.sort_by(cmp_recency);

    BrowserPasswordMatchesResult {
        exact_ids: exact.into_iter().map(|e| e.id.clone()).collect(),
        same_site_ids: same_site.into_iter().map(|e| e.id.clone()).collect(),
    }
}

fn parse_csv_records(text: &str) -> Vec<Vec<String>> {
    let chars: Vec<char> = text.chars().collect();
    let mut records: Vec<Vec<String>> = Vec::new();
    let mut record: Vec<String> = Vec::new();
    let mut field = String::new();
    let mut quoted = false;
    let mut i = 0;

    while i < chars.len() {
        let ch = chars[i];
        if quoted {
            if ch == '"' {
                if i + 1 < chars.len() && chars[i + 1] == '"' {
                    field.push('"');
                    i += 2;
                    continue;
                }
                quoted = false;
            } else {
                field.push(ch);
            }
            i += 1;
            continue;
        }
        if ch == '"' && field.is_empty() {
            quoted = true;
        } else if ch == ',' {
            record.push(std::mem::take(&mut field));
        } else if ch == '\n' || ch == '\r' {
            record.push(std::mem::take(&mut field));
            records.push(std::mem::take(&mut record));
            if ch == '\r' && i + 1 < chars.len() && chars[i + 1] == '\n' {
                i += 1;
            }
        } else {
            field.push(ch);
        }
        i += 1;
    }

    if !field.is_empty() || !record.is_empty() {
        record.push(field);
        records.push(record);
    }

    records
        .into_iter()
        .filter(|r| r.len() > 1 || r.first().is_some_and(|s| !s.is_empty()))
        .collect()
}

pub fn parse_browser_password_csv(text: &str) -> BrowserPasswordCsvParseResult {
    if text.len() > BROWSER_PASSWORD_CSV_MAX_BYTES {
        return BrowserPasswordCsvParseResult {
            rows: Vec::new(),
            invalid: 0,
            error: Some("too-large".to_string()),
        };
    }
    let clean = text.strip_prefix('\u{FEFF}').unwrap_or(text);
    let records = parse_csv_records(clean);
    let Some((header, data_records)) = records.split_first() else {
        return BrowserPasswordCsvParseResult {
            rows: Vec::new(),
            invalid: 0,
            error: Some("missing-columns".to_string()),
        };
    };

    let normalized_header: Vec<String> = header.iter().map(|h| h.trim().to_ascii_lowercase()).collect();
    let find_col = |aliases: &[&str]| -> Option<usize> {
        for alias in aliases {
            if let Some(pos) = normalized_header.iter().position(|h| h == alias) {
                return Some(pos);
            }
        }
        None
    };

    let url_idx = find_col(&["url", "website", "origin", "hostname", "login_uri", "login url"]);
    let user_idx = find_col(&["username", "user", "login", "account", "login_username", "email"]);
    let pass_idx = find_col(&["password", "login_password"]);
    let note_idx = find_col(&["note", "notes", "comment", "comments", "extra"]);
    let name_idx = find_col(&["name", "title"]);

    let (Some(url_idx), Some(user_idx), Some(pass_idx)) = (url_idx, user_idx, pass_idx) else {
        return BrowserPasswordCsvParseResult {
            rows: Vec::new(),
            invalid: 0,
            error: Some("missing-columns".to_string()),
        };
    };

    if data_records.len() > BROWSER_PASSWORD_CSV_MAX_ROWS {
        return BrowserPasswordCsvParseResult {
            rows: Vec::new(),
            invalid: 0,
            error: Some("too-many-rows".to_string()),
        };
    }

    let mut rows = Vec::new();
    let mut invalid = 0usize;
    let cell = |record: &[String], idx: Option<usize>| -> String {
        idx.and_then(|i| record.get(i))
            .cloned()
            .unwrap_or_default()
    };

    for record in data_records {
        let row = BrowserPasswordCsvRow {
            url: cell(record, Some(url_idx)).trim().to_string(),
            username: cell(record, Some(user_idx)),
            password: cell(record, Some(pass_idx)),
            note: cell(record, note_idx),
            name: cell(record, name_idx),
        };
        if row.url.chars().count() > BROWSER_PASSWORD_MAX_URL_LENGTH
            || row.username.chars().count() > BROWSER_PASSWORD_MAX_FIELD_LENGTH
            || row.password.chars().count() > BROWSER_PASSWORD_MAX_FIELD_LENGTH
            || row.note.chars().count() > BROWSER_PASSWORD_MAX_FIELD_LENGTH
        {
            invalid += 1;
        } else {
            rows.push(row);
        }
    }

    BrowserPasswordCsvParseResult {
        rows,
        invalid,
        error: None,
    }
}

pub fn plan_password_import_merge(
    existing: &[ExistingVaultKey],
    rows: &[ImportMergeCandidate],
    now: i64,
) -> Vec<ImportMergeAction> {
    let mut existing_map: HashMap<(String, String), String> = HashMap::new();
    for item in existing.iter().take(MAX_VAULT_ENTRIES) {
        existing_map.insert((item.origin.clone(), item.username.clone()), item.id.clone());
    }

    let mut batch_seen: HashMap<(String, String), usize> = HashMap::new();
    let mut plan = Vec::new();

    for (index, row) in rows.iter().take(BROWSER_PASSWORD_CSV_MAX_ROWS).enumerate() {
        let Some(origin) = to_browser_password_origin(&row.origin) else {
            plan.push(ImportMergeAction {
                index,
                action: "invalid".to_string(),
                origin: None,
                existing_id: None,
                batch_duplicate_of_index: None,
                created_at: now,
            });
            continue;
        };
        if row.password.is_empty() {
            plan.push(ImportMergeAction {
                index,
                action: "invalid".to_string(),
                origin: None,
                existing_id: None,
                batch_duplicate_of_index: None,
                created_at: now,
            });
            continue;
        }

        let key = (origin.clone(), row.username.clone());
        if let Some(existing_id) = existing_map.get(&key) {
            plan.push(ImportMergeAction {
                index,
                action: "existing_check".to_string(),
                origin: Some(origin),
                existing_id: Some(existing_id.clone()),
                batch_duplicate_of_index: None,
                created_at: now,
            });
            continue;
        }

        if let Some(&first_idx) = batch_seen.get(&key) {
            let same_pw = rows
                .get(first_idx)
                .is_some_and(|first| first.password == row.password);
            plan.push(ImportMergeAction {
                index,
                action: if same_pw {
                    "batch_duplicate".to_string()
                } else {
                    "batch_conflict".to_string()
                },
                origin: Some(origin),
                existing_id: None,
                batch_duplicate_of_index: Some(first_idx),
                created_at: now,
            });
            continue;
        }

        let created_at = row
            .created_at
            .filter(|&ts| ts > 0)
            .map(|ts| ts.min(now))
            .unwrap_or(now);
        batch_seen.insert(key, index);
        plan.push(ImportMergeAction {
            index,
            action: "insert".to_string(),
            origin: Some(origin),
            existing_id: None,
            batch_duplicate_of_index: None,
            created_at,
        });
    }

    plan
}

pub fn decide_browser_password_save(
    username: Option<&str>,
    password: &str,
    form_kind: &str,
    saved: &[SavedLoginCandidate],
) -> SaveDecisionResult {
    let trimmed_user = username.unwrap_or("").trim();
    if !trimmed_user.is_empty() {
        if let Some(same_user) = saved.iter().find(|login| login.username == trimmed_user) {
            if same_user.password == password {
                return SaveDecisionResult {
                    kind: "none".to_string(),
                    used_entry_id: Some(same_user.id.clone()),
                    entry_id: None,
                    username: None,
                    password: None,
                };
            }
            return SaveDecisionResult {
                kind: "update".to_string(),
                used_entry_id: None,
                entry_id: Some(same_user.id.clone()),
                username: Some(trimmed_user.to_string()),
                password: Some(password.to_string()),
            };
        }
        return SaveDecisionResult {
            kind: "save".to_string(),
            used_entry_id: None,
            entry_id: None,
            username: Some(trimmed_user.to_string()),
            password: Some(password.to_string()),
        };
    }

    if let Some(same_pw) = saved.iter().find(|login| login.password == password) {
        return SaveDecisionResult {
            kind: "none".to_string(),
            used_entry_id: Some(same_pw.id.clone()),
            entry_id: None,
            username: None,
            password: None,
        };
    }
    if form_kind == "change" && saved.len() == 1 {
        let only = &saved[0];
        return SaveDecisionResult {
            kind: "update".to_string(),
            used_entry_id: None,
            entry_id: Some(only.id.clone()),
            username: Some(only.username.clone()),
            password: Some(password.to_string()),
        };
    }
    SaveDecisionResult {
        kind: "save".to_string(),
        used_entry_id: None,
        entry_id: None,
        username: Some(String::new()),
        password: Some(password.to_string()),
    }
}

pub fn validate_persisted_vault_envelope(raw_json: &str) -> VaultValidationResult {
    let Ok(val) = serde_json::from_str::<Value>(raw_json) else {
        return VaultValidationResult {
            valid: false,
            reason: Some("invalid_json".to_string()),
        };
    };
    let Some(obj) = val.as_object() else {
        return VaultValidationResult {
            valid: false,
            reason: Some("expected_object".to_string()),
        };
    };
    if obj.get("version").and_then(|v| v.as_u64()) != Some(1) {
        return VaultValidationResult {
            valid: false,
            reason: Some("unsupported_version".to_string()),
        };
    }
    if obj.get("format").and_then(|v| v.as_str()) != Some(VAULT_FORMAT) {
        return VaultValidationResult {
            valid: false,
            reason: Some("invalid_format".to_string()),
        };
    }
    if !obj.get("index").is_some_and(|v| v.is_string()) {
        return VaultValidationResult {
            valid: false,
            reason: Some("missing_index".to_string()),
        };
    }
    let Some(passwords) = obj.get("passwords").and_then(|v| v.as_object()) else {
        return VaultValidationResult {
            valid: false,
            reason: Some("invalid_passwords_map".to_string()),
        };
    };
    if passwords.len() > MAX_VAULT_ENTRIES || !passwords.values().all(|v| v.is_string()) {
        return VaultValidationResult {
            valid: false,
            reason: Some("invalid_passwords_entries".to_string()),
        };
    }
    if let Some(notes_val) = obj.get("notes") {
        let Some(notes) = notes_val.as_object() else {
            return VaultValidationResult {
                valid: false,
                reason: Some("invalid_notes_map".to_string()),
            };
        };
        if notes.len() > MAX_VAULT_ENTRIES || !notes.values().all(|v| v.is_string()) {
            return VaultValidationResult {
                valid: false,
                reason: Some("invalid_notes_entries".to_string()),
            };
        }
    }
    VaultValidationResult {
        valid: true,
        reason: None,
    }
}

pub fn validate_vault_index_json(raw_json: &str) -> VaultValidationResult {
    let Ok(val) = serde_json::from_str::<Value>(raw_json) else {
        return VaultValidationResult {
            valid: false,
            reason: Some("invalid_json".to_string()),
        };
    };
    let Some(obj) = val.as_object() else {
        return VaultValidationResult {
            valid: false,
            reason: Some("expected_object".to_string()),
        };
    };
    let Some(entries) = obj.get("entries").and_then(|v| v.as_array()) else {
        return VaultValidationResult {
            valid: false,
            reason: Some("missing_entries".to_string()),
        };
    };
    let Some(never_origins) = obj.get("neverOrigins").and_then(|v| v.as_array()) else {
        return VaultValidationResult {
            valid: false,
            reason: Some("missing_never_origins".to_string()),
        };
    };
    if entries.len() > MAX_VAULT_ENTRIES || never_origins.len() > MAX_VAULT_ENTRIES {
        return VaultValidationResult {
            valid: false,
            reason: Some("vault_limit_exceeded".to_string()),
        };
    }
    let mut seen_ids = HashSet::new();
    for entry in entries {
        let Some(e) = entry.as_object() else {
            return VaultValidationResult {
                valid: false,
                reason: Some("invalid_entry".to_string()),
            };
        };
        let valid_fields = e.get("id").and_then(|v| v.as_str()).is_some_and(|id| seen_ids.insert(id.to_string()))
            && e.get("origin").is_some_and(|v| v.is_string())
            && e.get("username").is_some_and(|v| v.is_string())
            && e.get("createdAt").is_some_and(|v| v.is_number())
            && e.get("updatedAt").is_some_and(|v| v.is_number())
            && e.get("lastUsedAt").is_some_and(|v| v.is_null() || v.is_number());
        if !valid_fields {
            return VaultValidationResult {
                valid: false,
                reason: Some("invalid_entry_fields".to_string()),
            };
        }
    }
    if !never_origins.iter().all(|v| v.is_string()) {
        return VaultValidationResult {
            valid: false,
            reason: Some("invalid_never_origins".to_string()),
        };
    }
    VaultValidationResult {
        valid: true,
        reason: None,
    }
}

pub fn handle_password_vault_request(request: PasswordVaultRequest) -> PasswordVaultResponse {
    match request {
        PasswordVaultRequest::ToOrigin { url } => PasswordVaultResponse {
            ok: true,
            result: Some(serde_json::json!(to_browser_password_origin(&url))),
            error: None,
        },
        PasswordVaultRequest::RegistrableDomain { origin } => PasswordVaultResponse {
            ok: true,
            result: Some(serde_json::json!(registrable_domain_of(&origin))),
            error: None,
        },
        PasswordVaultRequest::MatchEntries {
            entries,
            page_origin,
        } => PasswordVaultResponse {
            ok: true,
            result: Some(serde_json::json!(match_browser_password_entries(
                &entries,
                &page_origin
            ))),
            error: None,
        },
        PasswordVaultRequest::ParseCsv { text } => PasswordVaultResponse {
            ok: true,
            result: Some(serde_json::json!(parse_browser_password_csv(&text))),
            error: None,
        },
        PasswordVaultRequest::PlanImportMerge {
            existing,
            rows,
            now,
        } => PasswordVaultResponse {
            ok: true,
            result: Some(serde_json::json!(plan_password_import_merge(
                &existing, &rows, now
            ))),
            error: None,
        },
        PasswordVaultRequest::DecideSave {
            username,
            password,
            form_kind,
            saved,
        } => PasswordVaultResponse {
            ok: true,
            result: Some(serde_json::json!(decide_browser_password_save(
                username.as_deref(),
                &password,
                &form_kind,
                &saved
            ))),
            error: None,
        },
        PasswordVaultRequest::ValidateVaultEnvelope { raw_json } => PasswordVaultResponse {
            ok: true,
            result: Some(serde_json::json!(validate_persisted_vault_envelope(&raw_json))),
            error: None,
        },
        PasswordVaultRequest::ValidateVaultIndex { raw_json } => PasswordVaultResponse {
            ok: true,
            result: Some(serde_json::json!(validate_vault_index_json(&raw_json))),
            error: None,
        },
    }
}

pub fn serve_password_vault<R: BufRead, W: Write>(
    reader: R,
    mut writer: W,
) -> std::io::Result<()> {
    for line_res in reader.lines() {
        let line = line_res?;
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }
        let response = match serde_json::from_str::<PasswordVaultRequest>(trimmed) {
            Ok(req) => handle_password_vault_request(req),
            Err(err) => PasswordVaultResponse {
                ok: false,
                result: None,
                error: Some(format!("invalid_request: {err}")),
            },
        };
        serde_json::to_writer(&mut writer, &response)?;
        writer.write_all(b"\n")?;
        writer.flush()?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn matches_exact_and_same_site_without_crossing_scheme_or_port() {
        let entries = vec![
            BrowserPasswordMatchCandidate {
                id: "exact".into(),
                origin: "https://login.example.com".into(),
                updated_at: 0,
                last_used_at: None,
            },
            BrowserPasswordMatchCandidate {
                id: "sibling".into(),
                origin: "https://www.example.com".into(),
                updated_at: 0,
                last_used_at: None,
            },
            BrowserPasswordMatchCandidate {
                id: "http".into(),
                origin: "http://login.example.com".into(),
                updated_at: 0,
                last_used_at: None,
            },
            BrowserPasswordMatchCandidate {
                id: "port".into(),
                origin: "https://www.example.com:8443".into(),
                updated_at: 0,
                last_used_at: None,
            },
            BrowserPasswordMatchCandidate {
                id: "pages-sibling".into(),
                origin: "https://bob.github.io".into(),
                updated_at: 0,
                last_used_at: None,
            },
        ];
        let res = match_browser_password_entries(&entries, "https://login.example.com");
        assert_eq!(res.exact_ids, vec!["exact"]);
        assert_eq!(res.same_site_ids, vec!["sibling"]);

        let pages = match_browser_password_entries(&entries, "https://alice.github.io");
        assert!(pages.exact_ids.is_empty());
        assert!(pages.same_site_ids.is_empty());
    }

    #[test]
    fn csv_parser_handles_bom_and_rfc4180_quotes() {
        let input = "\u{FEFF}url,username,password,note\n\"https://example.com/login\",\"al,ice\",\"p\"\"a\r\nss\",\"line1\nline2\"";
        let res = parse_browser_password_csv(input);
        assert_eq!(res.error, None);
        assert_eq!(res.rows.len(), 1);
        assert_eq!(res.rows[0].username, "al,ice");
        assert_eq!(res.rows[0].password, "p\"a\r\nss");
        assert_eq!(res.rows[0].note, "line1\nline2");
    }

    #[test]
    fn vault_validation_rejects_corrupt_envelope() {
        assert!(!validate_persisted_vault_envelope("{\"version\":2}").valid);
        assert!(
            validate_persisted_vault_envelope(
                r#"{"version":1,"format":"tavro-browser-passwords-v1","index":"abc","passwords":{"1":"xyz"}}"#
            )
            .valid
        );
    }
}
