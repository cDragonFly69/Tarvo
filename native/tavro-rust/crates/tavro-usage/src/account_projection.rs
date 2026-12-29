//! Non-sensitive account metadata parsing, fingerprint normalization, and provider
//! deduplication / BUG-009 native-vs-named mutual exclusion projection.
//!
//! Security boundary: OS keychains, SafeStorage, OAuth token refresh, and filesystem
//! credential I/O remain exclusively in the desktop host. This module only processes
//! sanitized non-sensitive metadata and never persists or echoes secret material.

use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::HashSet;

pub const MAX_ACCOUNT_PROJECTION_ACCOUNTS: usize = 512;
pub const MAX_ACCOUNT_PROJECTION_PROVIDERS: usize = 512;
pub const MAX_ACCOUNT_PROJECTION_GROUPS: usize = 32;
pub const MAX_ACCOUNT_METADATA_FIELD_BYTES: usize = 4_096;

const SENSITIVE_KEY_SUBSTRINGS: &[&str] = &[
    "access_token",
    "accesstoken",
    "refresh_token",
    "refreshtoken",
    "id_token",
    "idtoken",
    "api_key",
    "apikey",
    "personal_access_token",
    "bedrock_access_keys",
    "credentials",
    "client_secret",
    "password",
    "secret",
    "cookie",
    "authorization",
    "bearer",
];

/// JS `String.prototype.trim()` whitespace definition (preserves U+0085 NEL; BUG-006).
#[inline]
fn is_js_whitespace(c: char) -> bool {
    matches!(
        c,
        '\u{0009}'
            | '\u{000A}'
            | '\u{000B}'
            | '\u{000C}'
            | '\u{000D}'
            | '\u{0020}'
            | '\u{00A0}'
            | '\u{1680}'
            | '\u{2000}'..='\u{200A}'
            | '\u{2028}'
            | '\u{2029}'
            | '\u{202F}'
            | '\u{205F}'
            | '\u{3000}'
            | '\u{FEFF}'
    )
}

fn trim_js(value: &str) -> &str {
    value.trim_matches(is_js_whitespace)
}

fn truncate_utf8(value: &str, max_bytes: usize) -> &str {
    if value.len() <= max_bytes {
        return value;
    }
    let mut end = max_bytes;
    while end > 0 && !value.is_char_boundary(end) {
        end -= 1;
    }
    &value[..end]
}

fn normalize_field(value: Option<&str>) -> Option<String> {
    let trimmed = trim_js(value?);
    if trimmed.is_empty() {
        return None;
    }
    Some(truncate_utf8(trimmed, MAX_ACCOUNT_METADATA_FIELD_BYTES).to_string())
}

fn normalize_email(value: Option<&str>) -> Option<String> {
    normalize_field(value).map(|s| s.to_lowercase())
}

/// Returns true if a JSON key name looks like a secret/credential field.
pub fn is_sensitive_metadata_key(key: &str) -> bool {
    let lower = key.to_ascii_lowercase();
    if lower == "token" || lower == "tokens" {
        return true;
    }
    SENSITIVE_KEY_SUBSTRINGS
        .iter()
        .any(|needle| lower.contains(needle))
}

/// Checks recursively whether a JSON payload contains any sensitive credential key names.
pub fn find_sensitive_metadata_key(value: &Value) -> Option<String> {
    match value {
        Value::Object(map) => {
            for (k, v) in map {
                if is_sensitive_metadata_key(k) {
                    return Some(k.clone());
                }
                if let Some(found) = find_sensitive_metadata_key(v) {
                    return Some(found);
                }
            }
            None
        }
        Value::Array(items) => {
            for item in items.iter().take(MAX_ACCOUNT_PROJECTION_PROVIDERS) {
                if let Some(found) = find_sensitive_metadata_key(item) {
                    return Some(found);
                }
            }
            None
        }
        _ => None,
    }
}

pub fn codex_plan_workspace_label(plan_type: Option<&str>) -> Option<String> {
    let normalized = normalize_field(plan_type)?.to_lowercase();
    let label = match normalized.as_str() {
        "free" => "Personal (Free)",
        "go" => "Personal (Go)",
        "plus" => "Personal (Plus)",
        "pro" => "Personal (Pro)",
        "team" => "Team",
        "business" => "Business",
        "enterprise" => "Enterprise",
        "edu" => "Education",
        _ => return None,
    };
    Some(label.to_string())
}

#[derive(Debug, Clone, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AccountFingerprintInput {
    pub provider: String,
    #[serde(default)]
    pub subject: Option<String>,
    #[serde(default)]
    pub provider_account_id: Option<String>,
    #[serde(default)]
    pub workspace_account_id: Option<String>,
    #[serde(default)]
    pub organization_uuid: Option<String>,
    #[serde(default)]
    pub email: Option<String>,
}

#[derive(Debug, Clone, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AccountFingerprint {
    pub provider: String,
    pub fingerprint: Option<String>,
    pub strength: String,
    pub normalized_email: Option<String>,
}

fn len_prefixed(part: &str) -> String {
    format!("{}:{}", part.len(), part)
}

