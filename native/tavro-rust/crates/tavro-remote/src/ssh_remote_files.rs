//! Remote file browsing command planning/parsing, bounded directory transfer budget,
//! and SFTP namespace resolution validation & decision logic.

use crate::{
    ssh_command_wrap::quote_posix_shell,
    ssh_config::{RemotePathFlavor, assert_safe_remote_path_segment},
    text::js_trim,
};
use serde::{Deserialize, Serialize};
use std::cmp::Ordering;

pub const POSIX_COMMAND_NOT_FOUND_EXIT: i32 = 127;
pub const MAX_BROWSE_OUTPUT_BYTES: usize = 16 * 1024 * 1024;
pub const MAX_BROWSE_ENTRIES: usize = 100_000;

pub const TRANSFER_PLAN_MAX_RETAINED_BYTES: usize = 32 * 1024 * 1024;
pub const TRANSFER_PLAN_MAX_ENTRIES: usize = 100_000;
pub const TRANSFER_PLAN_MAX_DEPTH: usize = 256;
pub const TRANSFER_PLAN_MAX_PATH_BYTES: usize = 64 * 1024;

pub const DIRECTORY_TRANSFER_CAPACITY_ERROR_CODE: &str = "directory_transfer_capacity";
pub const DIRECTORY_TRANSFER_CAPACITY_ERROR_MESSAGE: &str =
    "Folder transfer plan is too large to retain safely. Transfer smaller folders separately.";

