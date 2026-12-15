use crate::HistoryError;
use rusqlite::types::ValueRef;
use rusqlite::{Connection, OpenFlags, OptionalExtension, params};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::io::{BufRead, Read, Write};
use std::path::Path;
use std::time::Duration;

pub const SESSION_LIST_DEFAULT_LIMIT: usize = 100;
pub const SESSION_LIST_MAX_LIMIT: usize = 500;
pub const SESSION_LIST_MAX_REQUEST_BYTES: usize = 64 * 1024;
pub const SESSION_LIST_MAX_RECORD_JSON_BYTES: usize = 1024 * 1024;
pub const SESSION_LIST_MAX_TAB_ROWS: usize = 2_000;
pub const SESSION_LIST_MAX_BACKGROUND_IDS: usize = 1_000;
pub const SESSION_LIST_MAX_BACKGROUND_BYTES: usize = 128 * 1024;
pub const SESSION_LIST_MAX_CURSOR_BYTES: usize = 64;
const MAX_SAFE_INT: i64 = 9_007_199_254_740_991;
const SQLITE_BUSY_TIMEOUT_MS: u64 = 5_000;

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct SessionListCommand {
    #[serde(default)]
    id: Option<u64>,
    #[serde(default)]
    op: Option<String>,
    #[serde(default)]
    limit: Option<i64>,
    #[serde(default)]
    cursor: Option<String>,
    #[serde(default)]
    with_removed: Option<bool>,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SessionListLocation {
    pub execution_host_id: String,
    pub wsl_distro: Option<String>,
    pub workspace_id: String,
    pub workspace_kind: String,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SessionListLastTurn {
    pub state: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub outcome: Option<String>,
    pub at: i64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub prompt: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub reply: Option<String>,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SessionListRow {
    pub session_id: String,
    pub readable: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub unreadable_reason: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub provider: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub conversation_name: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub conversation_name_source: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub location: Option<SessionListLocation>,
    pub created_at: i64,
    pub updated_at: i64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub last_turn: Option<SessionListLastTurn>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub slept_at: Option<i64>,
    pub never_started: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub forked_from_session_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub forked_from_plain_name: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub tab_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub tab_position: Option<i64>,
    pub background: bool,
    pub status: String,
    pub unread: bool,
}

#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionListStatusCounts {
    pub idle: usize,
    pub working: usize,
    pub done: usize,
    pub failed: usize,
    pub interrupted: usize,
    pub unconfirmed: usize,
    pub unreadable: usize,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionListAggregate {
    pub total: usize,
    pub readable: usize,
    pub unreadable: usize,
    pub unread: usize,
    pub status_counts: SessionListStatusCounts,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct SessionListResponse {
    #[serde(skip_serializing_if = "Option::is_none")]
    id: Option<u64>,
    ok: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    error: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    sessions: Option<Vec<SessionListRow>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    aggregate: Option<SessionListAggregate>,
    #[serde(skip_serializing_if = "Option::is_none")]
    next_cursor: Option<Option<String>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    has_more: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    limit: Option<usize>,
    #[serde(skip_serializing_if = "Option::is_none")]
    scanned_rows: Option<usize>,
    #[serde(skip_serializing_if = "Option::is_none")]
    removed_session_ids: Option<Vec<String>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    resync_required: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    changes_cursor: Option<String>,
}

impl SessionListResponse {
    fn error(id: Option<u64>, message: impl Into<String>) -> Self {
        Self {
            id,
            ok: false,
            error: Some(message.into()),
            sessions: None,
            aggregate: None,
            next_cursor: None,
            has_more: None,
            limit: None,
            scanned_rows: None,
            removed_session_ids: None,
            resync_required: None,
            changes_cursor: None,
        }
    }
}

#[derive(Default)]
struct SessionListTracker {
    baseline: Option<std::collections::BTreeMap<String, (i64, i64)>>,
    building: Option<std::collections::BTreeMap<String, (i64, i64)>>,
    building_max: Option<(i64, i64)>,
}

struct RawProjectionRow {
    row_id: i64,
    event_updated_at: i64,
    session_id: Option<String>,
    record_json: Option<String>,
    record_bytes: i64,
}

struct TabContext {
    recorded: bool,
    tab_by_session: std::collections::BTreeMap<String, (String, i64)>,
    background: std::collections::BTreeSet<String>,
}

struct ParsedRecord {
    provider: String,
    conversation_name: Option<String>,
    conversation_name_source: Option<String>,
    location: SessionListLocation,
    created_at: i64,
    updated_at: i64,
    last_turn: Option<SessionListLastTurn>,
    slept_at: Option<i64>,
    never_started: bool,
    forked_from_session_id: Option<String>,
    forked_from_plain_name: Option<bool>,
}

fn js_len(value: &str) -> usize {
    value.encode_utf16().count()
}

fn is_safe_int(value: Option<&Value>) -> bool {
    value
        .and_then(Value::as_i64)
        .is_some_and(|number| (-MAX_SAFE_INT..=MAX_SAFE_INT).contains(&number))
}

fn is_nonneg_safe_int(value: Option<&Value>) -> bool {
    value
        .and_then(Value::as_i64)
        .is_some_and(|number| (0..=MAX_SAFE_INT).contains(&number))
}

fn bounded_string(value: Option<&Value>, max: usize) -> Option<&str> {
    let text = value?.as_str()?;
    let length = js_len(text);
    (length > 0 && length <= max).then_some(text)
}

fn is_agent_session_id(value: &str) -> bool {
    let bytes = value.as_bytes();
    (8..=128).contains(&bytes.len())
        && bytes
            .iter()
            .all(|byte| byte.is_ascii_alphanumeric() || *byte == b'_' || *byte == b'-')
}

fn is_structured_agent_id(value: &str) -> bool {
    let bytes = value.as_bytes();
    !bytes.is_empty()
        && bytes.len() <= 64
        && bytes[0].is_ascii_alphabetic()
        && bytes
            .iter()
            .all(|byte| byte.is_ascii_alphanumeric() || *byte == b'_' || *byte == b'-')
}

fn is_namespace_part(value: &str) -> bool {
    is_structured_agent_id(value)
}

fn is_handle_field(value: &str) -> bool {
    let length = js_len(value);
    length > 0 && length <= 512 && value.trim() == value
}

fn handle_key_and_root(handle: &Value) -> Option<(String, String)> {
    let object = handle.as_object()?;
    if object.contains_key("provider")
        && ["transport", "agent", "nativeId", "resumeCursor"]
            .iter()
            .any(|field| object.contains_key(*field))
    {
        return None;
    }
    if let Some(provider) = object.get("provider") {
        match provider.as_str()? {
            "claude" => {
                let session_id = bounded_string(object.get("sessionId"), 512)?;
                if !is_handle_field(session_id) {
                    return None;
                }
                let leaf = object.get("leafUuid")?;
                let leaf_value = if leaf.is_null() {
                    None
                } else {
                    let leaf_text = bounded_string(Some(leaf), 512)?;
                    if !is_handle_field(leaf_text) {
                        return None;
                    }
                    Some(leaf_text)
                };
                let leaf_json = match leaf_value {
                    Some(text) => serde_json::to_string(text).ok()?,
                    None => "null".to_string(),
                };
                let session_json = serde_json::to_string(session_id).ok()?;
                let key = format!("claude:[{session_json},{leaf_json}]");
                let root = format!("claude:{session_json}");
                return Some((key, root));
            }
            "codex" => {
                let thread_id = bounded_string(object.get("threadId"), 512)?;
                if !is_handle_field(thread_id) {
                    return None;
                }
                let json = serde_json::to_string(thread_id).ok()?;
                let root = format!("codex:{json}");
                return Some((root.clone(), root));
            }
            other if other == "transport" || other == "agent" => return None,
            _ => return None,
        }
    }
    let transport = bounded_string(object.get("transport"), 64)?;
    let agent = bounded_string(object.get("agent"), 64)?;
    let native_id = bounded_string(object.get("nativeId"), 512)?;
    if !is_namespace_part(transport)
        || !is_namespace_part(agent)
        || !is_handle_field(native_id)
    {
        return None;
    }
    let legacy = (transport == "claude-sdk" && agent == "claude")
        || (transport == "codex-app-server" && agent == "codex");
    let resume = object.get("resumeCursor");
    if let Some(cursor) = resume {
        if legacy {
            let cursor_text = bounded_string(Some(cursor), 512)?;
            if !is_handle_field(cursor_text) {
                return None;
            }
            if transport == "codex-app-server" {
                return None;
            }
        } else {
            let cursor_text = cursor.as_str()?;
            let cursor_len = js_len(cursor_text);
            if cursor_len == 0 || cursor_len > 4096 {
                return None;
            }
        }
    }
    if legacy {
        return None;
    }
    let root = format!(
        "{transport}/{agent}:{}",
        serde_json::to_string(native_id).ok()?
    );
    Some((root.clone(), root))
}

fn handle_is_legacy(handle: &Value) -> bool {
    let Some(object) = handle.as_object() else {
        return false;
    };
    if object.contains_key("provider") {
        return true;
    }
    matches!(
        (object.get("transport").and_then(Value::as_str), object.get("agent").and_then(Value::as_str)),
        (Some("claude-sdk"), Some("claude")) | (Some("codex-app-server"), Some("codex"))
    )
}

fn handle_key_allowed(handle: &Value, value: Option<&Value>) -> bool {
    let Some(text) = value.and_then(Value::as_str) else {
        return false;
    };
    let length = js_len(text);
    if handle_is_legacy(handle) {
        length > 0 && length <= 512 && text.trim() == text
    } else {
        length > 0 && length <= 8192
    }
}

struct PreviousHandleLink {
    key: String,
    root: String,
    minted_at_fence: i64,
    namespace: (String, String),
}

struct ValidatedHandleLink {
    link_id: String,
    origin: String,
    namespace: (String, String),
    key: String,
    minted_at_fence: i64,
    root: String,
    forked_from_key: Option<String>,
}

fn validate_handle_link(link: &Value) -> Option<ValidatedHandleLink> {
    let object = link.as_object()?;
    let link_id = object.get("linkId")?.as_str()?;
    let link_bytes = link_id.as_bytes();
    if link_bytes.is_empty()
        || link_bytes.len() > 128
        || !link_bytes
            .iter()
            .all(|byte| byte.is_ascii_alphanumeric() || *byte == b'_' || *byte == b'-')
    {
        return None;
    }
    let origin = object.get("origin")?.as_str()?.to_string();
    if !matches!(origin.as_str(), "created" | "adopted" | "resumed" | "forked") {
        return None;
    }
    let minted_at_fence = object.get("mintedAtFence").filter(|v| is_nonneg_safe_int(Some(v)))?.as_i64()?;
    object
        .get("observedAt")
        .filter(|v| is_safe_int(Some(v)))?
        .as_i64()?;
    let handle = object.get("handle")?;
    let (key, root) = handle_key_and_root(handle)?;
    let namespace = handle_namespace(handle)?;
    let forked_from_key = object.get("forkedFromKey");
    if origin == "forked" {
        if !handle_key_allowed(handle, forked_from_key) {
            return None;
        }
    } else if forked_from_key.is_some() {
        return None;
    }
    if let Some(supersedes) = object.get("supersedesKey")
        && (origin != "created" || !handle_key_allowed(handle, Some(supersedes)))
    {
        return None;
    }
    if let Some(replaces) = object.get("replaces") {
        let replaces_object = replaces.as_object()?;
        let key_value = replaces_object.get("key")?;
        if origin != "created"
            || handle_is_legacy(handle)
            || !handle_key_allowed(handle, Some(key_value))
            || replaces_object.get("reason").and_then(Value::as_str).is_none_or(|reason| {
                let length = js_len(reason);
                length == 0 || length > 64
            })
            || !is_nonneg_safe_int(replaces_object.get("replacedAt"))
        {
            return None;
        }
    }
    let forked_key_value = if origin == "forked" {
        forked_from_key.and_then(Value::as_str).map(str::to_string)
    } else {
        None
    };
    Some(ValidatedHandleLink {
        link_id: link_id.to_string(),
        origin,
        namespace,
        key,
        minted_at_fence,
        root,
        forked_from_key: forked_key_value,
    })
}

fn handle_namespace(handle: &Value) -> Option<(String, String)> {
    let object = handle.as_object()?;
    if let Some(provider) = object.get("provider") {
        return match provider.as_str()? {
            "claude" => Some(("claude-sdk".to_string(), "claude".to_string())),
            "codex" => Some(("codex-app-server".to_string(), "codex".to_string())),
            _ => None,
        };
    }
    Some((
        bounded_string(object.get("transport"), 64)?.to_string(),
        bounded_string(object.get("agent"), 64)?.to_string(),
    ))
}

fn validate_handle_chain(value: &Value) -> bool {
    let Some(links) = value.as_array() else {
        return false;
    };
    if links.len() > 256 {
        return false;
    }
    let mut seen_ids = std::collections::BTreeSet::new();
    let mut previous: Option<PreviousHandleLink> = None;
    for link in links {
        let Some(validated) = validate_handle_link(link) else {
            return false;
        };
        if !seen_ids.insert(validated.link_id) {
            return false;
        }
        let namespace = validated.namespace.clone();
        if let Some(prev) = previous.take() {
            if namespace != prev.namespace || validated.minted_at_fence < prev.minted_at_fence {
                return false;
            }
            let same_root = validated.root == prev.root;
            match validated.origin.as_str() {
                "created" => {
                    let supersedes = link.get("supersedesKey").is_some();
                    if !supersedes {
                        let replaces_key = link
                            .get("replaces")
                            .and_then(|value| value.get("key"))
                            .and_then(Value::as_str);
                        if replaces_key != Some(prev.key.as_str()) || same_root {
                            return false;
                        }
                    }
                }
                "adopted" => return false,
                "resumed" => {
                    if !same_root {
                        return false;
                    }
                }
                "forked" => {
                    if same_root
                        || validated.forked_from_key.as_deref() != Some(prev.key.as_str())
                    {
                        return false;
                    }
                }
                _ => return false,
            }
        } else if !matches!(validated.origin.as_str(), "created" | "adopted")
            || link.get("replaces").is_some_and(|value| !value.is_null())
        {
            return false;
        }
        previous = Some(PreviousHandleLink {
            key: validated.key,
            root: validated.root,
            minted_at_fence: validated.minted_at_fence,
            namespace,
        });
    }
    true
}

fn validate_account_home(value: &Value) -> bool {
    let Some(object) = value.as_object() else {
        return false;
    };
    if !object.contains_key("kind") {
        let Some(variable) = object.get("variable").and_then(Value::as_str) else {
            return false;
        };
        let var_bytes = variable.as_bytes();
        if var_bytes.is_empty()
            || var_bytes.len() > 128
            || !(var_bytes[0].is_ascii_alphabetic() || var_bytes[0] == b'_')
            || !var_bytes
                .iter()
                .all(|byte| byte.is_ascii_alphanumeric() || *byte == b'_')
        {
            return false;
        }
        let Some(path) = object.get("path").and_then(Value::as_str) else {
            return false;
        };
        let length = js_len(path);
        return length > 0 && length <= 4096 && !path.contains('\0');
    }
    if object.get("kind").and_then(Value::as_str) != Some("opencode") {
        return false;
    }
    let Some(locator) = object.get("locator").and_then(Value::as_object) else {
        return false;
    };
    match locator.get("kind").and_then(Value::as_str) {
        Some("unmanaged") => true,
        Some("managed") => locator
            .get("managedProfileId")
            .and_then(Value::as_str)
            .is_some_and(is_profile_id),
        _ => false,
    }
}

fn is_profile_id(value: &str) -> bool {
    let bytes = value.as_bytes();
    if bytes.len() != 36 {
        return false;
    }
    let hex = |byte: u8| byte.is_ascii_hexdigit();
    let groups = [8usize, 4, 4, 4, 12];
    let mut index = 0;
    for (group_index, group) in groups.iter().enumerate() {
        if group_index > 0 {
            if bytes.get(index) != Some(&b'-') {
                return false;
            }
            index += 1;
        }
        for _ in 0..*group {
            if !bytes.get(index).copied().is_some_and(hex) {
                return false;
            }
            index += 1;
        }
    }
    matches!(bytes[14], b'1'..=b'8')
        && matches!(bytes[19].to_ascii_lowercase(), b'8' | b'9' | b'a' | b'b')
}

fn validate_owner_process(value: &Value) -> bool {
    let Some(object) = value.as_object() else {
        return false;
    };
    bounded_string(object.get("hostId"), 512).is_some()
        && object
            .get("pid")
            .and_then(Value::as_i64)
            .is_some_and(|pid| pid > 0 && pid <= MAX_SAFE_INT)
        && match object.get("processStartTimeMs") {
            Some(value) if value.is_null() => true,
            Some(value) => is_nonneg_safe_int(Some(value)),
            None => false,
        }
        && bounded_string(object.get("spawnToken"), 512).is_some()
        && match object.get("runtime") {
            None => true,
            Some(value) => bounded_string(Some(value), 512).is_some(),
        }
}

fn validate_death_evidence(value: &Value) -> bool {
    let Some(object) = value.as_object() else {
        return false;
    };
    let kind = object.get("kind").and_then(Value::as_str);
    if !matches!(
        kind,
        Some("exit-observed" | "kill-delivered" | "pid-absent" | "identity-mismatch")
    ) {
        return false;
    }
    if bounded_string(object.get("detail"), 512).is_none() {
        return false;
    }
    let Some(observed_at) = object.get("observedAt").filter(|v| is_nonneg_safe_int(Some(v))) else {
        return false;
    };
    if let Some(owner_fence) = object.get("ownerFence")
        && !is_nonneg_safe_int(Some(owner_fence))
    {
        return false;
    }
    if let Some(last_proven) = object.get("lastProvenAliveAt")
        && (!is_nonneg_safe_int(Some(last_proven))
            || last_proven.as_i64() > observed_at.as_i64())
    {
        return false;
    }
    if let Some(runtime_end) = object.get("runtimeEnd")
        && bounded_string(Some(runtime_end), 512).is_none()
    {
        return false;
    }
    true
}

struct DecodedLease {
    claim_status: String,
    runtime_fence: i64,
    handoff_stage: Option<String>,
    owner_process_present: bool,
    reserved_spawn_token_present: bool,
    proven_handle_link_id: Option<String>,
    minimum_next_fence_present: bool,
}

fn validate_observation_lease(value: &Value) -> Option<DecodedLease> {
    let object = value.as_object()?;
    let session_id = object.get("sessionId")?.as_str()?;
    if !is_agent_session_id(session_id) {
        return None;
    }
    let runtime_kind = object.get("runtimeKind")?.as_str()?;
    if !matches!(runtime_kind, "native" | "tui") {
        return None;
    }
    let runtime_fence = object
        .get("runtimeFence")
        .filter(|v| is_nonneg_safe_int(Some(v)))?
        .as_i64()?;
    let handoff_stage = match object.get("handoffStage") {
        None => return None,
        Some(value) if value.is_null() => None,
        Some(value) => {
            let text = value.as_str()?;
            if !matches!(
                text,
                "preparing"
                    | "old-owner-stopped"
                    | "new-owner-proving"
                    | "recovering"
                    | "manual-recovery"
            ) {
                return None;
            }
            Some(text.to_string())
        }
    };
    let proven_handle_link_id = match object.get("provenHandleLinkId") {
        None => return None,
        Some(value) if value.is_null() => None,
        Some(value) => Some(bounded_string(Some(value), 128)?.to_string()),
    };
    let owner_process = object.get("ownerProcess")?;
    let owner_process_present = if owner_process.is_null() {
        false
    } else if validate_owner_process(owner_process) {
        true
    } else {
        return None;
    };
    let reserved_spawn_token_present = match object.get("reservedSpawnToken") {
        None => return None,
        Some(value) if value.is_null() => false,
        Some(value) => {
            bounded_string(Some(value), 512)?;
            true
        }
    };
    if !is_safe_int(object.get("leaseDeadlineAt")) || !is_safe_int(object.get("lastRenewedAt")) {
        return None;
    }
    match object.get("handoffOperationId") {
        None => return None,
        Some(value) if value.is_null() => {}
        Some(value) => {
            bounded_string(Some(value), 512)?;
        }
    }
    bounded_string(object.get("claimKeyId"), 512)?;
    let claim_status = object.get("claimStatus")?.as_str()?;
    if !matches!(
        claim_status,
        "reserved" | "live" | "conflicted" | "released"
    ) {
        return None;
    }
    if !object.get("unreconciled").and_then(Value::as_bool).is_some() {
        return None;
    }
    match object.get("deathEvidence") {
        None => return None,
        Some(value) if value.is_null() => {}
        Some(value) => {
            if !validate_death_evidence(value) {
                return None;
            }
        }
    }
    let minimum_next_fence_present = match object.get("minimumNextFence") {
        None => false,
        Some(value) => {
            if !is_nonneg_safe_int(Some(value)) {
                return None;
            }
            true
        }
    };
    Some(DecodedLease {
        claim_status: claim_status.to_string(),
        runtime_fence,
        handoff_stage,
        owner_process_present,
        reserved_spawn_token_present,
        proven_handle_link_id,
        minimum_next_fence_present,
    })
}

fn normalize_claim_status(lease: &mut DecodedLease, runtime_kind: &str) {
    let legacy_stage = matches!(
        lease.handoff_stage.as_deref(),
        Some("preparing" | "old-owner-stopped" | "manual-recovery")
    );
    if legacy_stage {
        lease.handoff_stage = Some("recovering".to_string());
    }
    if runtime_kind == "tui" && lease.owner_process_present {
        lease.claim_status = "conflicted".to_string();
    }
}

struct ValidatedObservationRecord {
    provider: String,
    location: SessionListLocation,
    lease: DecodedLease,
    created_at: i64,
    updated_at: i64,
    conversation_name: Option<String>,
    conversation_name_source: Option<String>,
    forked_from_session_id: Option<String>,
    forked_from_plain_name: Option<bool>,
    chain_empty: bool,
}

fn validate_observation_record(value: &Value) -> Option<ValidatedObservationRecord> {
    let object = value.as_object()?;
    if object.get("schemaVersion").and_then(Value::as_i64) != Some(2) {
        return None;
    }
    let session_id = object.get("sessionId")?.as_str()?.to_string();
    if !is_agent_session_id(&session_id) {
        return None;
    }
    let location_object = object.get("location")?.as_object()?;
    let execution_host_id = bounded_string(location_object.get("executionHostId"), 512)?.to_string();
    let wsl_distro = match location_object.get("wslDistro") {
        None => return None,
        Some(value) if value.is_null() => None,
        Some(value) => Some(bounded_string(Some(value), 512)?.to_string()),
    };
    let workspace_id = bounded_string(location_object.get("workspaceId"), 512)?.to_string();
    let workspace_kind = location_object.get("workspaceKind")?.as_str()?;
    if !matches!(workspace_kind, "git-worktree" | "folder") {
        return None;
    }
    let provider = object.get("provider")?.as_str()?;
    if !is_structured_agent_id(provider) {
        return None;
    }
    if !validate_account_home(object.get("accountHome")?) {
        return None;
    }
    if let Some(launched) = object.get("launchedAccount") {
        let launched_object = launched.as_object()?;
        let fence = launched_object
            .get("fence")
            .filter(|v| is_nonneg_safe_int(Some(v)))
            .and_then(Value::as_i64)?;
        if fence <= 0 || !validate_account_home(launched_object.get("accountHome")?) {
            return None;
        }
    }
    if let Some(launch_directory) = object.get("launchDirectory") {
        bounded_string(Some(launch_directory), 4096)?;
    }
    if let Some(options) = object.get("options") {
        let options_object = options.as_object()?;
        if options_object.len() > 32
            || !options_object.iter().all(|(key, value)| {
                bounded_string(Some(&Value::String(key.clone())), 512).is_some()
                    && bounded_string(Some(value), 512).is_some()
            })
        {
            return None;
        }
    }
    if let Some(model_picked) = object.get("modelPicked")
        && model_picked.as_bool() != Some(true)
    {
        return None;
    }
    if let Some(permission) = object.get("permissionMode") {
        bounded_string(Some(permission), 512)?;
    }
    if let Some(name) = object.get("conversationName") {
        let text = name.as_str()?;
        let length = js_len(text);
        if length == 0 || length > 200 || text.trim() != text {
            return None;
        }
    }
    if let Some(source) = object.get("conversationNameSource")
        && source.as_str() != Some("user")
    {
        return None;
    }
    if let Some(launch_args) = object.get("launchArgs") {
        let args = launch_args.as_array()?;
        if args.len() > 256 || !args.iter().all(|arg| bounded_string(Some(arg), 4096).is_some()) {
            return None;
        }
    }
    if object.contains_key("launchEnv") {
        return None;
    }
    let chain = object.get("providerHandleChain")?;
    if !validate_handle_chain(chain) {
        return None;
    }
    let lease = validate_observation_lease(object.get("lease")?)?;
    let lease_session_id = object
        .get("lease")
        .and_then(|value| value.get("sessionId"))
        .and_then(Value::as_str)?;
    if lease_session_id != session_id {
        return None;
    }
    if !crate::session_record_validation::validate_optional_record_fields(
        value,
        provider,
        lease.runtime_fence,
    ) {
        return None;
    }
    let created_at = object
        .get("createdAt")
        .filter(|v| is_safe_int(Some(v)))?
        .as_i64()?;
    let updated_at = object
        .get("updatedAt")
        .filter(|v| is_safe_int(Some(v)))?
        .as_i64()?;
    // Stored-handle chain tail checks.
    let chain = object.get("providerHandleChain")?.as_array()?;
    if let Some(head) = chain.last() {
        let head_handle = head.get("handle")?;
        let (_, head_agent) = handle_namespace(head_handle)?;
        if head_agent != provider {
            return None;
        }
        if lease.claim_status == "live" {
            if !lease.owner_process_present {
                return None;
            }
            if let Some(proven) = lease.proven_handle_link_id.as_deref() {
                let head_link_id = head.get("linkId").and_then(Value::as_str);
                let head_minted = head
                    .get("mintedAtFence")
                    .and_then(Value::as_i64);
                if head_link_id != Some(proven) || head_minted != Some(lease.runtime_fence) {
                    return None;
                }
            }
        }
    } else if lease.claim_status == "live" && lease.proven_handle_link_id.is_some() {
        return None;
    }
    let runtime_kind = object
        .get("lease")
        .and_then(|value| value.get("runtimeKind"))
        .and_then(Value::as_str)
        .unwrap_or("native")
        .to_string();
    let mut lease = lease;
    normalize_claim_status(&mut lease, &runtime_kind);

    let conversation_name = object
        .get("conversationName")
        .and_then(Value::as_str)
        .map(str::to_string);
    let conversation_name_source = object
        .get("conversationNameSource")
        .and_then(Value::as_str)
        .map(str::to_string);
    let forked_from_session_id = object
        .get("forkedFrom")
        .and_then(|value| value.get("sessionId"))
        .and_then(Value::as_str)
        .map(str::to_string);
    let forked_from_plain_name = object
        .get("forkedFrom")
        .and_then(|value| value.get("plainName"))
        .and_then(Value::as_bool)
        .is_some_and(|plain| plain)
        .then_some(true);
    Some(ValidatedObservationRecord {
        provider: provider.to_string(),
        location: SessionListLocation {
            execution_host_id,
            wsl_distro,
            workspace_id,
            workspace_kind: workspace_kind.to_string(),
        },
        lease,
        created_at,
        updated_at,
        conversation_name,
        conversation_name_source,
        forked_from_session_id,
        forked_from_plain_name,
        chain_empty: object
            .get("providerHandleChain")
            .and_then(Value::as_array)
            .is_some_and(|links| links.is_empty()),
    })
}

fn parse_last_turn(record: &Value) -> Option<SessionListLastTurn> {
    let turn = record.get("lastTurn")?;
    let object = turn.as_object()?;
    let state = object.get("state")?.as_str()?;
    if !matches!(state, "open" | "settled") {
        return None;
    }
    let at = object.get("at").filter(|v| is_nonneg_safe_int(Some(v)))?.as_i64()?;
    let outcome = match object.get("outcome") {
        None => None,
        Some(value) if value.is_null() => None,
        Some(value) => {
            let text = value.as_str()?;
            if !matches!(
                text,
                "success" | "failure" | "cancellation" | "superseded" | "interruption" | "unconfirmed"
            ) {
                return None;
            }
            Some(text.to_string())
        }
    };
    let preview = |key: &str| -> Result<Option<String>, ()> {
        match object.get(key) {
            None => Ok(None),
            Some(value) if value.is_null() => Err(()),
            Some(value) => {
                let text = value.as_str().ok_or(())?;
                if js_len(text) > 280 {
                    return Err(());
                }
                Ok(Some(text.to_string()))
            }
        }
    };
    let prompt = preview("prompt").ok()?;
    let reply = preview("reply").ok()?;
    Some(SessionListLastTurn {
        state: state.to_string(),
        outcome,
        at,
        prompt,
        reply,
    })
}

fn parse_slept_at(record: &Value) -> Option<i64> {
    let value = record.get("sleptAt")?;
    let number = value.as_i64()?;
    (number > 0).then_some(number)
}

fn never_started(lease: &DecodedLease, chain_len: usize) -> bool {
    lease.claim_status == "released"
        && lease.runtime_fence == 1
        && !lease.minimum_next_fence_present
        && !lease.owner_process_present
        && !lease.reserved_spawn_token_present
        && lease.handoff_stage.is_none()
        && chain_len == 0
}

fn status_and_unread(last_turn: Option<&SessionListLastTurn>, readable: bool) -> (String, bool) {
    if !readable {
        return ("unreadable".to_string(), false);
    }
    let Some(turn) = last_turn else {
        return ("idle".to_string(), false);
    };
    if turn.state == "open" {
        return ("working".to_string(), false);
    }
    match turn.outcome.as_deref() {
        Some("success") => ("done".to_string(), true),
        Some("failure") => ("failed".to_string(), true),
        Some("cancellation" | "interruption") => ("interrupted".to_string(), false),
        Some("unconfirmed") => ("unconfirmed".to_string(), false),
        _ => ("idle".to_string(), false),
    }
}

fn project_row(
    row_id: i64,
    session_id: &str,
    record_json: Option<&str>,
    record_bytes: i64,
    tabs: &TabContext,
) -> (SessionListRow, i64) {
    let mut event_updated_at: i64 = 0;
    let mut row = SessionListRow {
        session_id: session_id.to_string(),
        readable: false,
        unreadable_reason: None,
        provider: None,
        conversation_name: None,
        conversation_name_source: None,
        location: None,
        created_at: 0,
        updated_at: 0,
        last_turn: None,
        slept_at: None,
        never_started: false,
        forked_from_session_id: None,
        forked_from_plain_name: None,
        tab_id: None,
        tab_position: None,
        background: false,
        status: "unreadable".to_string(),
        unread: false,
    };
    let _ = row_id;
    let classified: Option<Result<ParsedRecord, String>> = if record_bytes < 0 {
        Some(Err("unsupported_schema".to_string()))
    } else if record_bytes > SESSION_LIST_MAX_RECORD_JSON_BYTES as i64 {
        Some(Err("record_too_large".to_string()))
    } else if let Some(json) = record_json {
        match serde_json::from_str::<Value>(json) {
            Err(_) => Some(Err("unsupported_schema".to_string())),
            Ok(value) => {
                event_updated_at = value
                    .get("updatedAt")
                    .and_then(Value::as_i64)
                    .filter(|number| (0..=MAX_SAFE_INT).contains(number))
                    .unwrap_or(0);
                let shape = validate_observation_record(&value);
                if shape.is_some() {
                    let record_session_id = value
                        .get("sessionId")
                        .and_then(Value::as_str)
                        .unwrap_or_default();
                    if record_session_id != session_id {
                        Some(Err("record_key_session_id_mismatch".to_string()))
                    } else if let Some(record) = shape {
                        let chain_len = value
                            .get("providerHandleChain")
                            .and_then(Value::as_array)
                            .map_or(0, Vec::len);
                        let last_turn = parse_last_turn(&value);
                        let parsed = ParsedRecord {
                            provider: record.provider,
                            conversation_name: record.conversation_name,
                            conversation_name_source: record.conversation_name_source,
                            location: record.location,
                            created_at: record.created_at,
                            updated_at: record.updated_at,
                            last_turn,
                            slept_at: parse_slept_at(&value),
                            never_started: never_started(&record.lease, chain_len)
                                && record.chain_empty,
                            forked_from_session_id: record.forked_from_session_id,
                            forked_from_plain_name: record.forked_from_plain_name,
                        };
                        Some(Ok(parsed))
                    } else {
                        Some(Err("current_shape_invalid".to_string()))
                    }
                } else {
                    let schema_version = value.get("schemaVersion");
                    let reason = if value.as_object().is_some()
                        && schema_version.and_then(Value::as_i64) == Some(2)
                    {
                        "current_shape_invalid"
                    } else {
                        "unsupported_schema"
                    };
                    Some(Err(reason.to_string()))
                }
            }
        }
    } else {
        Some(Err("unsupported_schema".to_string()))
    };
    match classified {
        Some(Ok(parsed)) => {
            let (status, unread) = status_and_unread(parsed.last_turn.as_ref(), true);
            row.readable = true;
            row.provider = Some(parsed.provider);
            row.conversation_name = parsed.conversation_name;
            row.conversation_name_source = parsed.conversation_name_source;
            row.location = Some(parsed.location);
            row.created_at = parsed.created_at;
            row.updated_at = parsed.updated_at;
            row.last_turn = parsed.last_turn;
            row.slept_at = parsed.slept_at;
            row.never_started = parsed.never_started;
            row.forked_from_session_id = parsed.forked_from_session_id;
            row.forked_from_plain_name = parsed.forked_from_plain_name;
            row.status = status;
            row.unread = unread;
        }
        Some(Err(reason)) => {
            row.unreadable_reason = Some(reason);
        }
        None => {}
    }
    if let Some((tab_id, position)) = tabs.tab_by_session.get(session_id) {
        row.tab_id = Some(tab_id.clone());
        row.tab_position = Some(*position);
    }
    if tabs.recorded {
        row.background = tabs.background.contains(session_id);
    }
    (row, event_updated_at)
}

fn table_exists(conn: &Connection, name: &str) -> Result<bool, HistoryError> {
    let found: Option<i64> = conn
        .query_row(
            "SELECT 1 FROM sqlite_master WHERE type='table' AND name=? LIMIT 1",
            params![name],
            |row| row.get(0),
        )
        .optional()?;
    Ok(found.is_some())
}

fn meta_value(conn: &Connection, key: &str) -> Result<Option<String>, HistoryError> {
    if !table_exists(conn, "agent_session_store_meta")? {
        return Ok(None);
    }
    let value: Option<Option<String>> = conn
        .query_row(
            "SELECT CASE WHEN typeof(value)='text' THEN value ELSE NULL END
             FROM agent_session_store_meta WHERE key=? LIMIT 1",
            params![key],
            |row| row.get(0),
        )
        .optional()?;
    Ok(value.flatten())
}

fn is_surface_tab_id(value: &str) -> bool {
    let length = js_len(value);
    length > 0 && length <= 512 && !value.contains(':') && !value.starts_with("web-terminal-")
}

fn load_tab_context(conn: &Connection) -> Result<TabContext, HistoryError> {
    let recorded = meta_value(conn, "session_tabs_recorded")?.is_some();
    let mut tab_by_session = std::collections::BTreeMap::new();
    if recorded && table_exists(conn, "agent_session_tabs")? {
        let mut seen_tabs = std::collections::BTreeSet::new();
        let mut index: i64 = 0;
        let mut stmt = conn.prepare(
            "SELECT CASE WHEN typeof(tab_id)='text' THEN tab_id ELSE NULL END,
                    CASE WHEN typeof(session_id)='text' THEN session_id ELSE NULL END
             FROM agent_session_tabs ORDER BY position ASC, rowid ASC LIMIT ?1",
        )?;
        let mut rows = stmt.query(params![SESSION_LIST_MAX_TAB_ROWS as i64])?;
        while let Some(row) = rows.next()? {
            let tab_id: Option<String> = row.get(0)?;
            let session_id: Option<String> = row.get(1)?;
            let (Some(tab_id), Some(session_id)) = (tab_id, session_id) else {
                continue;
            };
            if !is_surface_tab_id(&tab_id) || !is_agent_session_id(&session_id) {
                continue;
            }
            if seen_tabs.contains(&tab_id) || tab_by_session.contains_key(&session_id) {
                continue;
            }
            seen_tabs.insert(tab_id.clone());
            tab_by_session.insert(session_id, (tab_id, index));
            index += 1;
        }
    }
    let mut background = std::collections::BTreeSet::new();
    if let Some(raw) = meta_value(conn, "background_sessions")?
        && raw.len() <= SESSION_LIST_MAX_BACKGROUND_BYTES
        && let Ok(Value::Array(items)) = serde_json::from_str::<Value>(&raw)
    {
        for item in items.into_iter().take(SESSION_LIST_MAX_BACKGROUND_IDS) {
            if let Some(text) = item.as_str()
                && js_len(text) <= 512
            {
                background.insert(text.to_string());
            }
        }
    }
    Ok(TabContext {
        recorded,
        tab_by_session,
        background,
    })
}

fn parse_list_cursor(cursor: Option<&str>) -> Result<i64, HistoryError> {
    let Some(cursor) = cursor else {
        return Ok(0);
    };
    if cursor.len() > SESSION_LIST_MAX_CURSOR_BYTES {
        return Err(HistoryError::Invalid("cursor exceeds limit".to_string()));
    }
    let rest = cursor
        .strip_prefix("list:")
        .ok_or_else(|| HistoryError::Invalid("invalid list cursor".to_string()))?;
    let row_id = rest
        .parse::<i64>()
        .map_err(|_| HistoryError::Invalid("invalid list cursor".to_string()))?;
    if !(0..=MAX_SAFE_INT).contains(&row_id) {
        return Err(HistoryError::Invalid("invalid list cursor".to_string()));
    }
    Ok(row_id)
}

fn parse_changes_cursor(cursor: Option<&str>) -> Result<(i64, i64), HistoryError> {
    let Some(cursor) = cursor else {
        return Ok((0, 0));
    };
    if cursor.len() > SESSION_LIST_MAX_CURSOR_BYTES {
        return Err(HistoryError::Invalid("cursor exceeds limit".to_string()));
    }
    let rest = cursor
        .strip_prefix("chg:")
        .ok_or_else(|| HistoryError::Invalid("invalid changes cursor".to_string()))?;
    let mut parts = rest.split(':');
    let updated = parts
        .next()
        .and_then(|value| value.parse::<i64>().ok())
        .filter(|value| (0..=MAX_SAFE_INT).contains(value))
        .ok_or_else(|| HistoryError::Invalid("invalid changes cursor".to_string()))?;
    let row_id = parts
        .next()
        .and_then(|value| value.parse::<i64>().ok())
        .filter(|value| (0..=MAX_SAFE_INT).contains(value))
        .ok_or_else(|| HistoryError::Invalid("invalid changes cursor".to_string()))?;
    if parts.next().is_some() {
        return Err(HistoryError::Invalid("invalid changes cursor".to_string()));
    }
    Ok((updated, row_id))
}

fn aggregate(rows: &[SessionListRow]) -> SessionListAggregate {
    let mut counts = SessionListStatusCounts::default();
    let mut readable = 0usize;
    let mut unreadable = 0usize;
    let mut unread = 0usize;
    for row in rows {
        if row.readable {
            readable += 1;
        } else {
            unreadable += 1;
        }
        if row.unread {
            unread += 1;
        }
        match row.status.as_str() {
            "idle" => counts.idle += 1,
            "working" => counts.working += 1,
            "done" => counts.done += 1,
            "failed" => counts.failed += 1,
            "interrupted" => counts.interrupted += 1,
            "unconfirmed" => counts.unconfirmed += 1,
            _ => counts.unreadable += 1,
        }
    }
    SessionListAggregate {
        total: rows.len(),
        readable,
        unreadable,
        unread,
        status_counts: counts,
    }
}

fn read_text_column(row: &rusqlite::Row<'_>, index: usize) -> rusqlite::Result<Option<String>> {
    match row.get_ref(index)? {
        ValueRef::Text(bytes) => Ok(Some(String::from_utf8_lossy(bytes).into_owned())),
        _ => Ok(None),
    }
}

fn current_session_row_state(
    conn: &Connection,
) -> Result<std::collections::BTreeMap<String, (i64, i64)>, HistoryError> {
    if !table_exists(conn, "agent_session_records")? {
        return Ok(std::collections::BTreeMap::new());
    }
    let mut stmt = conn.prepare(
        "SELECT rowid,
                CASE WHEN typeof(session_id)='text' THEN session_id ELSE NULL END,
                CASE WHEN typeof(record_json)='text'
                      AND length(CAST(record_json AS BLOB)) <= ?1 THEN
                  CASE WHEN json_valid(record_json)
                       AND json_type(record_json, '$.updatedAt') = 'integer' THEN
                    CASE WHEN json_extract(record_json, '$.updatedAt') BETWEEN 0 AND 9007199254740991
                         THEN json_extract(record_json, '$.updatedAt') ELSE 0 END
                  ELSE 0 END
                ELSE 0 END
         FROM agent_session_records",
    )?;
    let mut rows = stmt.query(params![SESSION_LIST_MAX_RECORD_JSON_BYTES as i64])?;
    let mut state = std::collections::BTreeMap::new();
    while let Some(row) = rows.next()? {
        let row_id: i64 = row.get(0)?;
        let session_id: Option<String> = row.get(1)?;
        let event_updated_at: i64 = row.get(2)?;
        if let Some(session_id) = session_id {
            state.insert(session_id, (row_id, event_updated_at));
        }
    }
    Ok(state)
}

fn with_read_snapshot<T>(
    conn: &Connection,
    run: impl FnOnce(&Connection) -> Result<T, HistoryError>,
) -> Result<T, HistoryError> {
    let transaction = conn.unchecked_transaction()?;
    let value = run(&transaction)?;
    transaction.commit()?;
    Ok(value)
}

fn handle_request(
    conn: &Connection,
    command: &SessionListCommand,
    tracker: &mut SessionListTracker,
) -> Result<SessionListResponse, HistoryError> {
    with_read_snapshot(conn, |snapshot| {
        handle_request_in_snapshot(snapshot, command, tracker)
    })
}

fn handle_request_in_snapshot(
    conn: &Connection,
    command: &SessionListCommand,
    tracker: &mut SessionListTracker,
) -> Result<SessionListResponse, HistoryError> {
    let op = command.op.as_deref().unwrap_or("list");
    if !matches!(op, "list" | "changes") {
        return Ok(SessionListResponse::error(
            command.id,
            format!("unsupported session list op: {op}"),
        ));
    }
    let raw_limit = command.limit.unwrap_or(SESSION_LIST_DEFAULT_LIMIT as i64);
    let limit = raw_limit.clamp(1, SESSION_LIST_MAX_LIMIT as i64) as usize;
    if !table_exists(conn, "agent_session_records")? {
        let rows: Vec<SessionListRow> = Vec::new();
        return Ok(SessionListResponse {
            id: command.id,
            ok: true,
            error: None,
            aggregate: Some(aggregate(&rows)),
            sessions: Some(rows),
            next_cursor: Some(None),
            has_more: Some(false),
            limit: Some(limit),
            scanned_rows: Some(0),
            removed_session_ids: None,
            resync_required: None,
            changes_cursor: None,
        });
    }
    let tabs = load_tab_context(conn)?;
    let fetch_limit = (limit + 1) as i64;
    let mut rows_with_id: Vec<RawProjectionRow> = Vec::new();
    let mut requested_changes_cursor: Option<(i64, i64)> = None;
    match op {
        "list" => {
            let after = match parse_list_cursor(command.cursor.as_deref()) {
                Ok(value) => value,
                Err(error) => return Ok(SessionListResponse::error(command.id, error.to_string())),
            };
            let mut stmt = conn.prepare(
                "SELECT rowid,
                        CASE WHEN typeof(session_id)='text' THEN session_id ELSE NULL END,
                        CASE WHEN typeof(record_json)='text'
                              AND length(CAST(record_json AS BLOB)) <= ?1
                             THEN record_json ELSE NULL END AS record_json,
                        CASE WHEN typeof(record_json)='text'
                             THEN length(CAST(record_json AS BLOB)) ELSE -1 END AS record_bytes
                 FROM agent_session_records
                 WHERE rowid > ?2
                 ORDER BY rowid ASC
                 LIMIT ?3",
            )?;
            let mut query = stmt.query(params![
                SESSION_LIST_MAX_RECORD_JSON_BYTES as i64,
                after,
                fetch_limit
            ])?;
            while let Some(row) = query.next()? {
                let row_id: i64 = row.get(0)?;
                let session_id: Option<String> = row.get(1)?;
                let record_json = read_text_column(row, 2)?;
                let record_bytes: i64 = row.get(3)?;
                rows_with_id.push(RawProjectionRow {
                    row_id,
                    event_updated_at: 0,
                    session_id,
                    record_json,
                    record_bytes,
                });
            }
        }
        "changes" => {
            let (after_updated, after_row) = match parse_changes_cursor(command.cursor.as_deref()) {
                Ok(value) => value,
                Err(error) => return Ok(SessionListResponse::error(command.id, error.to_string())),
            };
            requested_changes_cursor = Some((after_updated, after_row));
            let mut stmt = conn.prepare(
                "SELECT row_id, event_updated_at, session_id, record_json, record_bytes FROM (
                   SELECT rowid AS row_id,
                     CASE WHEN typeof(session_id)='text' THEN session_id ELSE NULL END AS session_id,
                     CASE WHEN typeof(record_json)='text'
                           AND length(CAST(record_json AS BLOB)) <= ?4
                          THEN record_json ELSE NULL END AS record_json,
                     CASE WHEN typeof(record_json)='text'
                          THEN length(CAST(record_json AS BLOB)) ELSE -1 END AS record_bytes,
                     CASE WHEN typeof(record_json)='text'
                           AND length(CAST(record_json AS BLOB)) <= ?4 THEN
                       CASE WHEN json_valid(record_json)
                            AND json_type(record_json, '$.updatedAt') = 'integer' THEN
                         CASE WHEN json_extract(record_json, '$.updatedAt') BETWEEN 0 AND 9007199254740991
                              THEN json_extract(record_json, '$.updatedAt') ELSE 0 END
                       ELSE 0 END
                     ELSE 0 END AS event_updated_at
                   FROM agent_session_records
                 )
                 WHERE event_updated_at > ?1 OR (event_updated_at = ?1 AND row_id > ?2)
                 ORDER BY event_updated_at ASC, row_id ASC
                 LIMIT ?3",
            )?;
            let mut query = stmt.query(params![
                after_updated,
                after_row,
                fetch_limit,
                SESSION_LIST_MAX_RECORD_JSON_BYTES as i64
            ])?;
            while let Some(row) = query.next()? {
                let row_id: i64 = row.get(0)?;
                let event_updated: i64 = row.get(1)?;
                let session_id: Option<String> = row.get(2)?;
                let record_json = read_text_column(row, 3)?;
                let record_bytes: i64 = row.get(4)?;
                rows_with_id.push(RawProjectionRow {
                    row_id,
                    event_updated_at: event_updated,
                    session_id,
                    record_json,
                    record_bytes,
                });
            }
        }
        _ => {}
    }
    let scanned_rows = rows_with_id.len();
    let has_more = scanned_rows > limit;
    let page_source: Vec<_> = rows_with_id.into_iter().take(limit).collect();
    let mut projected = Vec::new();
    let mut last_cursor_anchor: Option<(i64, i64)> = None;
    let track_removals = command.with_removed == Some(true);
    let mut page_entries: Vec<(String, i64, i64)> = Vec::new();
    for item in page_source {
        if let Some(session_id) = item.session_id {
            let (projected_row, projected_event) = project_row(
                item.row_id,
                &session_id,
                item.record_json.as_deref(),
                item.record_bytes,
                &tabs,
            );
            if track_removals {
                let event_updated_at = if op == "changes" {
                    item.event_updated_at
                } else {
                    projected_event
                };
                page_entries.push((session_id.clone(), item.row_id, event_updated_at));
            }
            projected.push(projected_row);
        }
        last_cursor_anchor = Some((item.row_id, item.event_updated_at));
    }
    let next_cursor = if op == "changes" {
        last_cursor_anchor.map(|(row_id, event_updated)| format!("chg:{event_updated}:{row_id}"))
    } else if has_more {
        last_cursor_anchor.map(|(row_id, _)| format!("list:{row_id}"))
    } else {
        None
    };
    let mut removed_session_ids: Option<Vec<String>> = None;
    let mut resync_required: Option<bool> = None;
    let mut changes_cursor: Option<String> = None;
    if track_removals {
        let request_has_cursor = command.cursor.is_some();
        if !request_has_cursor {
            tracker.building = Some(std::collections::BTreeMap::new());
            tracker.building_max = None;
        }
        if tracker.building.is_some() {
            if let Some(building) = tracker.building.as_mut() {
                for (session_id, row_id, event_updated_at) in page_entries {
                    let position = (event_updated_at, row_id);
                    if tracker.building_max.is_none_or(|current| position > current) {
                        tracker.building_max = Some(position);
                    }
                    building.insert(session_id, (row_id, event_updated_at));
                }
            }
            if op == "list" {
                changes_cursor = tracker
                    .building_max
                    .map(|(event_updated_at, row_id)| format!("chg:{event_updated_at}:{row_id}"));
            }
            if !has_more {
                let walk_max = tracker.building_max.unwrap_or((0, 0));
                let walking = tracker.building.take().unwrap_or_default();
                tracker.building_max = None;
                let current = current_session_row_state(conn)?;
                let mut removed = Vec::new();
                for session_id in walking.keys() {
                    if !current.contains_key(session_id) {
                        removed.push(session_id.clone());
                    }
                }
                let mut resync = false;
                for (session_id, position) in &current {
                    if walking.get(session_id) == Some(position) {
                        continue;
                    }
                    if (position.1, position.0) <= walk_max {
                        resync = true;
                        break;
                    }
                }
                if op == "changes" || !removed.is_empty() {
                    removed_session_ids = Some(removed);
                }
                if resync {
                    resync_required = Some(true);
                    tracker.baseline = None;
                } else {
                    tracker.baseline = Some(current);
                }
            }
        } else if tracker.baseline.is_none() {
            resync_required = Some(true);
        } else if op == "changes" {
            let baseline = tracker.baseline.take().unwrap_or_default();
            let current = current_session_row_state(conn)?;
            let cursor_position = requested_changes_cursor.unwrap_or((0, 0));
            let mut removed = Vec::new();
            for session_id in baseline.keys() {
                if !current.contains_key(session_id) {
                    removed.push(session_id.clone());
                }
            }
            let mut resync = false;
            for (session_id, position) in &current {
                if baseline.get(session_id) == Some(position) {
                    continue;
                }
                let ordered = (position.1, position.0);
                if ordered <= cursor_position {
                    resync = true;
                    break;
                }
            }
            removed_session_ids = Some(removed);
            if resync {
                resync_required = Some(true);
                tracker.baseline = None;
            } else {
                tracker.baseline = Some(current);
            }
        } else {
            resync_required = Some(true);
        }
    }
    Ok(SessionListResponse {
        id: command.id,
        ok: true,
        error: None,
        aggregate: Some(aggregate(&projected)),
        sessions: Some(projected),
        next_cursor: Some(next_cursor),
        has_more: Some(has_more),
        limit: Some(limit),
        scanned_rows: Some(scanned_rows),
        removed_session_ids,
        resync_required,
        changes_cursor,
    })
}

fn open_read_only(path: &Path) -> Result<Connection, HistoryError> {
    if !path.is_file() {
        return Err(HistoryError::Invalid(format!(
            "session database not found: {}",
            path.display()
        )));
    }
    let conn = Connection::open_with_flags(
        path,
        OpenFlags::SQLITE_OPEN_READ_ONLY | OpenFlags::SQLITE_OPEN_NO_MUTEX,
    )?;
    conn.busy_timeout(Duration::from_millis(SQLITE_BUSY_TIMEOUT_MS))?;
    Ok(conn)
}

/// Persistent NDJSON stdio service for bounded agent-session-domain.db list projections.
pub fn serve_session_list<R: BufRead, W: Write>(
    database_path: &Path,
    mut input: R,
    mut output: W,
) -> Result<(), HistoryError> {
    let conn = open_read_only(database_path)?;
    let mut tracker = SessionListTracker::default();
    let mut buffer = Vec::new();
    loop {
        buffer.clear();
        let read = (&mut input)
            .take((SESSION_LIST_MAX_REQUEST_BYTES + 1) as u64)
            .read_until(b'\n', &mut buffer)?;
        if read == 0 {
            return Ok(());
        }
        if read > SESSION_LIST_MAX_REQUEST_BYTES || !buffer.ends_with(b"\n") {
            let response = SessionListResponse::error(
                None,
                "session list request exceeded limit or lacked newline",
            );
            serde_json::to_writer(&mut output, &response)?;
            output.write_all(b"\n")?;
            output.flush()?;
            return Ok(());
        }
        let line = match std::str::from_utf8(&buffer) {
            Ok(text) => text.trim(),
            Err(_) => {
                let response = SessionListResponse::error(None, "invalid UTF-8 request");
                serde_json::to_writer(&mut output, &response)?;
                output.write_all(b"\n")?;
                output.flush()?;
                continue;
            }
        };
        if line.is_empty() {
            continue;
        }
        let command = match serde_json::from_str::<SessionListCommand>(line) {
            Ok(command) => command,
            Err(error) => {
                let response =
                    SessionListResponse::error(None, format!("invalid request: {error}"));
                serde_json::to_writer(&mut output, &response)?;
                output.write_all(b"\n")?;
                output.flush()?;
                continue;
            }
        };
        if command.op.as_deref() == Some("close") {
            let response = serde_json::json!({"id": command.id, "ok": true});
            serde_json::to_writer(&mut output, &response)?;
            output.write_all(b"\n")?;
            output.flush()?;
            return Ok(());
        }
        let response = match handle_request(&conn, &command, &mut tracker) {
            Ok(response) => response,
            Err(error) => SessionListResponse::error(command.id, error.to_string()),
        };
        serde_json::to_writer(&mut output, &response)?;
        output.write_all(b"\n")?;
        output.flush()?;
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    use std::io::Cursor;

    fn create_db(sql: &str) -> (tempfile::TempDir, std::path::PathBuf) {
        let dir = tempfile::tempdir().expect("tempdir");
        let path = dir.path().join("agent-session-domain.db");
        let conn = Connection::open(&path).expect("open");
        conn.execute_batch(sql).expect("schema");
        (dir, path)
    }

    fn record(session_id: &str, updated_at: i64, last_turn: Option<Value>) -> Value {
        let link_id = "link-1";
        json!({
            "schemaVersion": 2,
            "sessionId": session_id,
            "location": {
                "executionHostId": "local",
                "wslDistro": null,
                "workspaceId": "workspace-1",
                "workspaceKind": "git-worktree"
            },
            "provider": "claude",
            "providerHandleChain": [{
                "linkId": link_id,
                "origin": "created",
                "mintedAtFence": 7,
                "observedAt": 1000,
                "handle": { "provider": "claude", "sessionId": "provider-1", "leafUuid": null }
            }],
            "accountHome": { "variable": "CLAUDE_CONFIG_DIR", "path": "/home/user/.claude" },
            "lease": {
                "sessionId": session_id,
                "runtimeKind": "native",
                "runtimeFence": 7,
                "handoffStage": null,
                "provenHandleLinkId": link_id,
                "ownerProcess": {
                    "hostId": "local",
                    "pid": 4242,
                    "processStartTimeMs": 1700000000000_i64,
                    "spawnToken": "spawn-owner"
                },
                "reservedSpawnToken": "spawn-owner",
                "leaseDeadlineAt": 60000,
                "lastRenewedAt": 30000,
                "handoffOperationId": null,
                "claimKeyId": "key-1",
                "claimStatus": "live",
                "unreconciled": false,
                "deathEvidence": null
            },
            "createdAt": 1000,
            "updatedAt": updated_at,
            "conversationName": "Chat",
            "lastTurn": last_turn
        })
    }

    fn send_requests(path: &Path, requests: &[Value]) -> Vec<Value> {
        let mut input = String::new();
        for request in requests {
            input.push_str(&request.to_string());
            input.push('\n');
        }
        let mut output = Vec::new();
        serve_session_list(path, Cursor::new(input.into_bytes()), &mut output)
            .expect("serve session list");
        String::from_utf8(output)
            .expect("utf8")
            .lines()
            .map(|line| serde_json::from_str(line).expect("json"))
            .collect()
    }

    #[test]
    fn lists_projects_orders_and_aggregates_with_cursor_pagination() {
        let (_dir, path) = create_db(
            "CREATE TABLE agent_session_records (session_id TEXT PRIMARY KEY, record_json TEXT NOT NULL);
             CREATE TABLE agent_session_tabs (tab_id TEXT PRIMARY KEY, session_id TEXT NOT NULL, position INTEGER NOT NULL);
             CREATE TABLE agent_session_store_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
             INSERT INTO agent_session_store_meta VALUES ('session_tabs_recorded', '1');
             INSERT INTO agent_session_store_meta VALUES ('background_sessions', '[\"session-bbbbbbbb\"]');",
        );
        let conn = Connection::open(&path).expect("open");
        let rows = [
            ("session-aaaaaaaa", record("session-aaaaaaaa", 100, Some(json!({"state":"settled","outcome":"success","at":90})))),
            ("session-bbbbbbbb", record("session-bbbbbbbb", 200, Some(json!({"state":"settled","outcome":"failure","at":180})))),
            ("session-cccccccc", record("session-cccccccc", 300, Some(json!({"state":"open","at":290})))),
        ];
        for (id, value) in rows {
            conn.execute(
                "INSERT INTO agent_session_records (session_id, record_json) VALUES (?1, ?2)",
                params![id, value.to_string()],
            )
            .expect("insert");
        }
        conn.execute(
            "INSERT INTO agent_session_tabs VALUES ('tab-1', 'session-aaaaaaaa', 0)",
            [],
        )
        .expect("tab");
        conn.execute(
            "INSERT INTO agent_session_tabs VALUES ('tab-2', 'session-cccccccc', 1)",
            [],
        )
        .expect("tab");
        drop(conn);
        let replies = send_requests(
            &path,
            &[
                json!({"id": 1, "op": "list", "limit": 2}),
                json!({"id": 2, "op": "list", "limit": 2, "cursor": "list:2"}),
            ],
        );
        assert_eq!(replies[0]["ok"], true);
        let first = replies[0]["sessions"].as_array().expect("sessions");
        assert_eq!(first.len(), 2);
        assert_eq!(first[0]["sessionId"], "session-aaaaaaaa");
        assert_eq!(first[0]["status"], "done");
        assert_eq!(first[0]["unread"], true);
        assert_eq!(first[0]["tabId"], "tab-1");
        assert_eq!(first[0]["tabPosition"], 0);
        assert_eq!(first[1]["status"], "failed");
        assert_eq!(first[1]["background"], true);
        assert_eq!(replies[0]["hasMore"], true);
        assert_eq!(replies[0]["nextCursor"], "list:2");
        assert_eq!(replies[0]["aggregate"]["unread"], 2);
        let second = replies[1]["sessions"].as_array().expect("sessions");
        assert_eq!(second.len(), 1);
        assert_eq!(second[0]["sessionId"], "session-cccccccc");
        assert_eq!(second[0]["status"], "working");
        assert_eq!(replies[1]["hasMore"], false);
        assert!(replies[1]["nextCursor"].is_null());
    }

    #[test]
    fn handles_unreadable_rows_and_boundaries_without_panicking() {
        let (_dir, path) = create_db(
            "CREATE TABLE agent_session_records (session_id TEXT PRIMARY KEY, record_json TEXT NOT NULL);",
        );
        let conn = Connection::open(&path).expect("open");
        conn.execute(
            "INSERT INTO agent_session_records VALUES ('session-bad-json', '{not json')",
            [],
        )
        .expect("insert");
        let mismatch = record("session-original-1", 10, None);
        conn.execute(
            "INSERT INTO agent_session_records VALUES ('session-different-1', ?1)",
            params![mismatch.to_string()],
        )
        .expect("insert");
        let invalid = record("session-invalid-1", 20, None);
        let mut invalid_value = invalid;
        invalid_value["location"] = json!(null);
        conn.execute(
            "INSERT INTO agent_session_records VALUES ('session-invalid-1', ?1)",
            params![invalid_value.to_string()],
        )
        .expect("insert");
        drop(conn);
        let replies = send_requests(
            &path,
            &[
                json!({"id": 1, "op": "list", "limit": 0}),
                json!({"id": 2, "op": "list", "limit": 99999}),
                json!({"id": 3, "op": "list", "cursor": "bogus"}),
                json!({"id": 4, "op": "nope"}),
            ],
        );
        assert_eq!(replies[0]["ok"], true);
        assert_eq!(replies[0]["limit"], 1);
        assert_eq!(replies[0]["aggregate"]["unreadable"], 1);
        assert_eq!(replies[0]["sessions"][0]["unreadableReason"], "unsupported_schema");
        assert_eq!(replies[1]["limit"], 500);
        let rows = replies[1]["sessions"].as_array().expect("sessions");
        let reasons: Vec<&str> = rows
            .iter()
            .filter_map(|row| row.get("unreadableReason").and_then(Value::as_str))
            .collect();
        assert!(reasons.contains(&"record_key_session_id_mismatch"));
        assert!(reasons.contains(&"current_shape_invalid"));
        assert_eq!(replies[2]["ok"], false);
        assert_eq!(replies[3]["ok"], false);
    }

    #[test]
    fn changes_cursor_walks_updated_at_and_row_id() {
        let (_dir, path) = create_db(
            "CREATE TABLE agent_session_records (session_id TEXT PRIMARY KEY, record_json TEXT NOT NULL);",
        );
        let conn = Connection::open(&path).expect("open");
        for (id, updated) in [
            ("session-aaaaaaaa", 100_i64),
            ("session-bbbbbbbb", 200_i64),
            ("session-cccccccc", 300_i64),
        ] {
            conn.execute(
                "INSERT INTO agent_session_records VALUES (?1, ?2)",
                params![id, record(id, updated, None).to_string()],
            )
            .expect("insert");
        }
        drop(conn);
        let replies = send_requests(
            &path,
            &[
                json!({"id": 1, "op": "changes", "limit": 2}),
                json!({"id": 2, "op": "changes", "limit": 2, "cursor": "chg:200:2"}),
                json!({"id": 3, "op": "changes", "limit": 2, "cursor": "chg:bad"}),
            ],
        );
        assert_eq!(replies[0]["ok"], true);
        assert_eq!(replies[0]["sessions"][0]["sessionId"], "session-aaaaaaaa");
        assert_eq!(replies[0]["nextCursor"], "chg:200:2");
        assert_eq!(replies[1]["sessions"].as_array().map(Vec::len), Some(1));
        assert_eq!(replies[1]["sessions"][0]["sessionId"], "session-cccccccc");
        assert_eq!(replies[2]["ok"], false);
    }

    #[test]
    fn changes_gates_oversized_json_and_negative_updated_at_cursor_round_trips() {
        let (_dir, path) = create_db(
            "CREATE TABLE agent_session_records (session_id TEXT PRIMARY KEY, record_json TEXT NOT NULL);",
        );
        let conn = Connection::open(&path).expect("open");
        let huge_invalid = "x".repeat(SESSION_LIST_MAX_RECORD_JSON_BYTES + 64);
        conn.execute(
            "INSERT INTO agent_session_records VALUES ('session-huge-invalid', ?1)",
            params![huge_invalid],
        )
        .expect("insert");
        conn.execute(
            "INSERT INTO agent_session_records VALUES ('session-neg-updated', ?1)",
            params![record("session-neg-updated", -5, None).to_string()],
        )
        .expect("insert");
        let huge_valid_record = format!(
            "{}{}{}",
            &record("session-huge-valid", 500, None).to_string()[..record("session-huge-valid", 500, None).to_string().len() - 1],
            ",\"pad\":\"",
            "y".repeat(SESSION_LIST_MAX_RECORD_JSON_BYTES + 16)
        );
        let huge_valid_record = format!("{huge_valid_record}\"}}");
        conn.execute(
            "INSERT INTO agent_session_records VALUES ('session-huge-valid', ?1)",
            params![huge_valid_record],
        )
        .expect("insert");
        conn.execute(
            "INSERT INTO agent_session_records VALUES ('session-fresh-after', ?1)",
            params![record("session-fresh-after", 77, None).to_string()],
        )
        .expect("insert");
        drop(conn);

        let first = send_requests(&path, &[json!({"id": 1, "op": "changes", "limit": 2})]);
        assert_eq!(first[0]["ok"], true);
        let page = first[0]["sessions"].as_array().expect("sessions");
        assert_eq!(page.len(), 2);
        assert_eq!(page[0]["sessionId"], "session-huge-invalid");
        assert_eq!(page[0]["unreadableReason"], "record_too_large");
        assert_eq!(page[1]["sessionId"], "session-neg-updated");
        assert_eq!(page[1]["readable"], true);
        assert_eq!(page[1]["updatedAt"], -5);
        assert_eq!(first[0]["nextCursor"], "chg:0:2");

        let second = send_requests(
            &path,
            &[json!({"id": 2, "op": "changes", "limit": 2, "cursor": "chg:0:2"})],
        );
        assert_eq!(second[0]["ok"], true);
        let second_page = second[0]["sessions"].as_array().expect("sessions");
        assert_eq!(second_page.len(), 2);
        assert_eq!(second_page[0]["sessionId"], "session-huge-valid");
        assert_eq!(second_page[0]["unreadableReason"], "record_too_large");
        assert_eq!(second_page[1]["sessionId"], "session-fresh-after");
        assert_eq!(second[0]["nextCursor"], "chg:77:4");

        let third = send_requests(
            &path,
            &[json!({"id": 3, "op": "changes", "limit": 2, "cursor": "chg:77:4"})],
        );
        assert_eq!(third[0]["ok"], true);
        assert_eq!(third[0]["sessions"].as_array().map(Vec::len), Some(0));
    }

    #[test]
    fn neg_updated_at_generated_cursor_is_accepted_on_round_trip() {
        let (_dir, path) = create_db(
            "CREATE TABLE agent_session_records (session_id TEXT PRIMARY KEY, record_json TEXT NOT NULL);",
        );
        let conn = Connection::open(&path).expect("open");
        conn.execute(
            "INSERT INTO agent_session_records VALUES ('session-neg-updated', ?1)",
            params![record("session-neg-updated", -5, None).to_string()],
        )
        .expect("insert");
        drop(conn);
        let first = send_requests(&path, &[json!({"id": 1, "op": "changes", "limit": 10})]);
        assert_eq!(first[0]["ok"], true);
        let cursor = first[0]["nextCursor"].as_str().expect("cursor");
        assert_eq!(cursor, "chg:0:1");
        let second = send_requests(
            &path,
            &[json!({"id": 2, "op": "changes", "limit": 10, "cursor": cursor})],
        );
        assert_eq!(second[0]["ok"], true);
        assert_eq!(second[0]["sessions"].as_array().map(Vec::len), Some(0));
    }

    #[test]
    fn loads_background_sessions_even_without_tabs_table() {
        let (_dir, path) = create_db(
            "CREATE TABLE agent_session_records (session_id TEXT PRIMARY KEY, record_json TEXT NOT NULL);
             CREATE TABLE agent_session_store_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
             INSERT INTO agent_session_store_meta VALUES ('session_tabs_recorded', '1');
             INSERT INTO agent_session_store_meta VALUES ('background_sessions', '[\"session-bbbbbbbb\"]');",
        );
        let conn = Connection::open(&path).expect("open");
        conn.execute(
            "INSERT INTO agent_session_records VALUES ('session-bbbbbbbb', ?1)",
            params![record("session-bbbbbbbb", 7, None).to_string()],
        )
        .expect("insert");
        drop(conn);
        let replies = send_requests(&path, &[json!({"id": 1, "op": "list", "limit": 10})]);
        assert_eq!(replies[0]["ok"], true);
        let rows = replies[0]["sessions"].as_array().expect("sessions");
        assert_eq!(rows.len(), 1);
        assert_eq!(rows[0]["sessionId"], "session-bbbbbbbb");
        assert_eq!(rows[0]["background"], true);
        assert!(rows[0].get("tabId").is_none());
    }

    #[test]
    fn tracks_removals_and_requires_resync_for_cursor_regressions() {
        let (_dir, path) = create_db(
            "CREATE TABLE agent_session_records (session_id TEXT PRIMARY KEY, record_json TEXT NOT NULL);",
        );
        let conn = Connection::open(&path).expect("open");
        for (id, updated) in [
            ("session-aaaaaaaa", 100_i64),
            ("session-bbbbbbbb", 200_i64),
            ("session-cccccccc", 300_i64),
        ] {
            conn.execute(
                "INSERT INTO agent_session_records VALUES (?1, ?2)",
                params![id, record(id, updated, None).to_string()],
            )
            .expect("insert");
        }
        let mut tracker = SessionListTracker::default();
        let parse = |value: Value| -> SessionListCommand {
            serde_json::from_value(value).expect("command")
        };
        let first = handle_request(
            &conn,
            &parse(json!({"id": 1, "op": "changes", "limit": 2, "withRemoved": true})),
            &mut tracker,
        )
        .expect("first");
        let first_value = serde_json::to_value(first).expect("json");
        assert_eq!(first_value["nextCursor"], "chg:200:2");
        assert!(first_value.get("removedSessionIds").is_none());
        let second = handle_request(
            &conn,
            &parse(json!({"id": 2, "op": "changes", "limit": 2, "cursor": "chg:200:2", "withRemoved": true})),
            &mut tracker,
        )
        .expect("second");
        let second_value = serde_json::to_value(second).expect("json");
        assert_eq!(second_value["nextCursor"], "chg:300:3");

        conn.execute(
            "DELETE FROM agent_session_records WHERE session_id='session-aaaaaaaa'",
            [],
        )
        .expect("delete");
        conn.execute(
            "INSERT INTO agent_session_records VALUES ('session-dddddddd', ?1)",
            params![record("session-dddddddd", 400, None).to_string()],
        )
        .expect("insert");
        conn.execute(
            "UPDATE agent_session_records SET record_json=?1 WHERE session_id='session-bbbbbbbb'",
            params![record("session-bbbbbbbb", 450, None).to_string()],
        )
        .expect("update");

        let incremental = handle_request(
            &conn,
            &parse(json!({"id": 3, "op": "changes", "limit": 10, "cursor": "chg:300:3", "withRemoved": true})),
            &mut tracker,
        )
        .expect("incremental");
        let incremental_value = serde_json::to_value(incremental).expect("json");
        assert_eq!(incremental_value["ok"], true);
        assert_eq!(incremental_value["removedSessionIds"], json!(["session-aaaaaaaa"]));
        assert!(incremental_value.get("resyncRequired").is_none());
        let ids: Vec<&str> = incremental_value["sessions"]
            .as_array()
            .expect("sessions")
            .iter()
            .filter_map(|row| row["sessionId"].as_str())
            .collect();
        assert!(ids.contains(&"session-bbbbbbbb"));
        assert!(ids.contains(&"session-dddddddd"));

        conn.execute(
            "UPDATE agent_session_records SET record_json=?1 WHERE session_id='session-cccccccc'",
            params![record("session-cccccccc", 10, None).to_string()],
        )
        .expect("rollback");
        let rollback = handle_request(
            &conn,
            &parse(json!({"id": 4, "op": "changes", "limit": 10, "cursor": "chg:450:5", "withRemoved": true})),
            &mut tracker,
        )
        .expect("rollback");
        let rollback_value = serde_json::to_value(rollback).expect("json");
        assert_eq!(rollback_value["resyncRequired"], true);

        let fresh_tracker = SessionListTracker::default();
        let mut fresh = fresh_tracker;
        let lost = handle_request(
            &conn,
            &parse(json!({"id": 5, "op": "changes", "limit": 10, "cursor": "chg:450:5", "withRemoved": true})),
            &mut fresh,
        )
        .expect("lost baseline");
        let lost_value = serde_json::to_value(lost).expect("json");
        assert_eq!(lost_value["resyncRequired"], true);

        let plain = handle_request(
            &conn,
            &parse(json!({"id": 6, "op": "changes", "limit": 10})),
            &mut SessionListTracker::default(),
        )
        .expect("plain");
        let plain_value = serde_json::to_value(plain).expect("json");
        assert!(plain_value.get("removedSessionIds").is_none());
        assert!(plain_value.get("resyncRequired").is_none());
    }

    #[test]
    fn list_walk_reports_changes_cursor_and_removals() {
        let (_dir, path) = create_db(
            "CREATE TABLE agent_session_records (session_id TEXT PRIMARY KEY, record_json TEXT NOT NULL);",
        );
        let conn = Connection::open(&path).expect("open");
        for (id, updated) in [
            ("session-aaaaaaaa", 100_i64),
            ("session-bbbbbbbb", 200_i64),
            ("session-cccccccc", 300_i64),
        ] {
            conn.execute(
                "INSERT INTO agent_session_records VALUES (?1, ?2)",
                params![id, record(id, updated, None).to_string()],
            )
            .expect("insert");
        }
        let parse = |value: Value| -> SessionListCommand {
            serde_json::from_value(value).expect("command")
        };
        let mut tracker = SessionListTracker::default();
        let page1 = handle_request(
            &conn,
            &parse(json!({"id": 1, "op": "list", "limit": 2, "withRemoved": true})),
            &mut tracker,
        )
        .expect("page1");
        let page1_value = serde_json::to_value(page1).expect("json");
        assert_eq!(page1_value["changesCursor"], "chg:200:2");
        assert_eq!(page1_value["hasMore"], true);
        let page2 = handle_request(
            &conn,
            &parse(json!({"id": 2, "op": "list", "limit": 2, "cursor": "list:2", "withRemoved": true})),
            &mut tracker,
        )
        .expect("page2");
        let page2_value = serde_json::to_value(page2).expect("json");
        assert_eq!(page2_value["changesCursor"], "chg:300:3");
        assert_eq!(page2_value["hasMore"], false);
        assert!(page2_value.get("resyncRequired").is_none());

        conn.execute(
            "DELETE FROM agent_session_records WHERE session_id='session-aaaaaaaa'",
            [],
        )
        .expect("delete");
        conn.execute(
            "INSERT INTO agent_session_records VALUES ('session-dddddddd', ?1)",
            params![record("session-dddddddd", 400, None).to_string()],
        )
        .expect("insert");
        let changes = handle_request(
            &conn,
            &parse(json!({"id": 3, "op": "changes", "limit": 10, "cursor": "chg:300:3", "withRemoved": true})),
            &mut tracker,
        )
        .expect("changes");
        let changes_value = serde_json::to_value(changes).expect("json");
        assert_eq!(changes_value["removedSessionIds"], json!(["session-aaaaaaaa"]));
        assert_eq!(
            changes_value["sessions"][0]["sessionId"],
            "session-dddddddd"
        );
        assert!(changes_value.get("resyncRequired").is_none());
    }

    #[test]
    fn read_snapshot_isolates_paging_from_concurrent_commits() {
        let (_dir, path) = create_db(
            "PRAGMA journal_mode=WAL;
             CREATE TABLE agent_session_records (session_id TEXT PRIMARY KEY, record_json TEXT NOT NULL);",
        );
        let writer = Connection::open(&path).expect("writer");
        writer
            .execute(
                "INSERT INTO agent_session_records VALUES ('session-aaaaaaaa', ?1)",
                params![record("session-aaaaaaaa", 100, None).to_string()],
            )
            .expect("seed");
        let reader = open_read_only(&path).expect("reader");
        let seen = with_read_snapshot(&reader, |snapshot| {
            let before: i64 = snapshot
                .query_row("SELECT COUNT(*) FROM agent_session_records", [], |row| row.get(0))?;
            writer
                .execute(
                    "INSERT INTO agent_session_records VALUES ('session-bbbbbbbb', ?1)",
                    params![record("session-bbbbbbbb", 200, None).to_string()],
                )
                .expect("concurrent commit");
            let inside: i64 = snapshot
                .query_row("SELECT COUNT(*) FROM agent_session_records", [], |row| row.get(0))?;
            assert_eq!(before, 1);
            assert_eq!(inside, 1, "open snapshot must not observe concurrent commit");
            Ok(inside)
        })
        .expect("snapshot");
        assert_eq!(seen, 1);
        let visible: i64 = reader
            .query_row("SELECT COUNT(*) FROM agent_session_records", [], |row| row.get(0))
            .expect("after commit");
        assert_eq!(visible, 2, "new transaction sees concurrent commit");
    }

    #[test]
    fn reports_missing_database_explicitly() {
        let dir = tempfile::tempdir().expect("tempdir");
        let missing = dir.path().join("absent.db");
        let mut output = Vec::new();
        let result = serve_session_list(&missing, Cursor::new(Vec::new()), &mut output);
        assert!(result.is_err());
    }
}