/// Produces a deterministic, collision-safe canonical fingerprint from non-sensitive identity fields.
/// Uses length-prefixed segments so delimiter characters inside IDs or emails cannot collide.
pub fn normalize_account_fingerprint(input: &AccountFingerprintInput) -> AccountFingerprint {
    let provider = normalize_field(Some(&input.provider))
        .map(|s| s.to_lowercase())
        .unwrap_or_else(|| "unknown".to_string());
    let subject = normalize_field(input.subject.as_deref());
    let provider_account_id = normalize_field(input.provider_account_id.as_deref());
    let workspace_account_id = normalize_field(input.workspace_account_id.as_deref());
    let organization_uuid = normalize_field(input.organization_uuid.as_deref());
    let normalized_email = normalize_email(input.email.as_deref());

    let (fingerprint, strength) = match provider.as_str() {
        "antigravity" => {
            if let Some(sub) = subject.as_deref() {
                (
                    Some(format!("antigravity|sub|{}", len_prefixed(sub))),
                    "strong",
                )
            } else if let Some(email) = normalized_email.as_deref() {
                (
                    Some(format!("antigravity|email|{}", len_prefixed(email))),
                    "email-only",
                )
            } else {
                (None, "unknown")
            }
        }
        "codex" => {
            if provider_account_id.is_some() || workspace_account_id.is_some() {
                let p = provider_account_id.as_deref().unwrap_or("");
                let w = workspace_account_id.as_deref().unwrap_or("");
                (
                    Some(format!(
                        "codex|id|{}|ws|{}",
                        len_prefixed(p),
                        len_prefixed(w)
                    )),
                    "strong",
                )
            } else if let Some(email) = normalized_email.as_deref() {
                (
                    Some(format!("codex|email|{}", len_prefixed(email))),
                    "email-only",
                )
            } else {
                (None, "unknown")
            }
        }
        "claude" => {
            if let (Some(org), Some(email)) =
                (organization_uuid.as_deref(), normalized_email.as_deref())
            {
                (
                    Some(format!(
                        "claude|org|{}|email|{}",
                        len_prefixed(org),
                        len_prefixed(email)
                    )),
                    "strong",
                )
            } else if let Some(email) = normalized_email.as_deref() {
                (
                    Some(format!("claude|email|{}", len_prefixed(email))),
                    "email-only",
                )
            } else {
                (None, "unknown")
            }
        }
        other => {
            if let Some(sub) = subject.as_deref() {
                (
                    Some(format!(
                        "{}|sub|{}",
                        len_prefixed(other),
                        len_prefixed(sub)
                    )),
                    "strong",
                )
            } else if let Some(pid) = provider_account_id.as_deref() {
                (
                    Some(format!(
                        "{}|id|{}",
                        len_prefixed(other),
                        len_prefixed(pid)
                    )),
                    "strong",
                )
            } else if let Some(email) = normalized_email.as_deref() {
                (
                    Some(format!(
                        "{}|email|{}",
                        len_prefixed(other),
                        len_prefixed(email)
                    )),
                    "email-only",
                )
            } else {
                (None, "unknown")
            }
        }
    };

    AccountFingerprint {
        provider,
        fingerprint,
        strength: strength.to_string(),
        normalized_email,
    }
}

#[derive(Debug, Clone, Deserialize, Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct CodexAccountMetadataInput {
    #[serde(default)]
    pub auth_mode: Option<String>,
    #[serde(default)]
    pub email: Option<String>,
    #[serde(default)]
    pub profile_email: Option<String>,
    #[serde(default)]
    pub token_account_id: Option<String>,
    #[serde(default)]
    pub chatgpt_account_id: Option<String>,
    #[serde(default)]
    pub payload_chatgpt_account_id: Option<String>,
    #[serde(default)]
    pub workspace_name: Option<String>,
    #[serde(default)]
    pub profile_workspace_name: Option<String>,
    #[serde(default)]
    pub chatgpt_plan_type: Option<String>,
    #[serde(default)]
    pub workspace_account_id: Option<String>,
    #[serde(default)]
    pub uses_provider_auth: bool,
    #[serde(default)]
    pub has_env_api_key: bool,
}

#[derive(Debug, Clone, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct CodexAccountMetadata {
    pub auth_kind: String,
    pub auth_source_label: String,
    pub email: Option<String>,
    pub provider_account_id: Option<String>,
    pub workspace_label: Option<String>,
    pub workspace_account_id: Option<String>,
    pub plan_type: Option<String>,
    pub fingerprint: Option<String>,
}