const POSIX_LIST_WITH_DIR_MARKERS: &str = "entries=$(command ls -1A) && printf '%s\\n' \"$entries\" | while IFS= read -r f; do if [ -d \"$f\" ]; then printf '%s/\\n' \"$f\"; else printf '%s\\n' \"$f\"; fi; done";

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RemoteDirEntry {
    pub name: String,
    pub is_directory: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RemoteBrowseParseOutput {
    pub ok: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub resolved_path: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub entries: Option<Vec<RemoteDirEntry>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub path_flavor: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error_kind: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub exit_code: Option<i32>,
}

/// Quote against injection, substituting `$HOME` explicitly because single quotes suppress tilde expansion.
pub fn shell_escape_browse_path(dir_path: &str) -> String {
    if dir_path == "~" {
        return "\"$HOME\"".to_string();
    }
    if let Some(rest) = dir_path.strip_prefix("~/") {
        return format!("\"$HOME\"/{}", quote_posix_shell(rest));
    }
    quote_posix_shell(dir_path)
}

pub fn build_posix_browse_command(dir_path: &str) -> String {
    format!(
        "cd {} && pwd && {}",
        shell_escape_browse_path(dir_path),
        POSIX_LIST_WITH_DIR_MARKERS
    )
}

/// Quote a PowerShell literal matching `quotePowerShellLiteral` in TS.
pub fn quote_powershell_literal(value: &str) -> String {
    if value.contains('\r') || value.contains('\n') {
        let mut escaped = String::with_capacity(value.len() + 4);
        for ch in value.chars() {
            match ch {
                '\r' => escaped.push_str("`r"),
                '\n' => escaped.push_str("`n"),
                '`' | '$' | '"' | '\u{201C}' | '\u{201D}' | '\u{201E}' => {
                    escaped.push('`');
                    escaped.push(ch);
                }
                _ => escaped.push(ch),
            }
        }
        return format!("\"{escaped}\"");
    }
    let mut escaped = String::with_capacity(value.len() + 2);
    escaped.push('\'');
    for ch in value.chars() {
        match ch {
            '\'' | '\u{2018}' | '\u{2019}' | '\u{201A}' | '\u{201B}' => {
                escaped.push(ch);
                escaped.push(ch);
            }
            _ => escaped.push(ch),
        }
    }
    escaped.push('\'');
    escaped
}

/// Normalize renderer `/C:/` and drive-relative `C:` to rooted Windows paths before `Set-Location`.
pub fn normalize_windows_drive_path(value: &str) -> String {
    let bytes = value.as_bytes();
    let stripped = if bytes.len() >= 3
        && bytes[0] == b'/'
        && bytes[1].is_ascii_alphabetic()
        && bytes[2] == b':'
        && (bytes.len() == 3 || bytes[3] == b'/' || bytes[3] == b'\\')
    {
        &value[1..]
    } else {
        value
    };
    let sbytes = stripped.as_bytes();
    if sbytes.len() == 2 && sbytes[0].is_ascii_alphabetic() && sbytes[1] == b':' {
        format!("{stripped}/")
    } else {
        stripped.to_string()
    }
}

pub fn powershell_path_expression(dir_path: &str) -> String {
    if dir_path == "~" {
        return "$HOME".to_string();
    }
    if let Some(rest) = dir_path.strip_prefix("~/").or_else(|| dir_path.strip_prefix("~\\")) {
        return format!("Join-Path $HOME {}", quote_powershell_literal(rest));
    }
    quote_powershell_literal(&normalize_windows_drive_path(dir_path))
}

pub fn build_windows_browse_script(dir_path: &str) -> String {
    let trimmed = js_trim(dir_path);
    if !trimmed.is_empty() && trimmed.bytes().all(|b| b == b'/' || b == b'\\') {
        return [
            "$ErrorActionPreference = 'Stop'",
            "[Console]::OutputEncoding = [System.Text.Encoding]::UTF8",
            "Write-Output '/'",
            "Get-PSDrive -PSProvider FileSystem | Where-Object { $_.Name -match '^[A-Za-z]$' } | Sort-Object Name | ForEach-Object { Write-Output (($_.Name.ToUpperInvariant() + ':\\') + '/') }",
        ]
        .join("; ");
    }

    let dir_expr = powershell_path_expression(dir_path);
    [
        "$ErrorActionPreference = 'Stop'".to_string(),
        "[Console]::OutputEncoding = [System.Text.Encoding]::UTF8".to_string(),
        format!("$dir = {dir_expr}"),
        "Set-Location -LiteralPath $dir".to_string(),
        "$resolved = (Get-Location).ProviderPath".to_string(),
        "Write-Output ($resolved -replace '\\\\', '/')".to_string(),
        "Get-ChildItem -LiteralPath $resolved -Force | ForEach-Object {".to_string(),
        "  if ($_.PSIsContainer) { Write-Output ($_.Name + '/') } else { Write-Output $_.Name }"
            .to_string(),
        "}".to_string(),
    ]
    .join("; ")
}

/// Natural numeric filename ordering matching `Intl.Collator('en', { numeric: true })`
/// with code-unit tie-breaker for numeric ties (e.g. `2` vs `02`).
pub fn compare_file_names_natural(a: &str, b: &str) -> Ordering {
    let mut ai = a.chars().peekable();
    let mut bi = b.chars().peekable();

    while let (Some(&ac), Some(&bc)) = (ai.peek(), bi.peek()) {
        if ac.is_ascii_digit() && bc.is_ascii_digit() {
            let mut a_digits = String::new();
            while let Some(&c) = ai.peek() {
                if c.is_ascii_digit() {
                    a_digits.push(c);
                    ai.next();
                } else {
                    break;
                }
            }
            let mut b_digits = String::new();
            while let Some(&c) = bi.peek() {
                if c.is_ascii_digit() {
                    b_digits.push(c);
                    bi.next();
                } else {
                    break;
                }
            }
            let a_trimmed = a_digits.trim_start_matches('0');
            let b_trimmed = b_digits.trim_start_matches('0');
            let ord = a_trimmed
                .len()
                .cmp(&b_trimmed.len())
                .then_with(|| a_trimmed.cmp(b_trimmed));
            if ord != Ordering::Equal {
                return ord;
            }
        } else {
            ai.next();
            bi.next();
            let al = ac.to_lowercase().to_string();
            let bl = bc.to_lowercase().to_string();
            let ord = al.cmp(&bl);
            if ord != Ordering::Equal {
                return ord;
            }
        }
    }

    match (ai.peek().is_some(), bi.peek().is_some()) {
        (false, true) => Ordering::Less,
        (true, false) => Ordering::Greater,
        _ => a.encode_utf16().cmp(b.encode_utf16()),
    }
}

pub fn sort_remote_dir_entries(entries: &mut [RemoteDirEntry]) {
    entries.sort_by(|a, b| {
        b.is_directory
            .cmp(&a.is_directory)
            .then_with(|| compare_file_names_natural(&a.name, &b.name))
    });
}

pub fn is_posix_command_not_found(exit_code: Option<i32>) -> bool {
    exit_code == Some(POSIX_COMMAND_NOT_FOUND_EXIT)
}

pub fn parse_remote_browse_output(
    stdout: &str,
    stderr: &str,
    exit_code: Option<i32>,
    path_flavor: &str,
) -> RemoteBrowseParseOutput {
    if stdout.len() > MAX_BROWSE_OUTPUT_BYTES || stderr.len() > MAX_BROWSE_OUTPUT_BYTES {
        return RemoteBrowseParseOutput {
            ok: false,
            resolved_path: None,
            entries: None,
            path_flavor: None,
            error: Some("Remote directory listing exceeded maximum output size".to_string()),
            error_kind: Some("plain".to_string()),
            exit_code,
        };
    }

    let trimmed_stderr = js_trim(stderr);
    if exit_code != Some(0) {
        let msg = if !trimmed_stderr.is_empty() {
            trimmed_stderr.to_string()
        } else if let Some(code) = exit_code {
            format!("Remote listing failed (exit {code})")
        } else {
            "Remote listing failed (channel closed without exit status)".to_string()
        };
        return RemoteBrowseParseOutput {
            ok: false,
            resolved_path: None,
            entries: None,
            path_flavor: None,
            error: Some(msg),
            error_kind: Some("remote_browse_error".to_string()),
            exit_code,
        };
    }

    let trimmed_stdout = js_trim(stdout);
    if !trimmed_stderr.is_empty() && trimmed_stdout.is_empty() {
        return RemoteBrowseParseOutput {
            ok: false,
            resolved_path: None,
            entries: None,
            path_flavor: None,
            error: Some(trimmed_stderr.to_string()),
            error_kind: Some("plain".to_string()),
            exit_code,
        };
    }

    let lines: Vec<&str> = trimmed_stdout
        .split('\n')
        .map(|line| line.strip_suffix('\r').unwrap_or(line))
        .collect();
    if lines.is_empty() {
        return RemoteBrowseParseOutput {
            ok: false,
            resolved_path: None,
            entries: None,
            path_flavor: None,
            error: Some("Empty response from remote".to_string()),
            error_kind: Some("plain".to_string()),
            exit_code,
        };
    }

    let resolved_path = lines[0].to_string();
    let mut entries = Vec::new();
    for &line in &lines[1..] {
        if line.is_empty() || line == "./" || line == "../" {
            continue;
        }
        if entries.len() >= MAX_BROWSE_ENTRIES {
            break;
        }
        if let Some(dir_name) = line.strip_suffix('/') {
            entries.push(RemoteDirEntry {
                name: dir_name.to_string(),
                is_directory: true,
            });
        } else {
            entries.push(RemoteDirEntry {
                name: line.to_string(),
                is_directory: false,
            });
        }
    }
    sort_remote_dir_entries(&mut entries);

    RemoteBrowseParseOutput {
        ok: true,
        resolved_path: Some(resolved_path),
        entries: Some(entries),
        path_flavor: Some(path_flavor.to_string()),
        error: None,
        error_kind: None,
        exit_code: Some(0),
    }
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DirectoryTransferBudgetState {
    pub retained_bytes: usize,
    pub entries: usize,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DirectoryTransferBudgetRecordResult {
    pub ok: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub bytes: Option<usize>,
    pub state: DirectoryTransferBudgetState,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error_code: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

impl DirectoryTransferBudgetState {
    pub fn record(&mut self, paths: &[String], depth: usize) -> DirectoryTransferBudgetRecordResult {
        if depth > TRANSFER_PLAN_MAX_DEPTH || self.entries >= TRANSFER_PLAN_MAX_ENTRIES {
            return DirectoryTransferBudgetRecordResult {
                ok: false,
                bytes: None,
                state: self.clone(),
                error_code: Some(DIRECTORY_TRANSFER_CAPACITY_ERROR_CODE.to_string()),
                error: Some(DIRECTORY_TRANSFER_CAPACITY_ERROR_MESSAGE.to_string()),
            };
        }

        let mut bytes: usize = 256;
        for path in paths {
            if path.len() > TRANSFER_PLAN_MAX_PATH_BYTES {
                return DirectoryTransferBudgetRecordResult {
                    ok: false,
                    bytes: None,
                    state: self.clone(),
                    error_code: Some(DIRECTORY_TRANSFER_CAPACITY_ERROR_CODE.to_string()),
                    error: Some(DIRECTORY_TRANSFER_CAPACITY_ERROR_MESSAGE.to_string()),
                };
            }
            let utf16_units = path.encode_utf16().count();
            bytes = bytes.saturating_add(utf16_units.saturating_mul(2));
        }

        if self.retained_bytes.saturating_add(bytes) > TRANSFER_PLAN_MAX_RETAINED_BYTES {
            return DirectoryTransferBudgetRecordResult {
                ok: false,
                bytes: None,
                state: self.clone(),
                error_code: Some(DIRECTORY_TRANSFER_CAPACITY_ERROR_CODE.to_string()),
                error: Some(DIRECTORY_TRANSFER_CAPACITY_ERROR_MESSAGE.to_string()),
            };
        }

        self.entries += 1;
        self.retained_bytes += bytes;
        DirectoryTransferBudgetRecordResult {
            ok: true,
            bytes: Some(bytes),
            state: self.clone(),
            error_code: None,
            error: None,
        }
    }

    pub fn release(&mut self, bytes: usize, entries: usize) {
        self.retained_bytes = self.retained_bytes.saturating_sub(bytes);
        self.entries = self.entries.saturating_sub(entries);
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SftpNamespacePathMapping {
    pub home_relative_namespace_root: String,
    pub home_relative_path: String,
    pub shell_probe_path: String,
    pub home_relative_probe_path: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum SftpMarkerProbe {
    Present,
    Absent,
    Inconclusive { detail: String },
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SftpNamespaceDecision {
    pub action: String,
    pub path: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub inconclusive_operation: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub inconclusive_detail: Option<String>,
}

fn has_nul_or_line_break(value: &str) -> bool {
    value.contains('\0') || value.contains('\r') || value.contains('\n')
}

fn assert_absolute_posix_path(label: &str, value: &str) -> Result<(), String> {
    if !value.starts_with('/') || has_nul_or_line_break(value) {
        return Err(format!("SFTP namespace {label} must be an absolute POSIX path"));
    }
    if value == "/" {
        return Ok(());
    }
    for segment in value[1..].split('/') {
        assert_safe_remote_path_segment(segment, RemotePathFlavor::Posix)
            .map_err(|err| err.to_string())?;
    }
    Ok(())
}

fn assert_home_relative_posix_path(label: &str, value: &str) -> Result<(), String> {
    if value.is_empty() || value.starts_with('/') || has_nul_or_line_break(value) {
        return Err(format!("SFTP namespace {label} must be a relative POSIX path"));
    }
    for segment in value.split('/') {
        assert_safe_remote_path_segment(segment, RemotePathFlavor::Posix)
            .map_err(|err| err.to_string())?;
    }
    Ok(())
}

pub fn validate_sftp_namespace_mapping(
    shell_absolute_path: &str,
    mapping: &SftpNamespacePathMapping,
) -> Result<(), String> {
    assert_absolute_posix_path("transfer path", shell_absolute_path)?;
    assert_absolute_posix_path("marker path", &mapping.shell_probe_path)?;
    assert_home_relative_posix_path("relative namespace root", &mapping.home_relative_namespace_root)?;
    assert_home_relative_posix_path("relative transfer path", &mapping.home_relative_path)?;
    assert_home_relative_posix_path("relative marker path", &mapping.home_relative_probe_path)?;

    let expected_suffix = format!("/{}", mapping.home_relative_path);
    if !shell_absolute_path.ends_with(&expected_suffix) {
        return Err("SFTP namespace transfer paths must share one home-relative suffix".to_string());
    }

    let marker_file_name = mapping.home_relative_probe_path.rsplit('/').next().unwrap_or("");
    let shell_marker_file_name = mapping.shell_probe_path.rsplit('/').next().unwrap_or("");
    if marker_file_name.is_empty() || shell_marker_file_name != marker_file_name {
        return Err("SFTP namespace marker paths must share one marker basename".to_string());
    }

    let prefix_len = shell_absolute_path.len() - mapping.home_relative_path.len();
    let shell_namespace_prefix = &shell_absolute_path[..prefix_len];
    let expected_probe = format!("{shell_namespace_prefix}{}", mapping.home_relative_probe_path);
    if mapping.shell_probe_path != expected_probe {
        return Err(
            "SFTP namespace transfer and marker must share one shell namespace prefix".to_string(),
        );
    }

    let root = &mapping.home_relative_namespace_root;
    let root_prefix = format!("{root}/");
    if (mapping.home_relative_path != *root && !mapping.home_relative_path.starts_with(&root_prefix))
        || !mapping.home_relative_probe_path.starts_with(&root_prefix)
    {
        return Err(
            "SFTP namespace transfer and marker must be inside one namespace root".to_string(),
        );
    }

    Ok(())
}

pub fn normalize_sftp_start_path(value: Option<&str>) -> Option<String> {
    let raw = value?;
    if !raw.starts_with('/') || has_nul_or_line_break(raw) {
        return None;
    }
    if raw == "/" {
        return Some("/".to_string());
    }
    let normalized = raw.trim_end_matches('/');
    if !normalized.starts_with('/') {
        return None;
    }
    if normalized[1..]
        .split('/')
        .any(|segment| segment.is_empty() || segment == "." || segment == "..")
    {
        return None;
    }
    Some(normalized.to_string())
}

pub fn join_sftp_start_path(start_path: &str, home_relative_path: &str) -> String {
    format!("{}/{}", start_path.trim_end_matches('/'), home_relative_path)
}

pub fn decide_sftp_namespace_redirect(
    shell_absolute_path: &str,
    reported_start_path: Option<&str>,
    mapping: &SftpNamespacePathMapping,
    shell_marker: Option<&SftpMarkerProbe>,
    candidate_marker: Option<&SftpMarkerProbe>,
) -> Result<SftpNamespaceDecision, String> {
    validate_sftp_namespace_mapping(shell_absolute_path, mapping)?;

    let Some(start_path) = normalize_sftp_start_path(reported_start_path) else {
        return Ok(SftpNamespaceDecision {
            action: "retain".to_string(),
            path: shell_absolute_path.to_string(),
            inconclusive_operation: Some("REALPATH".to_string()),
            inconclusive_detail: Some("unusable start directory".to_string()),
        });
    };

    let candidate_path = join_sftp_start_path(&start_path, &mapping.home_relative_path);
    if candidate_path == shell_absolute_path {
        return Ok(SftpNamespaceDecision {
            action: "retain".to_string(),
            path: shell_absolute_path.to_string(),
            inconclusive_operation: None,
            inconclusive_detail: None,
        });
    }

    match shell_marker {
        Some(SftpMarkerProbe::Absent) => {}
        Some(SftpMarkerProbe::Inconclusive { detail }) => {
            return Ok(SftpNamespaceDecision {
                action: "retain".to_string(),
                path: shell_absolute_path.to_string(),
                inconclusive_operation: Some("LSTAT".to_string()),
                inconclusive_detail: Some(detail.clone()),
            });
        }
        _ => {
            return Ok(SftpNamespaceDecision {
                action: "retain".to_string(),
                path: shell_absolute_path.to_string(),
                inconclusive_operation: None,
                inconclusive_detail: None,
            });
        }
    }

    match candidate_marker {
        Some(SftpMarkerProbe::Present) => Ok(SftpNamespaceDecision {
            action: "redirect".to_string(),
            path: candidate_path,
            inconclusive_operation: None,
            inconclusive_detail: None,
        }),
        Some(SftpMarkerProbe::Inconclusive { detail }) => Ok(SftpNamespaceDecision {
            action: "retain".to_string(),
            path: shell_absolute_path.to_string(),
            inconclusive_operation: Some("LSTAT".to_string()),
            inconclusive_detail: Some(detail.clone()),
        }),
        _ => Ok(SftpNamespaceDecision {
            action: "retain".to_string(),
            path: shell_absolute_path.to_string(),
            inconclusive_operation: None,
            inconclusive_detail: None,
        }),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn browse_command_preserves_tilde_and_quotes_posix() {
        assert_eq!(shell_escape_browse_path("~"), "\"$HOME\"");
        assert_eq!(shell_escape_browse_path("~/my dir"), "\"$HOME\"/'my dir'");
        assert!(build_posix_browse_command("/home/me").starts_with("cd '/home/me' && pwd && "));
    }

    #[test]
    fn windows_browse_script_handles_root_and_drive_normalization() {
        assert_eq!(normalize_windows_drive_path("/C:/Users"), "C:/Users");
        assert_eq!(normalize_windows_drive_path("C:"), "C:/");
        let root_script = build_windows_browse_script("/");
        assert!(root_script.contains("Get-PSDrive -PSProvider FileSystem"));
        let dir_script = build_windows_browse_script("~/src/it's");
        assert!(dir_script.contains("Join-Path $HOME 'src/it''s'"));
    }

    #[test]
    fn parse_browse_output_sorts_dirs_first_and_natural_numeric() {
        let out = parse_remote_browse_output(
            "/home/me\r\nfile10.txt\r\nfile2.txt\r\n./\r\n../\r\n项目/\r\nalpha/\r\n",
            "",
            Some(0),
            "posix",
        );
        assert!(out.ok);
        assert_eq!(out.resolved_path.as_deref(), Some("/home/me"));
        assert_eq!(
            out.entries.unwrap(),
            vec![
                RemoteDirEntry {
                    name: "alpha".to_string(),
                    is_directory: true
                },
                RemoteDirEntry {
                    name: "项目".to_string(),
                    is_directory: true
                },
                RemoteDirEntry {
                    name: "file2.txt".to_string(),
                    is_directory: false
                },
                RemoteDirEntry {
                    name: "file10.txt".to_string(),
                    is_directory: false
                },
            ]
        );
    }

    #[test]
    fn transfer_budget_enforces_depth_path_and_byte_caps() {
        let mut budget = DirectoryTransferBudgetState::default();
        let res = budget.record(&["/a/b".to_string()], 1);
        assert!(res.ok);
        assert_eq!(res.bytes, Some(256 + 8));
        assert_eq!(budget.entries, 1);

        let over_depth = budget.record(&["/a/b".to_string()], TRANSFER_PLAN_MAX_DEPTH + 1);
        assert!(!over_depth.ok);
        assert_eq!(
            over_depth.error_code.as_deref(),
            Some(DIRECTORY_TRANSFER_CAPACITY_ERROR_CODE)
        );

        budget.release(res.bytes.unwrap(), 1);
        assert_eq!(budget.retained_bytes, 0);
        assert_eq!(budget.entries, 0);
    }

    #[test]
    fn sftp_namespace_redirect_only_when_shell_absent_and_candidate_present() {
        let mapping = SftpNamespacePathMapping {
            home_relative_namespace_root: ".tavro".to_string(),
            home_relative_path: ".tavro/bin/tavrod".to_string(),
            shell_probe_path: "/var/services/homes/alice/.tavro/.marker".to_string(),
            home_relative_probe_path: ".tavro/.marker".to_string(),
        };
        let decision = decide_sftp_namespace_redirect(
            "/var/services/homes/alice/.tavro/bin/tavrod",
            Some("/homes/alice/"),
            &mapping,
            Some(&SftpMarkerProbe::Absent),
            Some(&SftpMarkerProbe::Present),
        )
        .unwrap();
        assert_eq!(decision.action, "redirect");
        assert_eq!(decision.path, "/homes/alice/.tavro/bin/tavrod");

        let inconclusive = decide_sftp_namespace_redirect(
            "/var/services/homes/alice/.tavro/bin/tavrod",
            Some("/homes/alice"),
            &mapping,
            Some(&SftpMarkerProbe::Inconclusive {
                detail: "status 3".to_string(),
            }),
            None,
        )
        .unwrap();
        assert_eq!(inconclusive.action, "retain");
        assert_eq!(
            inconclusive.inconclusive_operation.as_deref(),
            Some("LSTAT")
        );
    }
}
