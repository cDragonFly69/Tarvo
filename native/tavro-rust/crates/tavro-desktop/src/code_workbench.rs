use crate::browser_policy::parse_http_url;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::io::{BufRead, Write};
use std::path::{Component, Path};

pub const MAX_CODE_PORT: u16 = 65_535;
pub const MAX_CODE_PATH_LEN: usize = 8_192;
pub const MAX_CODE_SESSION_ID_LEN: usize = 128;
pub const MAX_DIRTY_FILES_COUNT: usize = 10;
pub const MAX_DIRTY_FILE_LABEL_LEN: usize = 160;
pub const MAX_EXTENSION_MANIFEST_ITEMS: usize = 512;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct CodeAuthCookie {
    pub name: String,
    pub value: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct CodeServerOpenRequest {
    pub session_id: String,
    pub worktree_id: String,
    pub root: String,
    pub execution_host_id: String,
    pub dark: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct CodeServerCommand {
    pub kind: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub path: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct CodeExtensionManifestSummary {
    pub valid: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub version: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub reason: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(tag = "op", rename_all = "snake_case", rename_all_fields = "camelCase")]
pub enum CodeWorkbenchRequest {
    ValidateOrigin {
        origin: String,
    },
    ValidatePortJson {
        contents: String,
    },
    ParseAuthCookie {
        headers: Vec<String>,
    },
    AcceptsBridgeUpgrade {
        url: Option<String>,
        origin: Option<String>,
        token: String,
    },
    ValidateSessionId {
        value: Value,
    },
    ParseOpenRequest {
        value: Value,
    },
    ParseCommand {
        value: Value,
    },
    IsWorkspaceNavigation {
        url: String,
        origin: String,
        root: String,
    },
    PathInsideWorkspace {
        root: String,
        candidate: String,
    },
    ValidateExtensionState {
        message: Value,
        expected_root: String,
    },
    ValidateExtensionManifest {
        raw_json: String,
    },
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CodeWorkbenchResponse {
    pub ok: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub result: Option<Value>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

pub fn validate_code_server_origin(origin: &str) -> Result<u16, String> {
    let Some(parsed) = parse_http_url(origin) else {
        return Err("The Code workspace requires a loopback origin with an assigned port.".into());
    };
    if parsed.scheme != "http" || parsed.host != "127.0.0.1" {
        return Err("The Code workspace requires a loopback origin with an assigned port.".into());
    }
    let Some(port) = parsed.port else {
        return Err("The Code workspace requires a loopback origin with an assigned port.".into());
    };
    if port == 0 {
        return Err("The Code workspace requires a loopback origin with an assigned port.".into());
    }
    Ok(port)
}

pub fn validate_code_server_port_json(contents: &str) -> Result<u16, String> {
    let Ok(val) = serde_json::from_str::<Value>(contents) else {
        return Err("The saved Code workspace port is invalid.".into());
    };
    let Some(port) = val.as_u64() else {
        return Err("The saved Code workspace port is invalid.".into());
    };
    if !(1..=MAX_CODE_PORT as u64).contains(&port) {
        return Err("The saved Code workspace port is invalid.".into());
    }
    Ok(port as u16)
}

pub fn parse_code_auth_cookie(headers: &[String]) -> Result<CodeAuthCookie, String> {
    for header in headers {
        let has_httponly = header
            .split(';')
            .skip(1)
            .any(|attr| attr.trim().eq_ignore_ascii_case("httponly"));
        if !has_httponly {
            continue;
        }
        let pair = header.split(';').next().unwrap_or("");
        let Some((name, value)) = pair.split_once('=') else {
            continue;
        };
        let valid_name = !name.is_empty()
            && name
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-');
        let valid_value = !value.is_empty() && !value.bytes().any(|b| matches!(b, b'\r' | b'\n' | 0));
        if valid_name && valid_value {
            return Ok(CodeAuthCookie {
                name: name.to_string(),
                value: value.to_string(),
            });
        }
    }
    Err("The local Code server did not issue an authenticated session cookie.".into())
}

pub fn accepts_code_bridge_upgrade(
    url: Option<&str>,
    origin: Option<&str>,
    token: &str,
) -> bool {
    if origin.is_some() {
        return false;
    }
    let Some(url) = url else {
        return false;
    };
    let expected = format!("/{token}");
    let a = url.as_bytes();
    let b = expected.as_bytes();
    if a.len() != b.len() {
        return false;
    }
    let mut diff: u8 = 0;
    for (&x, &y) in a.iter().zip(b.iter()) {
        diff |= x ^ y;
    }
    diff == 0
}

pub fn validate_code_session_id(value: &Value) -> Result<String, String> {
    let Some(s) = value.as_str() else {
        return Err("Invalid Code session identity.".into());
    };
    if s.is_empty()
        || s.len() > MAX_CODE_SESSION_ID_LEN
        || !s
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
    {
        return Err("Invalid Code session identity.".into());
    }
    Ok(s.to_string())
}

fn is_absolute_path_str(p: &str) -> bool {
    if p.starts_with('/') {
        return true;
    }
    let bytes = p.as_bytes();
    bytes.len() >= 3
        && bytes[0].is_ascii_alphabetic()
        && bytes[1] == b':'
        && (bytes[2] == b'\\' || bytes[2] == b'/')
}

pub fn parse_code_server_open_request(value: &Value) -> Result<CodeServerOpenRequest, String> {
    let Some(obj) = value.as_object() else {
        return Err("Invalid Code workspace request.".into());
    };
    let worktree_id = obj.get("worktreeId").and_then(|v| v.as_str()).unwrap_or("");
    let root = obj.get("root").and_then(|v| v.as_str()).unwrap_or("");
    let host_id = obj
        .get("executionHostId")
        .and_then(|v| v.as_str())
        .unwrap_or("");
    let dark = obj.get("dark").and_then(|v| v.as_bool());

    if worktree_id.is_empty()
        || worktree_id.len() > MAX_CODE_PATH_LEN
        || worktree_id.contains('\0')
        || !is_absolute_path_str(root)
        || root.contains('\0')
        || root.len() > MAX_CODE_PATH_LEN
        || host_id != "local"
        || dark.is_none()
    {
        return Err("Code server requires a registered workspace on this computer.".into());
    }

    let session_id = validate_code_session_id(obj.get("sessionId").unwrap_or(&Value::Null))?;
    Ok(CodeServerOpenRequest {
        session_id,
        worktree_id: worktree_id.to_string(),
        root: root.to_string(),
        execution_host_id: "local".to_string(),
        dark: dark.unwrap_or(false),
    })
}

pub fn path_inside_code_workspace(root: &str, candidate: &str) -> bool {
    let root_path = Path::new(root);
    let cand_path = Path::new(candidate);
    if let Ok(rel) = cand_path.strip_prefix(root_path) {
        return !rel
            .components()
            .any(|c| matches!(c, Component::ParentDir));
    }
    false
}

fn is_valid_workbench_relative_path(path: &str) -> bool {
    if path.is_empty()
        || path.len() > MAX_CODE_PATH_LEN
        || path.contains('\0')
        || is_absolute_path_str(path)
        || path.starts_with('\\')
    {
        return false;
    }
    // Runs as WebAssembly on Windows too, so apply both platforms' path rules everywhere.
    let bytes = path.as_bytes();
    let has_drive = bytes.len() >= 2 && bytes[0].is_ascii_alphabetic() && bytes[1] == b':';
    !has_drive && !path.split(['/', '\\']).any(|part| part == "..")
}

pub fn parse_code_server_command(value: &Value) -> Result<CodeServerCommand, String> {
    let Some(obj) = value.as_object() else {
        return Err("Invalid Code workspace request.".into());
    };
    let Some(kind) = obj.get("kind").and_then(|v| v.as_str()) else {
        return Err("Invalid Code workspace command.".into());
    };
    match kind {
        "toggleSidebar"
        | "showConversations"
        | "refresh"
        | "selectTheme"
        | "browseThemeExtensions"
        | "saveAll"
        | "settleAutoSave"
        | "assertClean" => Ok(CodeServerCommand {
            kind: kind.to_string(),
            path: None,
        }),
        "openFile" => {
            let Some(path) = obj.get("path").and_then(|v| v.as_str()) else {
                return Err("Invalid Code workspace command.".into());
            };
            if !is_valid_workbench_relative_path(path) {
                return Err("Invalid Code workspace command.".into());
            }
            Ok(CodeServerCommand {
                kind: "openFile".to_string(),
                path: Some(path.to_string()),
            })
        }
        _ => Err("Invalid Code workspace command.".into()),
    }
}

fn percent_decode_query_component(s: &str) -> String {
    let replaced = s.replace('+', " ");
    let bytes = replaced.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%'
            && i + 2 < bytes.len()
            && let (Some(h), Some(l)) = (
                (bytes[i + 1] as char).to_digit(16),
                (bytes[i + 2] as char).to_digit(16),
            )
        {
            out.push(((h << 4) | l) as u8);
            i += 3;
            continue;
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

pub fn is_code_workspace_navigation(url: &str, origin: &str, root: &str) -> bool {
    let Some(parsed_url) = parse_http_url(url) else {
        return false;
    };
    let Some(parsed_origin) = parse_http_url(origin) else {
        return false;
    };
    if parsed_url.origin != parsed_origin.origin {
        return false;
    }
    let path_and_query = parsed_url
        .path_and_query
        .split('#')
        .next()
        .unwrap_or(&parsed_url.path_and_query);
    let (pathname, query) = path_and_query.split_once('?').unwrap_or((path_and_query, ""));
    if pathname != "/" {
        return false;
    }
    let mut folder_values = Vec::new();
    let mut has_workspace = false;
    for pair in query.split('&') {
        if pair.is_empty() {
            continue;
        }
        let (k, v) = pair.split_once('=').unwrap_or((pair, ""));
        let dk = percent_decode_query_component(k);
        if dk == "folder" {
            folder_values.push(percent_decode_query_component(v));
        } else if dk == "workspace" {
            has_workspace = true;
        }
    }
    folder_values.len() == 1 && folder_values[0] == root && !has_workspace
}

fn is_disallowed_label_char(c: char) -> bool {
    c.is_control() || matches!(c, '\u{200B}'..='\u{200F}' | '\u{202A}'..='\u{202E}' | '\u{2060}'..='\u{206F}' | '\u{FEFF}')
}

pub fn validate_code_extension_state_message(
    message: &Value,
    expected_root: &str,
) -> Result<bool, String> {
    let Some(obj) = message.as_object() else {
        return Err("The Code extension sent an invalid message.".into());
    };
    if obj.get("type").and_then(|v| v.as_str()) != Some("state") {
        return Err("Unsupported extension message type.".into());
    }
    if obj.get("root").and_then(|v| v.as_str()) != Some(expected_root) {
        return Err(
            "Open another folder using the Tavro title bar. Code workspace ownership changed."
                .into(),
        );
    }
    let dirty_count_val = obj.get("dirtyCount").unwrap_or(&Value::Null);
    let dirty_count: Option<u64> = if dirty_count_val.is_null() {
        None
    } else if let Some(n) = dirty_count_val.as_u64() {
        Some(n)
    } else {
        return Err(
            "Open another folder using the Tavro title bar. Code workspace ownership changed."
                .into(),
        );
    };

    if let Some(dirty_files) = obj.get("dirtyFiles") {
        let Some(arr) = dirty_files.as_array() else {
            return Err("The Code extension sent an invalid unsaved file list.".into());
        };
        let Some(count) = dirty_count else {
            return Err("The Code extension sent an invalid unsaved file list.".into());
        };
        if arr.len() > (count as usize).min(MAX_DIRTY_FILES_COUNT) {
            return Err("The Code extension sent an invalid unsaved file list.".into());
        }
        for item in arr {
            let Some(label) = item.as_str() else {
                return Err("The Code extension sent an invalid unsaved file list.".into());
            };
            if label.is_empty()
                || label.chars().count() > MAX_DIRTY_FILE_LABEL_LEN
                || label.chars().any(is_disallowed_label_char)
            {
                return Err("The Code extension sent an invalid unsaved file list.".into());
            }
        }
    }

    Ok(dirty_count.is_some())
}

pub fn validate_extension_manifest(raw_json: &str) -> CodeExtensionManifestSummary {
    let Ok(val) = serde_json::from_str::<Value>(raw_json) else {
        return CodeExtensionManifestSummary {
            valid: false,
            id: None,
            version: None,
            reason: Some("invalid_json".into()),
        };
    };
    let Some(obj) = val.as_object() else {
        return CodeExtensionManifestSummary {
            valid: false,
            id: None,
            version: None,
            reason: Some("expected_object".into()),
        };
    };
    let name = obj
        .get("name")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty() && s.len() <= 128);
    let publisher = obj
        .get("publisher")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty() && s.len() <= 128);
    let version = obj
        .get("version")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty() && s.len() <= 64);
    let vscode_engine = obj
        .get("engines")
        .and_then(|v| v.as_object())
        .and_then(|e| e.get("vscode"))
        .and_then(|v| v.as_str())
        .filter(|s| !s.trim().is_empty());

    if let (Some(name), Some(publisher), Some(version), Some(_)) =
        (name, publisher, version, vscode_engine)
    {
        if let Some(events) = obj.get("activationEvents").and_then(|v| v.as_array())
            && (events.len() > MAX_EXTENSION_MANIFEST_ITEMS
                || !events.iter().all(|e| e.is_string()))
        {
            return CodeExtensionManifestSummary {
                valid: false,
                id: None,
                version: None,
                reason: Some("invalid_activation_events".into()),
            };
        }
        return CodeExtensionManifestSummary {
            valid: true,
            id: Some(format!("{publisher}.{name}")),
            version: Some(version.to_string()),
            reason: None,
        };
    }

    CodeExtensionManifestSummary {
        valid: false,
        id: None,
        version: None,
        reason: Some("missing_required_fields".into()),
    }
}

pub fn handle_code_workbench_request(request: CodeWorkbenchRequest) -> CodeWorkbenchResponse {
    match request {
        CodeWorkbenchRequest::ValidateOrigin { origin } => match validate_code_server_origin(&origin) {
            Ok(port) => CodeWorkbenchResponse {
                ok: true,
                result: Some(serde_json::json!({ "valid": true, "port": port })),
                error: None,
            },
            Err(err) => CodeWorkbenchResponse {
                ok: true,
                result: Some(serde_json::json!({ "valid": false, "error": err })),
                error: None,
            },
        },
        CodeWorkbenchRequest::ValidatePortJson { contents } => {
            match validate_code_server_port_json(&contents) {
                Ok(port) => CodeWorkbenchResponse {
                    ok: true,
                    result: Some(serde_json::json!({ "valid": true, "port": port })),
                    error: None,
                },
                Err(err) => CodeWorkbenchResponse {
                    ok: true,
                    result: Some(serde_json::json!({ "valid": false, "error": err })),
                    error: None,
                },
            }
        }
        CodeWorkbenchRequest::ParseAuthCookie { headers } => {
            match parse_code_auth_cookie(&headers) {
                Ok(cookie) => CodeWorkbenchResponse {
                    ok: true,
                    result: Some(serde_json::json!({ "valid": true, "cookie": cookie })),
                    error: None,
                },
                Err(err) => CodeWorkbenchResponse {
                    ok: true,
                    result: Some(serde_json::json!({ "valid": false, "error": err })),
                    error: None,
                },
            }
        }
        CodeWorkbenchRequest::AcceptsBridgeUpgrade { url, origin, token } => {
            CodeWorkbenchResponse {
                ok: true,
                result: Some(serde_json::json!({
                    "accepted": accepts_code_bridge_upgrade(url.as_deref(), origin.as_deref(), &token)
                })),
                error: None,
            }
        }
        CodeWorkbenchRequest::ValidateSessionId { value } => {
            match validate_code_session_id(&value) {
                Ok(id) => CodeWorkbenchResponse {
                    ok: true,
                    result: Some(serde_json::json!({ "valid": true, "sessionId": id })),
                    error: None,
                },
                Err(err) => CodeWorkbenchResponse {
                    ok: true,
                    result: Some(serde_json::json!({ "valid": false, "error": err })),
                    error: None,
                },
            }
        }
        CodeWorkbenchRequest::ParseOpenRequest { value } => {
            match parse_code_server_open_request(&value) {
                Ok(req) => CodeWorkbenchResponse {
                    ok: true,
                    result: Some(serde_json::json!({ "valid": true, "request": req })),
                    error: None,
                },
                Err(err) => CodeWorkbenchResponse {
                    ok: true,
                    result: Some(serde_json::json!({ "valid": false, "error": err })),
                    error: None,
                },
            }
        }
        CodeWorkbenchRequest::ParseCommand { value } => match parse_code_server_command(&value) {
            Ok(cmd) => CodeWorkbenchResponse {
                ok: true,
                result: Some(serde_json::json!({ "valid": true, "command": cmd })),
                error: None,
            },
            Err(err) => CodeWorkbenchResponse {
                ok: true,
                result: Some(serde_json::json!({ "valid": false, "error": err })),
                error: None,
            },
        },
        CodeWorkbenchRequest::IsWorkspaceNavigation { url, origin, root } => {
            CodeWorkbenchResponse {
                ok: true,
                result: Some(serde_json::json!({
                    "allowed": is_code_workspace_navigation(&url, &origin, &root)
                })),
                error: None,
            }
        }
        CodeWorkbenchRequest::PathInsideWorkspace { root, candidate } => CodeWorkbenchResponse {
            ok: true,
            result: Some(serde_json::json!({
                "inside": path_inside_code_workspace(&root, &candidate)
            })),
            error: None,
        },
        CodeWorkbenchRequest::ValidateExtensionState {
            message,
            expected_root,
        } => match validate_code_extension_state_message(&message, &expected_root) {
            Ok(ready) => CodeWorkbenchResponse {
                ok: true,
                result: Some(serde_json::json!({ "valid": true, "ready": ready })),
                error: None,
            },
            Err(err) => CodeWorkbenchResponse {
                ok: true,
                result: Some(serde_json::json!({ "valid": false, "error": err })),
                error: None,
            },
        },
        CodeWorkbenchRequest::ValidateExtensionManifest { raw_json } => CodeWorkbenchResponse {
            ok: true,
            result: Some(serde_json::json!(validate_extension_manifest(&raw_json))),
            error: None,
        },
    }
}

pub fn serve_code_workbench<R: BufRead, W: Write>(
    reader: R,
    mut writer: W,
) -> std::io::Result<()> {
    for line_res in reader.lines() {
        let line = line_res?;
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }
        let response = match serde_json::from_str::<CodeWorkbenchRequest>(trimmed) {
            Ok(req) => handle_code_workbench_request(req),
            Err(err) => CodeWorkbenchResponse {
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
    fn open_file_rejects_escapes_with_either_separator() {
        for path in ["../x", "a/../../x", "..\\x", "a\\..\\..\\x", "C:x", "C:\\x", "\\x", "/x"] {
            assert!(!is_valid_workbench_relative_path(path), "{path}");
        }
        for path in ["src/main.rs", "src\\main.rs", "a..b/c", "..hidden"] {
            assert!(is_valid_workbench_relative_path(path), "{path}");
        }
    }

    #[test]
    fn validates_loopback_origin_and_auth_cookie() {
        assert_eq!(validate_code_server_origin("http://127.0.0.1:32101"), Ok(32101));
        assert!(validate_code_server_origin("http://example.com:32101").is_err());
        assert!(validate_code_server_origin("http://127.0.0.1:0").is_err());

        assert!(parse_code_auth_cookie(&["plain=1; SameSite=Lax".into()]).is_err());
        assert_eq!(
            parse_code_auth_cookie(&["code-session=secret; Path=/; HttpOnly".into()]),
            Ok(CodeAuthCookie {
                name: "code-session".into(),
                value: "secret".into()
            })
        );
    }

    #[test]
    fn validates_bridge_upgrade_navigation_and_manifest() {
        assert!(accepts_code_bridge_upgrade(Some("/tok123"), None, "tok123"));
        assert!(!accepts_code_bridge_upgrade(
            Some("/tok123"),
            Some("https://evil.test"),
            "tok123"
        ));
        assert!(is_code_workspace_navigation(
            "http://127.0.0.1:32000/?folder=/project",
            "http://127.0.0.1:32000",
            "/project"
        ));
        assert!(!is_code_workspace_navigation(
            "http://127.0.0.1:32000/?folder=/project&workspace=/other",
            "http://127.0.0.1:32000",
            "/project"
        ));

        let manifest = validate_extension_manifest(
            r#"{"name":"tavro-bridge","publisher":"tavro","version":"1.0.0","engines":{"vscode":"^1.90.0"}}"#,
        );
        assert!(manifest.valid);
        assert_eq!(manifest.id.as_deref(), Some("tavro.tavro-bridge"));
    }
}