pub fn parse_codex_account_metadata(input: &CodexAccountMetadataInput) -> CodexAccountMetadata {
    let raw_mode = normalize_field(input.auth_mode.as_deref());
    let (auth_kind, auth_source_label, has_chatgpt_tokens) = if input.uses_provider_auth {
        ("api-key", "provider-auth", false)
    } else {
        match raw_mode.as_deref() {
            Some("apikey") => ("api-key", "api-key", false),
            Some("bedrockApiKey") => ("api-key", "bedrock-api-key", false),
            Some("bedrockAccessKeys") => ("api-key", "bedrock-access-keys", false),
            Some("personalAccessToken") => ("oauth", "personal-access-token", false),
            Some("chatgpt") => ("oauth", "chatgpt", true),
            Some("chatgptAuthTokens") => ("oauth", "chatgpt-auth-tokens", true),
            None => {
                if input.has_env_api_key {
                    ("api-key", "env-api-key", false)
                } else {
                    ("none", "none", false)
                }
            }
            Some(_) => ("oauth", "custom", false),
        }
    };

    if !has_chatgpt_tokens {
        return CodexAccountMetadata {
            auth_kind: auth_kind.to_string(),
            auth_source_label: auth_source_label.to_string(),
            email: None,
            provider_account_id: None,
            workspace_label: None,
            workspace_account_id: None,
            plan_type: None,
            fingerprint: None,
        };
    }

    let email =
        normalize_field(input.email.as_deref()).or_else(|| normalize_field(input.profile_email.as_deref()));
    let token_account_id = normalize_field(input.token_account_id.as_deref());
    let chatgpt_account_id = normalize_field(input.chatgpt_account_id.as_deref());
    let payload_chatgpt_account_id = normalize_field(input.payload_chatgpt_account_id.as_deref());

    let provider_account_id = token_account_id
        .clone()
        .or(chatgpt_account_id)
        .or_else(|| payload_chatgpt_account_id.clone());

    let plan_type = normalize_field(input.chatgpt_plan_type.as_deref());
    let workspace_label = normalize_field(input.workspace_name.as_deref())
        .or_else(|| normalize_field(input.profile_workspace_name.as_deref()))
        .or_else(|| codex_plan_workspace_label(plan_type.as_deref()));

    let workspace_account_id = normalize_field(input.workspace_account_id.as_deref())
        .or(token_account_id)
        .or(payload_chatgpt_account_id);

    let fp = normalize_account_fingerprint(&AccountFingerprintInput {
        provider: "codex".to_string(),
        subject: None,
        provider_account_id: provider_account_id.clone(),
        workspace_account_id: workspace_account_id.clone(),
        organization_uuid: None,
        email: email.clone(),
    });

    CodexAccountMetadata {
        auth_kind: auth_kind.to_string(),
        auth_source_label: auth_source_label.to_string(),
        email,
        provider_account_id,
        workspace_label,
        workspace_account_id,
        plan_type,
        fingerprint: fp.fingerprint,
    }
}

#[derive(Debug, Clone, Deserialize, Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct ClaudeAccountMetadataInput {
    #[serde(default)]
    pub email_address: Option<String>,
    #[serde(default)]
    pub organization_uuid: Option<String>,
    #[serde(default)]
    pub organization_name: Option<String>,
    #[serde(default)]
    pub plan_type: Option<String>,
    #[serde(default)]
    pub auth_source: Option<String>,
}

#[derive(Debug, Clone, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ClaudeAccountMetadata {
    pub email: String,
    pub organization_uuid: Option<String>,
    pub organization_name: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub plan_type: Option<String>,
    pub auth_source_label: String,
    pub fingerprint: Option<String>,
}

pub fn parse_claude_account_metadata(
    input: &ClaudeAccountMetadataInput,
) -> Option<ClaudeAccountMetadata> {
    let email = normalize_field(input.email_address.as_deref())?;
    let organization_uuid = normalize_field(input.organization_uuid.as_deref());
    let organization_name = normalize_field(input.organization_name.as_deref());
    let plan_type = normalize_field(input.plan_type.as_deref());
    let auth_source_label =
        normalize_field(input.auth_source.as_deref()).unwrap_or_else(|| "oauth".to_string());

    let fp = normalize_account_fingerprint(&AccountFingerprintInput {
        provider: "claude".to_string(),
        subject: None,
        provider_account_id: None,
        workspace_account_id: None,
        organization_uuid: organization_uuid.clone(),
        email: Some(email.clone()),
    });

    Some(ClaudeAccountMetadata {
        email,
        organization_uuid,
        organization_name,
        plan_type,
        auth_source_label,
        fingerprint: fp.fingerprint,
    })
}

#[derive(Debug, Clone, Deserialize, Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct CodexIdentityFields {
    #[serde(default)]
    pub email: Option<String>,
    #[serde(default)]
    pub provider_account_id: Option<String>,
    #[serde(default)]
    pub workspace_account_id: Option<String>,
}

#[derive(Debug, Clone, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct CodexIdentityMatchResult {
    pub contradicts: bool,
    pub matches_managed: bool,
}

fn fields_agree(left: Option<&str>, right: Option<&str>) -> bool {
    matches!((left, right), (Some(a), Some(b)) if a == b)
}

fn fields_conflict(left: Option<&str>, right: Option<&str>) -> bool {
    matches!((left, right), (Some(a), Some(b)) if a != b)
}

fn field_matches(selected: Option<&str>, runtime: Option<&str>) -> bool {
    match selected {
        None => true,
        Some(sel) => runtime == Some(sel),
    }
}

/// Evaluates whether a runtime Codex identity contradicts or positively matches a selected account.
pub fn evaluate_codex_identity_match(
    selected: &CodexIdentityFields,
    runtime: &CodexIdentityFields,
) -> CodexIdentityMatchResult {
    let sel_email = normalize_field(selected.email.as_deref());
    let sel_provider = normalize_field(selected.provider_account_id.as_deref());
    let sel_workspace = normalize_field(selected.workspace_account_id.as_deref());

    let rt_email = normalize_field(runtime.email.as_deref());
    let rt_provider = normalize_field(runtime.provider_account_id.as_deref());
    let rt_workspace = normalize_field(runtime.workspace_account_id.as_deref());

    let contradicts = fields_conflict(sel_provider.as_deref(), rt_provider.as_deref())
        || fields_conflict(sel_workspace.as_deref(), rt_workspace.as_deref())
        || (fields_conflict(sel_email.as_deref(), rt_email.as_deref())
            && !fields_agree(sel_provider.as_deref(), rt_provider.as_deref()));

    if contradicts
        || !field_matches(sel_provider.as_deref(), rt_provider.as_deref())
        || !field_matches(sel_workspace.as_deref(), rt_workspace.as_deref())
    {
        return CodexIdentityMatchResult {
            contradicts,
            matches_managed: false,
        };
    }

    let has_strong = (sel_provider.is_some() && rt_provider.is_some())
        || (sel_workspace.is_some() && rt_workspace.is_some());
    let email_matches = fields_agree(sel_email.as_deref(), rt_email.as_deref());
    let matches_managed =
        has_strong || (email_matches && rt_provider.is_none() && rt_workspace.is_none());

    CodexIdentityMatchResult {
        contradicts: false,
        matches_managed,
    }
}

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ClaudeLoginRef {
    pub email: String,
    #[serde(default)]
    pub organization_uuid: Option<String>,
}

