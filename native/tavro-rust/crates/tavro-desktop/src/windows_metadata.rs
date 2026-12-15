use crate::updater_manifest::{decode_base64_strict, encode_base64};
use serde::{Deserialize, Serialize};
use std::io::{BufRead, Write};

pub const MAX_WINDOWS_PROCESS_ROWS: usize = 32_768;
const DPAPI_KEY_PREFIX: &[u8] = b"DPAPI";
const APP_BOUND_KEY_PREFIX: &[u8] = b"APPB";
/// Standard Microsoft DPAPI CryptProtectData provider GUID:
/// {df9d8cd0-1501-11d1-8c7a-00c04fc297eb} in little-endian mixed GUID byte order.
const DPAPI_STANDARD_PROVIDER_GUID: [u8; 16] = [
    0xd0, 0x8c, 0x9d, 0xdf, 0x01, 0x15, 0xd1, 0x11, 0x8c, 0x7a, 0x00, 0xc0, 0x4f, 0xc2, 0x97,
    0xeb,
];

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WindowsProcessIdentityRow {
    pub pid: u32,
    pub ppid: u32,
    pub name: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub creation_time_ms: Option<f64>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WindowsProcessRow {
    pub pid: u32,
    pub ppid: u32,
    pub name: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub creation_time_ms: Option<f64>,
    pub command: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CommandLineHealthRow {
    pub pid: u32,
    #[serde(default)]
    pub command_line: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CommandLineRecoveryHealth {
    pub status: String,
    pub should_warn: bool,
    pub processes: usize,
    pub with_command_line: usize,
    pub truncated: bool,
}

fn value_as_string(value: Option<&serde_json::Value>) -> String {
    match value {
        None | Some(serde_json::Value::Null) => String::new(),
        Some(serde_json::Value::String(s)) => s.clone(),
        Some(serde_json::Value::Bool(b)) => b.to_string(),
        Some(serde_json::Value::Number(n)) => n.to_string(),
        Some(other) => other.to_string(),
    }
}

fn value_as_u32(value: Option<&serde_json::Value>) -> Option<u32> {
    match value {
        Some(serde_json::Value::Number(n)) => {
            if let Some(u) = n.as_u64() {
                u32::try_from(u).ok()
            } else if let Some(f) = n.as_f64() {
                if f.is_finite() && f >= 0.0 && f <= f64::from(u32::MAX) {
                    Some(f.trunc() as u32)
                } else {
                    None
                }
            } else {
                None
            }
        }
        Some(serde_json::Value::String(s)) => s.trim().parse::<u32>().ok(),
        _ => None,
    }
}

/// Parses PowerShell `Get-CimInstance Win32_Process | ConvertTo-Json -Compress` output.
/// Returns `None` on invalid JSON (preserving TS `null` contract) and `Some(vec![])` on empty stdout.
pub fn parse_windows_cim_process_rows(stdout: &str) -> Option<(Vec<WindowsProcessRow>, bool)> {
    let trimmed = stdout.trim();
    if trimmed.is_empty() {
        return Some((Vec::new(), false));
    }
    let parsed: serde_json::Value = serde_json::from_str(trimmed).ok()?;
    let items: Vec<&serde_json::Value> = match &parsed {
        serde_json::Value::Array(arr) => arr.iter().collect(),
        single => vec![single],
    };

    let truncated = items.len() > MAX_WINDOWS_PROCESS_ROWS;
    let mut rows = Vec::with_capacity(items.len().min(MAX_WINDOWS_PROCESS_ROWS));
    for item in items.into_iter().take(MAX_WINDOWS_PROCESS_ROWS) {
        let Some(obj) = item.as_object() else {
            continue;
        };
        let Some(pid) = value_as_u32(obj.get("ProcessId")) else {
            continue;
        };
        let Some(ppid) = value_as_u32(obj.get("ParentProcessId")) else {
            continue;
        };
        let name = value_as_string(obj.get("Name"));
        let cmd = value_as_string(obj.get("CommandLine"));
        let command = if cmd.is_empty() { name.clone() } else { cmd };
        rows.push(WindowsProcessRow {
            pid,
            ppid,
            name,
            creation_time_ms: None,
            command,
        });
    }
    Some((rows, truncated))
}

pub fn project_identity_rows(rows: &[WindowsProcessRow]) -> (Vec<WindowsProcessIdentityRow>, bool) {
    let truncated = rows.len() > MAX_WINDOWS_PROCESS_ROWS;
    let out = rows
        .iter()
        .take(MAX_WINDOWS_PROCESS_ROWS)
        .map(|row| WindowsProcessIdentityRow {
            pid: row.pid,
            ppid: row.ppid,
            name: row.name.clone(),
            creation_time_ms: row.creation_time_ms.filter(|v| v.is_finite()),
        })
        .collect();
    (out, truncated)
}

pub fn evaluate_command_line_recovery_health(
    self_pid: u32,
    rows: &[CommandLineHealthRow],
) -> CommandLineRecoveryHealth {
    let truncated = rows.len() > MAX_WINDOWS_PROCESS_ROWS;
    let bounded = &rows[..rows.len().min(MAX_WINDOWS_PROCESS_ROWS)];
    let with_command_line = bounded
        .iter()
        .filter(|row| row.command_line.as_deref().is_some_and(|s| !s.is_empty()))
        .count();

    let Some(self_row) = bounded.iter().find(|row| row.pid == self_pid) else {
        return CommandLineRecoveryHealth {
            status: "self_missing".to_string(),
            should_warn: false,
            processes: bounded.len(),
            with_command_line,
            truncated,
        };
    };

    let self_has_cmd = self_row
        .command_line
        .as_deref()
        .is_some_and(|s| !s.is_empty());

    if self_has_cmd {
        CommandLineRecoveryHealth {
            status: "healthy".to_string(),
            should_warn: false,
            processes: bounded.len(),
            with_command_line,
            truncated,
        }
    } else {
        CommandLineRecoveryHealth {
            status: "refused".to_string(),
            should_warn: true,
            processes: bounded.len(),
            with_command_line,
            truncated,
        }
    }
}

fn is_windows_drive_root(value: &str) -> bool {
    let bytes = value.as_bytes();
    bytes.len() >= 3
        && bytes[0].is_ascii_alphabetic()
        && bytes[1] == b':'
        && (bytes[2] == b'\\' || bytes[2] == b'/')
}

/// Resolves `%SystemRoot%\System32\<exe>` (or `%windir%`, defaulting to `C:\Windows`)
/// using Windows backslash separators identically to Node's `path.win32.join`.
pub fn resolve_system32_exe_path(
    exe: &str,
    system_root: Option<&str>,
    windir: Option<&str>,
) -> String {
    let root = [system_root, windir]
        .into_iter()
        .flatten()
        .map(str::trim)
        .find(|candidate| is_windows_drive_root(candidate))
        .unwrap_or("C:\\Windows");

    let normalized_root = root.replace('/', "\\");
    let trimmed_root = normalized_root.trim_end_matches('\\');
    let normalized_exe = exe.trim().replace('/', "\\");
    let trimmed_exe = normalized_exe.trim_start_matches('\\');
    format!("{trimmed_root}\\System32\\{trimmed_exe}")
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DpapiBlobMetadata {
    pub valid: bool,
    pub key_scheme: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub envelope_version: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub master_key_version: Option<u32>,
    pub has_standard_provider_guid: bool,
    pub payload_bytes: usize,
    pub error_kind: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DpapiLocalStateKeyResult {
    pub status: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub wrapped_key: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub key_scheme: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub blob_metadata: Option<DpapiBlobMetadata>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error_kind: Option<String>,
}

fn read_u32_le(bytes: &[u8], offset: usize) -> Option<u32> {
    let slice = bytes.get(offset..offset + 4)?;
    Some(u32::from_le_bytes([slice[0], slice[1], slice[2], slice[3]]))
}

/// Inspects a raw DPAPI blob (with or without Chromium `DPAPI`/`APPB`/`v10`/`v11`/`v20` prefix)
/// encoded as base64.
pub fn inspect_dpapi_blob_header(blob_base64: &str) -> DpapiBlobMetadata {
    let trimmed = blob_base64.trim();
    if trimmed.is_empty() {
        return DpapiBlobMetadata {
            valid: false,
            key_scheme: "unknown".to_string(),
            envelope_version: None,
            master_key_version: None,
            has_standard_provider_guid: false,
            payload_bytes: 0,
            error_kind: "empty_blob".to_string(),
        };
    }

    let Some(decoded) = decode_base64_strict(trimmed) else {
        return DpapiBlobMetadata {
            valid: false,
            key_scheme: "unknown".to_string(),
            envelope_version: None,
            master_key_version: None,
            has_standard_provider_guid: false,
            payload_bytes: 0,
            error_kind: "invalid_base64".to_string(),
        };
    };

    if decoded.is_empty() {
        return DpapiBlobMetadata {
            valid: false,
            key_scheme: "unknown".to_string(),
            envelope_version: None,
            master_key_version: None,
            has_standard_provider_guid: false,
            payload_bytes: 0,
            error_kind: "empty_blob".to_string(),
        };
    }

    let (key_scheme, payload) = if decoded.starts_with(DPAPI_KEY_PREFIX) {
        ("dpapi_prefixed", &decoded[DPAPI_KEY_PREFIX.len()..])
    } else if decoded.starts_with(APP_BOUND_KEY_PREFIX) {
        ("app_bound", &decoded[APP_BOUND_KEY_PREFIX.len()..])
    } else if decoded.starts_with(b"v10") {
        ("chromium_v10", &decoded[3..])
    } else if decoded.starts_with(b"v11") {
        ("chromium_v11", &decoded[3..])
    } else if decoded.starts_with(b"v20") {
        ("chromium_v20", &decoded[3..])
    } else {
        ("dpapi_raw", decoded.as_slice())
    };

    if payload.is_empty() {
        return DpapiBlobMetadata {
            valid: false,
            key_scheme: key_scheme.to_string(),
            envelope_version: None,
            master_key_version: None,
            has_standard_provider_guid: false,
            payload_bytes: 0,
            error_kind: "truncated_header".to_string(),
        };
    }

    // For Chromium AES-GCM ciphertext envelopes (v10/v11/v20), require 12-byte nonce + 16-byte tag.
    if matches!(key_scheme, "chromium_v10" | "chromium_v11" | "chromium_v20") {
        let valid = payload.len() >= 28;
        let version = match key_scheme {
            "chromium_v10" => Some(10),
            "chromium_v11" => Some(11),
            "chromium_v20" => Some(20),
            _ => None,
        };
        return DpapiBlobMetadata {
            valid,
            key_scheme: key_scheme.to_string(),
            envelope_version: version,
            master_key_version: None,
            has_standard_provider_guid: false,
            payload_bytes: payload.len(),
            error_kind: if valid {
                "ok".to_string()
            } else {
                "truncated_header".to_string()
            },
        };
    }

    // Windows DPAPI DATA_BLOB structure:
    // [0..4] dwVersion (u32 LE, typically 1)
    // [4..20] guidProvider (16 bytes)
    // [20..24] dwMasterKeyVersion (u32 LE, typically 1)
    let envelope_version = read_u32_le(payload, 0);
    let has_standard_provider_guid = payload
        .get(4..20)
        .is_some_and(|guid| guid == DPAPI_STANDARD_PROVIDER_GUID);
    let master_key_version = if has_standard_provider_guid {
        read_u32_le(payload, 20)
    } else {
        None
    };

    let (valid, error_kind) = if payload.len() < 4 {
        (false, "truncated_header")
    } else if has_standard_provider_guid && envelope_version != Some(1) {
        (false, "unsupported_version")
    } else {
        (true, "ok")
    };

    DpapiBlobMetadata {
        valid,
        key_scheme: key_scheme.to_string(),
        envelope_version,
        master_key_version,
        has_standard_provider_guid,
        payload_bytes: payload.len(),
        error_kind: error_kind.to_string(),
    }
}

/// Parses Chromium `Local State` JSON to extract the DPAPI-wrapped `os_crypt.encrypted_key`.
pub fn parse_chromium_local_state_dpapi_key(local_state_json: &str) -> DpapiLocalStateKeyResult {
    let Ok(root) = serde_json::from_str::<serde_json::Value>(local_state_json) else {
        return DpapiLocalStateKeyResult {
            status: "unreadable".to_string(),
            wrapped_key: None,
            key_scheme: None,
            blob_metadata: None,
            error_kind: Some("malformed_json".to_string()),
        };
    };

    let encrypted_key = root
        .get("os_crypt")
        .and_then(|os_crypt| os_crypt.get("encrypted_key"))
        .and_then(serde_json::Value::as_str);

    let Some(encrypted_key) = encrypted_key else {
        let has_app_bound = root
            .get("os_crypt")
            .and_then(|os_crypt| os_crypt.get("app_bound_encrypted_key"))
            .and_then(serde_json::Value::as_str)
            .is_some();
        return DpapiLocalStateKeyResult {
            status: "absent".to_string(),
            wrapped_key: None,
            key_scheme: if has_app_bound {
                Some("app_bound".to_string())
            } else {
                None
            },
            blob_metadata: None,
            error_kind: Some(
                if has_app_bound {
                    "app_bound_key_only"
                } else {
                    "missing_encrypted_key"
                }
                .to_string(),
            ),
        };
    };

    let Some(wrapped) = decode_base64_strict(encrypted_key) else {
        return DpapiLocalStateKeyResult {
            status: "absent".to_string(),
            wrapped_key: None,
            key_scheme: Some("unknown".to_string()),
            blob_metadata: None,
            error_kind: Some("invalid_base64".to_string()),
        };
    };

    if wrapped.len() <= DPAPI_KEY_PREFIX.len() || !wrapped.starts_with(DPAPI_KEY_PREFIX) {
        return DpapiLocalStateKeyResult {
            status: "absent".to_string(),
            wrapped_key: None,
            key_scheme: Some(
                if wrapped.starts_with(APP_BOUND_KEY_PREFIX) {
                    "app_bound"
                } else {
                    "unknown"
                }
                .to_string(),
            ),
            blob_metadata: None,
            error_kind: Some("missing_dpapi_prefix".to_string()),
        };
    }

    let inner = &wrapped[DPAPI_KEY_PREFIX.len()..];
    let wrapped_key = encode_base64(inner);
    let blob_metadata = inspect_dpapi_blob_header(encrypted_key);

    DpapiLocalStateKeyResult {
        status: "ok".to_string(),
        wrapped_key: Some(wrapped_key),
        key_scheme: Some("dpapi".to_string()),
        blob_metadata: Some(blob_metadata),
        error_kind: Some("ok".to_string()),
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DpapiUnprotectClassification {
    pub status: String,
    pub retryable: bool,
    pub error_kind: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub plaintext_base64: Option<String>,
}

pub fn classify_dpapi_unprotect_result(
    exit_code: Option<i32>,
    timed_out: bool,
    stderr: &str,
    stdout: &str,
) -> DpapiUnprotectClassification {
    if timed_out || exit_code.is_none() {
        return DpapiUnprotectClassification {
            status: "error".to_string(),
            retryable: true,
            error_kind: if timed_out {
                "timeout".to_string()
            } else {
                "process_terminated".to_string()
            },
            plaintext_base64: None,
        };
    }

    if exit_code == Some(0) {
        let trimmed = stdout.trim();
        if trimmed.is_empty() || decode_base64_strict(trimmed).is_none() {
            return DpapiUnprotectClassification {
                status: "rejected".to_string(),
                retryable: false,
                error_kind: "invalid_plaintext_base64".to_string(),
                plaintext_base64: None,
            };
        }
        return DpapiUnprotectClassification {
            status: "ok".to_string(),
            retryable: false,
            error_kind: "ok".to_string(),
            plaintext_base64: Some(trimmed.to_string()),
        };
    }

    let lower = stderr.to_ascii_lowercase();
    let error_kind = if lower.contains("key not valid for use in specified state")
        || lower.contains("cryptographicexception")
        || lower.contains("data is invalid")
    {
        "dpapi_key_rejected"
    } else if lower.contains("frombase64string") || lower.contains("base-64") {
        "invalid_input_base64"
    } else {
        "dpapi_unprotect_failed"
    };

    DpapiUnprotectClassification {
        status: "rejected".to_string(),
        retryable: false,
        error_kind: error_kind.to_string(),
        plaintext_base64: None,
    }
}

#[derive(Debug, Deserialize)]
#[serde(tag = "op", rename_all = "snake_case", rename_all_fields = "camelCase")]
pub enum WindowsMetadataRequest {
    ParseCimRows {
        stdout: String,
    },
    ProjectIdentityRows {
        rows: Vec<WindowsProcessRow>,
    },
    EvaluateCmdlineHealth {
        self_pid: u32,
        rows: Vec<CommandLineHealthRow>,
    },
    ResolveSystem32Path {
        exe: String,
        #[serde(default)]
        system_root: Option<String>,
        #[serde(default)]
        windir: Option<String>,
    },
    ParseLocalStateDpapiKey {
        local_state_json: String,
    },
    InspectDpapiBlob {
        blob_base64: String,
    },
    ClassifyDpapiUnprotect {
        #[serde(default)]
        exit_code: Option<i32>,
        #[serde(default)]
        timed_out: bool,
        #[serde(default)]
        stderr: String,
        #[serde(default)]
        stdout: String,
    },
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WindowsMetadataResponse {
    pub ok: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub cim_rows: Option<Option<Vec<WindowsProcessRow>>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub identity_rows: Option<Vec<WindowsProcessIdentityRow>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub truncated: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub cmdline_health: Option<CommandLineRecoveryHealth>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub resolved_path: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub local_state_key: Option<DpapiLocalStateKeyResult>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub dpapi_blob: Option<DpapiBlobMetadata>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub dpapi_unprotect: Option<DpapiUnprotectClassification>,
}

impl WindowsMetadataResponse {
    fn err(message: impl Into<String>) -> Self {
        Self {
            ok: false,
            error: Some(message.into()),
            cim_rows: None,
            identity_rows: None,
            truncated: None,
            cmdline_health: None,
            resolved_path: None,
            local_state_key: None,
            dpapi_blob: None,
            dpapi_unprotect: None,
        }
    }
}

pub fn handle_windows_metadata_request(
    request: WindowsMetadataRequest,
) -> WindowsMetadataResponse {
    match request {
        WindowsMetadataRequest::ParseCimRows { stdout } => {
            match parse_windows_cim_process_rows(&stdout) {
                Some((rows, truncated)) => WindowsMetadataResponse {
                    ok: true,
                    error: None,
                    cim_rows: Some(Some(rows)),
                    identity_rows: None,
                    truncated: Some(truncated),
                    cmdline_health: None,
                    resolved_path: None,
                    local_state_key: None,
                    dpapi_blob: None,
                    dpapi_unprotect: None,
                },
                None => WindowsMetadataResponse {
                    ok: true,
                    error: None,
                    cim_rows: Some(None),
                    identity_rows: None,
                    truncated: Some(false),
                    cmdline_health: None,
                    resolved_path: None,
                    local_state_key: None,
                    dpapi_blob: None,
                    dpapi_unprotect: None,
                },
            }
        }
        WindowsMetadataRequest::ProjectIdentityRows { rows } => {
            let (projected, truncated) = project_identity_rows(&rows);
            WindowsMetadataResponse {
                ok: true,
                error: None,
                cim_rows: None,
                identity_rows: Some(projected),
                truncated: Some(truncated),
                cmdline_health: None,
                resolved_path: None,
                local_state_key: None,
                dpapi_blob: None,
                dpapi_unprotect: None,
            }
        }
        WindowsMetadataRequest::EvaluateCmdlineHealth { self_pid, rows } => {
            WindowsMetadataResponse {
                ok: true,
                error: None,
                cim_rows: None,
                identity_rows: None,
                truncated: None,
                cmdline_health: Some(evaluate_command_line_recovery_health(self_pid, &rows)),
                resolved_path: None,
                local_state_key: None,
                dpapi_blob: None,
                dpapi_unprotect: None,
            }
        }
        WindowsMetadataRequest::ResolveSystem32Path {
            exe,
            system_root,
            windir,
        } => WindowsMetadataResponse {
            ok: true,
            error: None,
            cim_rows: None,
            identity_rows: None,
            truncated: None,
            cmdline_health: None,
            resolved_path: Some(resolve_system32_exe_path(
                &exe,
                system_root.as_deref(),
                windir.as_deref(),
            )),
            local_state_key: None,
            dpapi_blob: None,
            dpapi_unprotect: None,
        },
        WindowsMetadataRequest::ParseLocalStateDpapiKey { local_state_json } => {
            WindowsMetadataResponse {
                ok: true,
                error: None,
                cim_rows: None,
                identity_rows: None,
                truncated: None,
                cmdline_health: None,
                resolved_path: None,
                local_state_key: Some(parse_chromium_local_state_dpapi_key(&local_state_json)),
                dpapi_blob: None,
                dpapi_unprotect: None,
            }
        }
        WindowsMetadataRequest::InspectDpapiBlob { blob_base64 } => WindowsMetadataResponse {
            ok: true,
            error: None,
            cim_rows: None,
            identity_rows: None,
            truncated: None,
            cmdline_health: None,
            resolved_path: None,
            local_state_key: None,
            dpapi_blob: Some(inspect_dpapi_blob_header(&blob_base64)),
            dpapi_unprotect: None,
        },
        WindowsMetadataRequest::ClassifyDpapiUnprotect {
            exit_code,
            timed_out,
            stderr,
            stdout,
        } => WindowsMetadataResponse {
            ok: true,
            error: None,
            cim_rows: None,
            identity_rows: None,
            truncated: None,
            cmdline_health: None,
            resolved_path: None,
            local_state_key: None,
            dpapi_blob: None,
            dpapi_unprotect: Some(classify_dpapi_unprotect_result(
                exit_code, timed_out, &stderr, &stdout,
            )),
        },
    }
}

pub fn serve_windows_metadata<R: BufRead, W: Write>(
    reader: R,
    mut writer: W,
) -> std::io::Result<()> {
    for line in reader.lines() {
        let line = line?;
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }
        let response = match serde_json::from_str::<WindowsMetadataRequest>(trimmed) {
            Ok(req) => handle_windows_metadata_request(req),
            Err(error) => {
                WindowsMetadataResponse::err(format!("invalid windows-metadata request: {error}"))
            }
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
    fn parses_cim_rows_and_projects_identity() {
        let json = r#"[{"ProcessId":100,"ParentProcessId":1,"Name":"node.exe","CommandLine":"node app.js"},{"ProcessId":"200","ParentProcessId":"100","Name":"cmd.exe","CommandLine":null}]"#;
        let (rows, truncated) = parse_windows_cim_process_rows(json).expect("valid json");
        assert!(!truncated);
        assert_eq!(rows.len(), 2);
        assert_eq!(rows[0].command, "node app.js");
        assert_eq!(rows[1].command, "cmd.exe");

        let (identity, id_truncated) = project_identity_rows(&rows);
        assert!(!id_truncated);
        assert_eq!(identity.len(), 2);
        assert_eq!(identity[1].pid, 200);
        assert_eq!(identity[1].ppid, 100);
    }

    #[test]
    fn evaluates_cmdline_recovery_health() {
        let refused = evaluate_command_line_recovery_health(
            42,
            &[
                CommandLineHealthRow {
                    pid: 42,
                    command_line: Some(String::new()),
                },
                CommandLineHealthRow {
                    pid: 99,
                    command_line: Some("foo.exe".to_string()),
                },
            ],
        );
        assert_eq!(refused.status, "refused");
        assert!(refused.should_warn);
        assert_eq!(refused.processes, 2);
        assert_eq!(refused.with_command_line, 1);

        let healthy = evaluate_command_line_recovery_health(
            42,
            &[CommandLineHealthRow {
                pid: 42,
                command_line: Some("tavro.exe".to_string()),
            }],
        );
        assert_eq!(healthy.status, "healthy");
        assert!(!healthy.should_warn);
    }

    #[test]
    fn resolves_system32_paths_matching_node_win32() {
        assert_eq!(
            resolve_system32_exe_path("cmd.exe", Some("D:\\Win"), Some("E:\\Win")),
            "D:\\Win\\System32\\cmd.exe"
        );
        assert_eq!(
            resolve_system32_exe_path("cmd.exe", Some("   "), Some("D:\\Win")),
            "D:\\Win\\System32\\cmd.exe"
        );
        assert_eq!(
            resolve_system32_exe_path("cmd.exe", Some("Windows"), Some("")),
            "C:\\Windows\\System32\\cmd.exe"
        );
        assert_eq!(
            resolve_system32_exe_path("cmd.exe", None, None),
            "C:\\Windows\\System32\\cmd.exe"
        );
    }

    #[test]
    fn parses_local_state_dpapi_key_and_blob_header() {
        let mut raw = Vec::new();
        raw.extend_from_slice(b"DPAPI");
        raw.extend_from_slice(&1u32.to_le_bytes()); // dwVersion = 1
        raw.extend_from_slice(&DPAPI_STANDARD_PROVIDER_GUID);
        raw.extend_from_slice(&2u32.to_le_bytes()); // dwMasterKeyVersion = 2
        raw.extend_from_slice(&[0xaa; 16]);
        let encoded = encode_base64(&raw);
        let local_state = format!(r#"{{"os_crypt":{{"encrypted_key":"{encoded}"}}}}"#);

        let result = parse_chromium_local_state_dpapi_key(&local_state);
        assert_eq!(result.status, "ok");
        assert_eq!(result.key_scheme.as_deref(), Some("dpapi"));
        let meta = result.blob_metadata.expect("meta");
        assert!(meta.valid);
        assert!(meta.has_standard_provider_guid);
        assert_eq!(meta.envelope_version, Some(1));
        assert_eq!(meta.master_key_version, Some(2));

        let malformed = parse_chromium_local_state_dpapi_key("{bad json");
        assert_eq!(malformed.status, "unreadable");
        assert_eq!(malformed.error_kind.as_deref(), Some("malformed_json"));

        let classified = classify_dpapi_unprotect_result(
            Some(1),
            false,
            "CryptographicException: Key not valid for use in specified state.",
            "",
        );
        assert_eq!(classified.status, "rejected");
        assert_eq!(classified.error_kind, "dpapi_key_rejected");
    }
}