/// Parity with `isSameClaudeLogin`: case-insensitive trimmed email match; missing org permits email-only match.
pub fn is_same_claude_login(left: &ClaudeLoginRef, right: &ClaudeLoginRef) -> bool {
    let left_email = trim_js(&left.email).to_lowercase();
    let right_email = trim_js(&right.email).to_lowercase();
    if left_email != right_email {
        return false;
    }
    match (
        normalize_field(left.organization_uuid.as_deref()),
        normalize_field(right.organization_uuid.as_deref()),
    ) {
        (Some(a), Some(b)) => a == b,
        _ => true,
    }
}

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CcSwitchManagedAccountRef {
    pub id: String,
    pub email: String,
    pub normalized_home_path: String,
    #[serde(default)]
    pub managed_home_runtime: Option<String>,
    #[serde(default)]
    pub display_name: Option<String>,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CodexSystemDefaultRef {
    pub has_auth: bool,
    pub auth_kind: String,
    #[serde(default)]
    pub email: Option<String>,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CcSwitchNativeAccountInput {
    pub normalized_home: String,
    pub normalized_system_codex_home: String,
    pub source: String,
    #[serde(default)]
    pub managed_accounts: Vec<CcSwitchManagedAccountRef>,
    #[serde(default)]
    pub system_default: Option<CodexSystemDefaultRef>,
}

#[derive(Debug, Clone, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct CcSwitchNativeAccountProjection {
    pub kind: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub email: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub display_name: Option<String>,
    pub source: String,
}

pub fn project_cc_switch_native_account(
    input: &CcSwitchNativeAccountInput,
) -> CcSwitchNativeAccountProjection {
    if let Some(account) = input
        .managed_accounts
        .iter()
        .take(MAX_ACCOUNT_PROJECTION_ACCOUNTS)
        .find(|entry| {
            entry.managed_home_runtime.as_deref() != Some("wsl")
                && entry.normalized_home_path == input.normalized_home
        })
    {
        let display_name = account
            .display_name
            .as_deref()
            .filter(|name| !trim_js(name).is_empty())
            .map(ToString::to_string);
        return CcSwitchNativeAccountProjection {
            kind: "account".to_string(),
            email: Some(account.email.clone()),
            display_name,
            source: input.source.clone(),
        };
    }

    if input.normalized_home != input.normalized_system_codex_home {
        return CcSwitchNativeAccountProjection {
            kind: "unknown".to_string(),
            email: None,
            display_name: None,
            source: input.source.clone(),
        };
    }

    if let Some(system) = &input.system_default {
        if system.auth_kind == "api-key" {
            return CcSwitchNativeAccountProjection {
                kind: "api-key".to_string(),
                email: None,
                display_name: None,
                source: input.source.clone(),
            };
        }
        if system.auth_kind == "oauth"
            && let Some(email) = system.email.as_deref().filter(|s| !s.is_empty())
        {
            return CcSwitchNativeAccountProjection {
                kind: "account".to_string(),
                email: Some(email.to_string()),
                display_name: None,
                source: input.source.clone(),
            };
        }
        if !system.has_auth {
            return CcSwitchNativeAccountProjection {
                kind: "signed-out".to_string(),
                email: None,
                display_name: None,
                source: input.source.clone(),
            };
        }
    }

    CcSwitchNativeAccountProjection {
        kind: "unknown".to_string(),
        email: None,
        display_name: None,
        source: input.source.clone(),
    }
}

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ManagedSubscriptionAccountInput {
    pub id: String,
    pub email: String,
    #[serde(default)]
    pub display_name: Option<String>,
    #[serde(default)]
    pub managed_runtime: Option<String>,
    #[serde(default)]
    pub provider_account_id: Option<String>,
    #[serde(default)]
    pub workspace_account_id: Option<String>,
    #[serde(default)]
    pub organization_uuid: Option<String>,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SubscriptionProvidersInput {
    pub app: String,
    #[serde(default)]
    pub active_account_id: Option<String>,
    #[serde(default)]
    pub system_default_email: Option<String>,
    #[serde(default)]
    pub system_default_provider_account_id: Option<String>,
    #[serde(default)]
    pub system_default_workspace_account_id: Option<String>,
    #[serde(default)]
    pub system_default_organization_uuid: Option<String>,
    #[serde(default)]
    pub accounts: Vec<ManagedSubscriptionAccountInput>,
}

#[derive(Debug, Clone, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ProjectedProviderItem {
    pub id: String,
    pub name: String,
    pub current: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub authentication: Option<String>,
    #[serde(default)]
    pub models: Vec<Value>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub subscription: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub unavailable_reason: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub builtin_web_search_unavailable: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub account_fingerprint: Option<String>,
}

fn managed_account_inline_label(email: &str, display_name: Option<&str>) -> String {
    let trimmed_name = display_name.map(trim_js).filter(|s| !s.is_empty());
    match trimmed_name {
        Some(name) if name != email => format!("{name} ({email})"),
        _ => email.to_string(),
    }
}

fn find_system_default_matching_managed_index(
    input: &SubscriptionProvidersInput,
    accounts: &[&ManagedSubscriptionAccountInput],
) -> Option<usize> {
    if accounts.is_empty() {
        return None;
    }
    let sys_email = normalize_email(input.system_default_email.as_deref());
    if input.app == "codex" {
        let sys_provider = normalize_field(input.system_default_provider_account_id.as_deref());
        let sys_workspace = normalize_field(input.system_default_workspace_account_id.as_deref());

        if sys_provider.is_some() || sys_workspace.is_some() {
            return accounts.iter().position(|account| {
                let acc_provider = normalize_field(account.provider_account_id.as_deref());
                let acc_workspace = normalize_field(account.workspace_account_id.as_deref());
                if fields_conflict(sys_provider.as_deref(), acc_provider.as_deref())
                    || fields_conflict(sys_workspace.as_deref(), acc_workspace.as_deref())
                {
                    return false;
                }
                fields_agree(sys_provider.as_deref(), acc_provider.as_deref())
                    || fields_agree(sys_workspace.as_deref(), acc_workspace.as_deref())
                    || (sys_workspace.is_none()
                        && acc_provider.is_none()
                        && fields_agree(sys_provider.as_deref(), acc_workspace.as_deref()))
                    || (sys_provider.is_none()
                        && acc_workspace.is_none()
                        && fields_agree(sys_workspace.as_deref(), acc_provider.as_deref()))
            });
        }

        if let Some(sys_email) = sys_email.as_deref() {
            let mut matched: Option<usize> = None;
            for (idx, account) in accounts.iter().enumerate() {
                if normalize_email(Some(account.email.as_str())).as_deref() == Some(sys_email) {
                    if matched.is_some() {
                        return None;
                    }
                    matched = Some(idx);
                }
            }
            return matched;
        }
        return None;
    }

    if input.app == "claude" {
        let sys_org = normalize_field(input.system_default_organization_uuid.as_deref());
        if sys_org.is_some() {
            return accounts.iter().position(|account| {
                let acc_org = normalize_field(account.organization_uuid.as_deref());
                let acc_email = normalize_email(Some(account.email.as_str()));
                !fields_conflict(sys_email.as_deref(), acc_email.as_deref())
                    && fields_agree(sys_org.as_deref(), acc_org.as_deref())
            });
        }

        if let Some(sys_email) = sys_email.as_deref() {
            let mut matched: Option<usize> = None;
            for (idx, account) in accounts.iter().enumerate() {
                if normalize_email(Some(account.email.as_str())).as_deref() == Some(sys_email) {
                    if matched.is_some() {
                        return None;
                    }
                    matched = Some(idx);
                }
            }
            return matched;
        }
        return None;
    }

    None
}

/// Projects non-WSL managed accounts into CC Switch subscription provider items.
pub fn project_subscription_providers(
    input: &SubscriptionProvidersInput,
) -> Vec<ProjectedProviderItem> {
    if input.app == "antigravity" {
        return Vec::new();
    }
    let system_name = input
        .system_default_email
        .as_deref()
        .filter(|s| !s.is_empty())
        .map(ToString::to_string)
        .unwrap_or_else(|| {
            if input.app == "codex" {
                "ChatGPT".to_string()
            } else {
                "Claude".to_string()
            }
        });

    let mut seen_ids = HashSet::new();
    let mut managed_accounts = Vec::with_capacity(input.accounts.len().min(MAX_ACCOUNT_PROJECTION_ACCOUNTS));
    for account in input.accounts.iter().take(MAX_ACCOUNT_PROJECTION_ACCOUNTS) {
        if account.managed_runtime.as_deref() == Some("wsl") {
            continue;
        }
        if !seen_ids.insert(account.id.clone()) {
            continue;
        }
        managed_accounts.push(account);
    }

    let matched_managed_idx =
        find_system_default_matching_managed_index(input, &managed_accounts);

    let mut out = Vec::with_capacity(managed_accounts.len() + usize::from(matched_managed_idx.is_none()));
    if matched_managed_idx.is_none() {
        out.push(ProjectedProviderItem {
            id: "account:system".to_string(),
            name: system_name,
            current: input.active_account_id.is_none(),
            authentication: Some("official".to_string()),
            models: Vec::new(),
            subscription: Some(true),
            unavailable_reason: None,
            builtin_web_search_unavailable: None,
            account_fingerprint: None,
        });
    }

    for (idx, account) in managed_accounts.iter().enumerate() {
        let is_current = input.active_account_id.as_deref() == Some(account.id.as_str())
            || (input.active_account_id.is_none() && matched_managed_idx == Some(idx));
        out.push(ProjectedProviderItem {
            id: format!("account:{}", account.id),
            name: managed_account_inline_label(&account.email, account.display_name.as_deref()),
            current: is_current,
            authentication: Some("official".to_string()),
            models: Vec::new(),
            subscription: Some(true),
            unavailable_reason: None,
            builtin_web_search_unavailable: None,
            account_fingerprint: None,
        });
    }
    out
}

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProviderGroupInput {
    pub app: String,
    #[serde(default)]
    pub providers: Vec<ProjectedProviderItem>,
    #[serde(default)]
    pub native_account: Option<Value>,
}

#[derive(Debug, Clone, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ProviderGroupProjection {
    pub app: String,
    pub providers: Vec<ProjectedProviderItem>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub native_account: Option<Value>,
    /// BUG-009: mutually exclusive with named subscription / official accounts.
    pub show_native: bool,
    pub deduped_count: usize,
}

fn is_named_official_or_subscription(provider: &ProjectedProviderItem) -> bool {
    provider.subscription == Some(true) || provider.authentication.as_deref() == Some("official")
}

/// Deduplicates provider items by ID and canonical account fingerprint, and computes
/// `showNative` strictly enforcing BUG-009 mutual exclusion.
pub fn project_provider_groups(groups: &[ProviderGroupInput]) -> Vec<ProviderGroupProjection> {
    let mut results = Vec::with_capacity(groups.len().min(MAX_ACCOUNT_PROJECTION_GROUPS));

    for group in groups.iter().take(MAX_ACCOUNT_PROJECTION_GROUPS) {
        let mut deduped: Vec<ProjectedProviderItem> = Vec::new();
        let mut id_to_index = std::collections::HashMap::<String, usize>::new();
        let mut fp_to_index = std::collections::HashMap::<String, usize>::new();
        let mut deduped_count = 0usize;

        for item in group.providers.iter().take(MAX_ACCOUNT_PROJECTION_PROVIDERS) {
            if let Some(&existing_idx) = id_to_index.get(&item.id) {
                if item.current {
                    deduped[existing_idx].current = true;
                }
                deduped_count += 1;
                continue;
            }
            if is_named_official_or_subscription(item)
                && let Some(fp) = normalize_field(item.account_fingerprint.as_deref())
            {
                if let Some(&existing_idx) = fp_to_index.get(&fp) {
                    if item.current {
                        deduped[existing_idx].current = true;
                    }
                    deduped_count += 1;
                    continue;
                }
                fp_to_index.insert(fp, deduped.len());
            }
            id_to_index.insert(item.id.clone(), deduped.len());
            deduped.push(item.clone());
        }

        let show_native = if group.app == "antigravity" {
            deduped.is_empty()
        } else {
            !deduped.iter().any(is_named_official_or_subscription)
        };

        results.push(ProviderGroupProjection {
            app: group.app.clone(),
            providers: deduped,
            native_account: group.native_account.clone(),
            show_native,
            deduped_count,
        });
    }

    results
}

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AntigravityStoredAccountMetaInput {
    pub id: String,
    #[serde(default)]
    pub email: Option<String>,
    #[serde(default)]
    pub subject: Option<String>,
    #[serde(default)]
    pub avatar_url: Option<String>,
    #[serde(default)]
    pub has_avatar_url: bool,
    #[serde(default)]
    pub plan_type: Option<String>,
    #[serde(default)]
    pub extracted_plan_type: Option<String>,
    pub auth_method: String,
    pub created_at: i64,
    pub updated_at: i64,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AntigravityCurrentAccountMetaInput {
    #[serde(default)]
    pub identity_present: bool,
    #[serde(default)]
    pub email: Option<String>,
    #[serde(default)]
    pub subject: Option<String>,
    #[serde(default)]
    pub avatar_url: Option<String>,
    #[serde(default)]
    pub has_avatar_url: bool,
    #[serde(default)]
    pub plan_type: Option<String>,
    pub auth_method: String,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AntigravityAccountStateInput {
    #[serde(default)]
    pub accounts: Vec<AntigravityStoredAccountMetaInput>,
    #[serde(default)]
    pub selected_account_id: Option<String>,
    #[serde(default)]
    pub active_account_id: Option<String>,
    #[serde(default)]
    pub current: Option<AntigravityCurrentAccountMetaInput>,
}

#[derive(Debug, Clone, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AntigravityProjectedAccountSummary {
    pub id: String,
    pub email: Option<String>,
    pub subject: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub avatar_url: Option<Option<String>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub plan_type: Option<String>,
    pub auth_method: String,
    pub created_at: i64,
    pub updated_at: i64,
}

#[derive(Debug, Clone, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AntigravityProjectedCurrentAccount {
    pub email: Option<String>,
    pub subject: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub avatar_url: Option<Option<String>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub plan_type: Option<String>,
    pub auth_method: String,
    pub identity_known: bool,
}

#[derive(Debug, Clone, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AntigravityAccountStateProjection {
    pub accounts: Vec<AntigravityProjectedAccountSummary>,
    pub active_account_id: Option<String>,
    pub selected_account_id: Option<String>,
    pub current_account: Option<AntigravityProjectedCurrentAccount>,
}

/// Projects Antigravity display metadata only; credentials never cross into Rust.
pub fn project_antigravity_account_state(
    input: &AntigravityAccountStateInput,
) -> AntigravityAccountStateProjection {
    let mut seen_ids = HashSet::new();
    let mut accounts = Vec::with_capacity(input.accounts.len().min(MAX_ACCOUNT_PROJECTION_ACCOUNTS));
    let mut active_account: Option<&AntigravityStoredAccountMetaInput> = None;

    for account in input.accounts.iter().take(MAX_ACCOUNT_PROJECTION_ACCOUNTS) {
        if !seen_ids.insert(account.id.clone()) {
            continue;
        }
        if input.active_account_id.as_deref() == Some(account.id.as_str()) {
            active_account = Some(account);
        }
        let plan_type = normalize_field(account.plan_type.as_deref())
            .or_else(|| normalize_field(account.extracted_plan_type.as_deref()));
        accounts.push(AntigravityProjectedAccountSummary {
            id: account.id.clone(),
            email: account.email.clone(),
            subject: account.subject.clone(),
            avatar_url: if account.has_avatar_url {
                Some(account.avatar_url.clone())
            } else {
                None
            },
            plan_type,
            auth_method: account.auth_method.clone(),
            created_at: account.created_at,
            updated_at: account.updated_at,
        });
    }

    let current_account = input.current.as_ref().map(|current| {
        let subject = current
            .subject
            .clone()
            .or_else(|| active_account.and_then(|a| a.subject.clone()));
        let avatar_url = if let Some(active) = active_account.filter(|a| a.has_avatar_url) {
            Some(active.avatar_url.clone())
        } else if current.has_avatar_url {
            Some(current.avatar_url.clone())
        } else {
            None
        };
        let active_plan_type = active_account.and_then(|active| {
            normalize_field(active.plan_type.as_deref())
                .or_else(|| normalize_field(active.extracted_plan_type.as_deref()))
        });
        let current_plan_type = normalize_field(current.plan_type.as_deref()).or(active_plan_type);
        let email = if current.identity_present {
            current.email.clone()
        } else {
            active_account.and_then(|a| a.email.clone())
        };
        AntigravityProjectedCurrentAccount {
            email,
            subject: subject.clone(),
            avatar_url,
            plan_type: current_plan_type,
            auth_method: current.auth_method.clone(),
            identity_known: subject.is_some(),
        }
    });

    AntigravityAccountStateProjection {
        accounts,
        active_account_id: active_account.map(|a| a.id.clone()),
        selected_account_id: input.selected_account_id.clone(),
        current_account,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn fingerprint_prevents_delimiter_collision() {
        let a = normalize_account_fingerprint(&AccountFingerprintInput {
            provider: "codex".to_string(),
            subject: None,
            provider_account_id: Some("acct|ws|1".to_string()),
            workspace_account_id: Some("2".to_string()),
            organization_uuid: None,
            email: Some("User@Example.COM".to_string()),
        });
        let b = normalize_account_fingerprint(&AccountFingerprintInput {
            provider: "codex".to_string(),
            subject: None,
            provider_account_id: Some("acct".to_string()),
            workspace_account_id: Some("ws|1|2".to_string()),
            organization_uuid: None,
            email: Some("user@example.com".to_string()),
        });
        assert_eq!(a.strength, "strong");
        assert_eq!(b.strength, "strong");
        assert_ne!(a.fingerprint, b.fingerprint);
        assert_eq!(a.normalized_email.as_deref(), Some("user@example.com"));
    }

    #[test]
    fn bug_009_mutual_exclusion_hides_native_when_official_or_subscription_exists() {
        let groups = vec![
            ProviderGroupInput {
                app: "codex".to_string(),
                providers: vec![ProjectedProviderItem {
                    id: "account:system".to_string(),
                    name: "alice@example.com".to_string(),
                    current: true,
                    authentication: Some("official".to_string()),
                    models: vec![],
                    subscription: Some(true),
                    unavailable_reason: None,
                    builtin_web_search_unavailable: None,
                    account_fingerprint: Some("codex|email|17:alice@example.com".to_string()),
                }],
                native_account: None,
            },
            ProviderGroupInput {
                app: "claude".to_string(),
                providers: vec![ProjectedProviderItem {
                    id: "ccs-api-1".to_string(),
                    name: "Third Party API".to_string(),
                    current: false,
                    authentication: Some("api".to_string()),
                    models: vec![],
                    subscription: None,
                    unavailable_reason: None,
                    builtin_web_search_unavailable: None,
                    account_fingerprint: None,
                }],
                native_account: None,
            },
            ProviderGroupInput {
                app: "antigravity".to_string(),
                providers: vec![],
                native_account: None,
            },
        ];

        let projected = project_provider_groups(&groups);
        assert!(!projected[0].show_native);
        assert!(projected[1].show_native);
        assert!(projected[2].show_native);
    }

    #[test]
    fn provider_dedupe_merges_duplicate_fingerprint_and_preserves_current() {
        let groups = vec![ProviderGroupInput {
            app: "codex".to_string(),
            providers: vec![
                ProjectedProviderItem {
                    id: "account:system".to_string(),
                    name: "alice@example.com".to_string(),
                    current: false,
                    authentication: Some("official".to_string()),
                    models: vec![],
                    subscription: Some(true),
                    unavailable_reason: None,
                    builtin_web_search_unavailable: None,
                    account_fingerprint: Some("codex|id|4:acc1|ws|3:ws1".to_string()),
                },
                ProjectedProviderItem {
                    id: "account:managed-1".to_string(),
                    name: "Work (alice@example.com)".to_string(),
                    current: true,
                    authentication: Some("official".to_string()),
                    models: vec![],
                    subscription: Some(true),
                    unavailable_reason: None,
                    builtin_web_search_unavailable: None,
                    account_fingerprint: Some("codex|id|4:acc1|ws|3:ws1".to_string()),
                },
            ],
            native_account: None,
        }];
        let projected = project_provider_groups(&groups);
        assert_eq!(projected[0].providers.len(), 1);
        assert!(projected[0].providers[0].current);
        assert_eq!(projected[0].deduped_count, 1);
        assert!(!projected[0].show_native);
    }

    #[test]
    fn codex_metadata_preserves_nel_and_maps_plan_workspace_label() {
        let meta = parse_codex_account_metadata(&CodexAccountMetadataInput {
            auth_mode: Some("chatgpt".to_string()),
            email: Some("  dev@example.com\u{0085}".to_string()),
            chatgpt_plan_type: Some("plus".to_string()),
            chatgpt_account_id: Some("acct-123".to_string()),
            ..Default::default()
        });
        assert_eq!(meta.auth_kind, "oauth");
        assert_eq!(meta.email.as_deref(), Some("dev@example.com\u{0085}"));
        assert_eq!(meta.workspace_label.as_deref(), Some("Personal (Plus)"));
        assert_eq!(meta.provider_account_id.as_deref(), Some("acct-123"));
        assert!(meta.fingerprint.is_some());
    }

    #[test]
    fn sensitive_key_audit_detects_secrets_recursively() {
        assert_eq!(
            find_sensitive_metadata_key(&json!({ "nested": { "accessToken": "sk-123" } })),
            Some("accessToken".to_string())
        );
        assert_eq!(
            find_sensitive_metadata_key(&json!({ "email": "a@b.com", "planType": "Pro" })),
            None
        );
    }

    #[test]
    fn subscription_projection_folds_system_default_when_codex_workspace_matches() {
        let projected = project_subscription_providers(&SubscriptionProvidersInput {
            app: "codex".to_string(),
            active_account_id: Some("managed-team".to_string()),
            system_default_email: Some("owner@example.com".to_string()),
            system_default_provider_account_id: Some("acct-team-1".to_string()),
            system_default_workspace_account_id: Some("acct-team-1".to_string()),
            system_default_organization_uuid: None,
            accounts: vec![ManagedSubscriptionAccountInput {
                id: "managed-team".to_string(),
                email: "owner@example.com".to_string(),
                display_name: None,
                managed_runtime: Some("host".to_string()),
                provider_account_id: Some("acct-team-1".to_string()),
                workspace_account_id: Some("acct-team-1".to_string()),
                organization_uuid: None,
            }],
        });
        assert_eq!(projected.len(), 1);
        assert_eq!(projected[0].id, "account:managed-team");
        assert!(projected[0].current);
    }

    #[test]
    fn subscription_projection_inherits_current_when_folded_system_default_is_active() {
        let projected = project_subscription_providers(&SubscriptionProvidersInput {
            app: "codex".to_string(),
            active_account_id: None,
            system_default_email: Some("owner@example.com".to_string()),
            system_default_provider_account_id: Some("acct-team-1".to_string()),
            system_default_workspace_account_id: None,
            system_default_organization_uuid: None,
            accounts: vec![ManagedSubscriptionAccountInput {
                id: "managed-team".to_string(),
                email: "owner@example.com".to_string(),
                display_name: Some("Team".to_string()),
                managed_runtime: None,
                provider_account_id: Some("acct-team-1".to_string()),
                workspace_account_id: Some("acct-team-1".to_string()),
                organization_uuid: None,
            }],
        });
        assert_eq!(projected.len(), 1);
        assert_eq!(projected[0].id, "account:managed-team");
        assert!(projected[0].current);
    }

    #[test]
    fn subscription_projection_preserves_distinct_workspaces_for_same_email() {
        let projected = project_subscription_providers(&SubscriptionProvidersInput {
            app: "codex".to_string(),
            active_account_id: Some("managed-team".to_string()),
            system_default_email: Some("owner@example.com".to_string()),
            system_default_provider_account_id: Some("acct-personal".to_string()),
            system_default_workspace_account_id: Some("acct-personal".to_string()),
            system_default_organization_uuid: None,
            accounts: vec![ManagedSubscriptionAccountInput {
                id: "managed-team".to_string(),
                email: "owner@example.com".to_string(),
                display_name: Some("Team".to_string()),
                managed_runtime: Some("host".to_string()),
                provider_account_id: Some("acct-team".to_string()),
                workspace_account_id: Some("acct-team".to_string()),
                organization_uuid: None,
            }],
        });
        assert_eq!(projected.len(), 2);
        assert_eq!(projected[0].id, "account:system");
        assert!(!projected[0].current);
        assert_eq!(projected[1].id, "account:managed-team");
        assert!(projected[1].current);
    }

    #[test]
    fn subscription_projection_folds_or_preserves_claude_by_organization_uuid() {
        let folded = project_subscription_providers(&SubscriptionProvidersInput {
            app: "claude".to_string(),
            active_account_id: None,
            system_default_email: Some("dev@example.com".to_string()),
            system_default_provider_account_id: None,
            system_default_workspace_account_id: None,
            system_default_organization_uuid: Some("org-same".to_string()),
            accounts: vec![ManagedSubscriptionAccountInput {
                id: "cl-1".to_string(),
                email: "dev@example.com".to_string(),
                display_name: None,
                managed_runtime: Some("host".to_string()),
                provider_account_id: None,
                workspace_account_id: None,
                organization_uuid: Some("org-same".to_string()),
            }],
        });
        assert_eq!(folded.len(), 1);
        assert_eq!(folded[0].id, "account:cl-1");
        assert!(folded[0].current);

        let distinct = project_subscription_providers(&SubscriptionProvidersInput {
            app: "claude".to_string(),
            active_account_id: Some("cl-1".to_string()),
            system_default_email: Some("dev@example.com".to_string()),
            system_default_provider_account_id: None,
            system_default_workspace_account_id: None,
            system_default_organization_uuid: Some("org-personal".to_string()),
            accounts: vec![ManagedSubscriptionAccountInput {
                id: "cl-1".to_string(),
                email: "dev@example.com".to_string(),
                display_name: None,
                managed_runtime: Some("host".to_string()),
                provider_account_id: None,
                workspace_account_id: None,
                organization_uuid: Some("org-team".to_string()),
            }],
        });
        assert_eq!(distinct.len(), 2);
        assert_eq!(distinct[0].id, "account:system");
        assert_eq!(distinct[1].id, "account:cl-1");
    }
}
