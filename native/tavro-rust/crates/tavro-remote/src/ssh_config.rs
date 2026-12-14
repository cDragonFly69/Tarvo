//! OpenSSH config parsing, alias claim analysis, home/ProgramData path expansion,
//! and safe remote/SFTP path validation.
//!
//! Mirrors `src/main/ssh/config/ssh-config-parser.ts`,
//! `src/main/ssh/config/ssh-config-alias-claim.ts`,
//! `src/main/ssh/config/ssh-config-path-expansion.ts`,
//! `src/main/ssh/remote-host/ssh-remote-platform.ts`, and
//! `src/main/ssh/system-transport/file-transfer/system-ssh-sftp-path.ts`.

use crate::text::{is_js_whitespace, js_trim};
use serde::{Deserialize, Serialize};
use thiserror::Error;

pub const MAX_SSH_CONFIG_BYTES: usize = 16 * 1024 * 1024;
pub const MAX_SSH_CONFIG_HOSTS: usize = 65_536;
pub const MAX_SSH_ALIAS_GROUPS: usize = 65_536;

const PROGRAMDATA_TOKEN: &str = "__PROGRAMDATA__";

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SshConfigHost {
    pub host: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub hostname: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub port: Option<u16>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub user: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub identity_file: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub identity_agent: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub identities_only: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub gssapi_authentication: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub proxy_command: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub proxy_use_fdpass: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub proxy_jump: Option<String>,
}

impl SshConfigHost {
    fn new(host: String) -> Self {
        Self {
            host,
            hostname: None,
            port: None,
            user: None,
            identity_file: None,
            identity_agent: None,
            identities_only: None,
            gssapi_authentication: None,
            proxy_command: None,
            proxy_use_fdpass: None,
            proxy_jump: None,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SshConfigAliasClaims {
    pub host_pattern_groups: Vec<Vec<String>>,
    pub has_match_block: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum RemotePathFlavor {
    Posix,
    Windows,
}

#[derive(Debug, Error, PartialEq, Eq)]
pub enum RemotePathError {
    #[error("Unsafe remote path segment: {0}")]
    UnsafeSegment(String),
    #[error("Path cannot be addressed over sftp: {0}")]
    UnsupportedSftpPath(String),
}

fn program_data_token_remainder(filepath: &str) -> Option<&str> {
    let rest = filepath.strip_prefix(PROGRAMDATA_TOKEN)?;
    if rest.is_empty() || rest.starts_with('\\') || rest.starts_with('/') {
        Some(rest)
    } else {
        None
    }
}

/// Expand `~`, `~/`, `~\`, and `__PROGRAMDATA__` with separator boundary validation.
pub fn resolve_ssh_config_home_path(
    filepath: &str,
    home_dir: &str,
    program_data: Option<&str>,
    platform: &str,
) -> String {
    let sep = if platform == "win32" { '\\' } else { '/' };
    if let Some(rest) = program_data_token_remainder(filepath) {
        return match program_data.filter(|value| !value.is_empty()) {
            Some(pd) => join_platform_path(pd, rest, sep),
            None => filepath.to_string(),
        };
    }
    if filepath == "~" {
        return home_dir.to_string();
    }
    if let Some(rest) = filepath.strip_prefix("~/").or_else(|| filepath.strip_prefix("~\\")) {
        let mut out = home_dir.trim_end_matches(['/', '\\']).to_string();
        for segment in rest.split(['/', '\\']).filter(|s| !s.is_empty()) {
            if !out.is_empty() && !out.ends_with(sep) {
                out.push(sep);
            }
            out.push_str(segment);
        }
        return if out.is_empty() {
            home_dir.to_string()
        } else {
            out
        };
    }
    filepath.to_string()
}

fn join_platform_path(base: &str, rest: &str, sep: char) -> String {
    if rest.is_empty() {
        return base.to_string();
    }
    let clean_base = base.trim_end_matches(['/', '\\']);
    let clean_rest = rest.trim_start_matches(['/', '\\']);
    let normalized_rest = if sep == '\\' {
        clean_rest.replace('/', "\\")
    } else {
        clean_rest.to_string()
    };
    if normalized_rest.is_empty() {
        format!("{clean_base}{sep}")
    } else {
        format!("{clean_base}{sep}{normalized_rest}")
    }
}

/// Parse directive `^([^=\s]+)(?:\s*=\s*|\s+)(.*)$` using JS whitespace semantics.
fn parse_config_directive(line: &str) -> Option<(String, &str)> {
    let mut key_end = 0;
    for (idx, ch) in line.char_indices() {
        if ch == '=' || is_js_whitespace(ch) {
            key_end = idx;
            break;
        }
        key_end = idx + ch.len_utf8();
    }
    if key_end == 0 || key_end >= line.len() {
        return None;
    }
    let key = &line[..key_end];
    let after_key = &line[key_end..];
    let trimmed_after_key = after_key.trim_start_matches(is_js_whitespace);
    let rest = if let Some(after_eq) = trimmed_after_key.strip_prefix('=') {
        after_eq.trim_start_matches(is_js_whitespace)
    } else if after_key.len() != trimmed_after_key.len() {
        trimmed_after_key
    } else {
        return None;
    };
    Some((key.to_ascii_lowercase(), js_trim(rest)))
}

fn split_open_ssh_arguments(input: &str) -> Vec<String> {
    let mut args = Vec::new();
    let mut current = String::new();
    let mut in_quotes = false;
    let mut escaped = false;

    for ch in input.chars() {
        if escaped {
            current.push(ch);
            escaped = false;
            continue;
        }
        if in_quotes && ch == '\\' {
            escaped = true;
            continue;
        }
        if ch == '"' {
            in_quotes = !in_quotes;
            continue;
        }
        if !in_quotes && ch == '#' {
            break;
        }
        if !in_quotes && is_js_whitespace(ch) {
            if !current.is_empty() {
                args.push(std::mem::take(&mut current));
            }
            continue;
        }
        current.push(ch);
    }

    if !current.is_empty() {
        args.push(current);
    }
    args
}

fn parse_scalar_config_value(input: &str) -> String {
    split_open_ssh_arguments(input)
        .into_iter()
        .next()
        .unwrap_or_default()
}

fn parse_js_int_or_22(value: &str) -> u16 {
    let trimmed = value.trim_start_matches(is_js_whitespace);
    let mut chars = trimmed.chars().peekable();
    let negative = if matches!(chars.peek(), Some('-')) {
        chars.next();
        true
    } else {
        if matches!(chars.peek(), Some('+')) {
            chars.next();
        }
        false
    };
    let mut digits = String::new();
    for ch in chars {
        if ch.is_ascii_digit() {
            digits.push(ch);
        } else {
            break;
        }
    }
    if digits.is_empty() || negative {
        return 22;
    }
    match digits.parse::<u16>() {
        Ok(0) | Err(_) => 22,
        Ok(port) => port,
    }
}

/// Parse concrete OpenSSH `Host` aliases, excluding wildcard/negated patterns and `Match` blocks.
pub fn parse_ssh_config(
    content: &str,
    home_dir: &str,
    program_data: Option<&str>,
    platform: &str,
) -> Vec<SshConfigHost> {
    let mut hosts: Vec<SshConfigHost> = Vec::new();
    let mut current: Vec<SshConfigHost> = Vec::new();

    for raw_line in content.split('\n') {
        let line = js_trim(raw_line);
        if line.is_empty() || line.starts_with('#') {
            continue;
        }
        let Some((key, raw_value)) = parse_config_directive(line) else {
            continue;
        };

        if key == "host" {
            if !current.is_empty() {
                append_bounded_hosts(&mut hosts, &mut current);
            }
            let concrete: Vec<String> = split_open_ssh_arguments(raw_value)
                .into_iter()
                .filter(|p| !p.starts_with('!') && !p.contains('*') && !p.contains('?'))
                .collect();
            current = concrete.into_iter().map(SshConfigHost::new).collect();
            continue;
        }

        if key == "match" {
            if !current.is_empty() {
                append_bounded_hosts(&mut hosts, &mut current);
            }
            continue;
        }

        if current.is_empty() {
            continue;
        }

        let value = parse_scalar_config_value(raw_value);
        match key.as_str() {
            "hostname" => {
                for host in &mut current {
                    if host.hostname.is_none() {
                        host.hostname = Some(value.clone());
                    }
                }
            }
            "port" => {
                let port = parse_js_int_or_22(&value);
                for host in &mut current {
                    if host.port.is_none() {
                        host.port = Some(port);
                    }
                }
            }
            "user" => {
                for host in &mut current {
                    if host.user.is_none() {
                        host.user = Some(value.clone());
                    }
                }
            }
            "identityfile" => {
                let expanded =
                    resolve_ssh_config_home_path(&value, home_dir, program_data, platform);
                for host in &mut current {
                    host.identity_file = Some(expanded.clone());
                }
            }
            "identityagent" => {
                let expanded =
                    resolve_ssh_config_home_path(&value, home_dir, program_data, platform);
                for host in &mut current {
                    if host.identity_agent.is_none() {
                        host.identity_agent = Some(expanded.clone());
                    }
                }
            }
            "identitiesonly" => {
                let flag = value.eq_ignore_ascii_case("yes");
                for host in &mut current {
                    if host.identities_only.is_none() {
                        host.identities_only = Some(flag);
                    }
                }
            }
            "gssapiauthentication" => {
                let flag = value.eq_ignore_ascii_case("yes");
                for host in &mut current {
                    if host.gssapi_authentication.is_none() {
                        host.gssapi_authentication = Some(flag);
                    }
                }
            }
            "proxycommand" => {
                let cmd = js_trim(raw_value).to_string();
                for host in &mut current {
                    if host.proxy_command.is_none() {
                        host.proxy_command = Some(cmd.clone());
                    }
                }
            }
            "proxyusefdpass" => {
                let flag = value.eq_ignore_ascii_case("yes");
                for host in &mut current {
                    if host.proxy_use_fdpass.is_none() {
                        host.proxy_use_fdpass = Some(flag);
                    }
                }
            }
            "proxyjump" => {
                for host in &mut current {
                    if host.proxy_jump.is_none() {
                        host.proxy_jump = Some(value.clone());
                    }
                }
            }
            _ => {}
        }
    }

    if !current.is_empty() {
        append_bounded_hosts(&mut hosts, &mut current);
    }
    hosts
}

fn append_bounded_hosts(target: &mut Vec<SshConfigHost>, entries: &mut Vec<SshConfigHost>) {
    for entry in entries.drain(..) {
        if target.len() >= MAX_SSH_CONFIG_HOSTS {
            break;
        }
        target.push(entry);
    }
}

pub fn parse_ssh_config_alias_claims(content: &str) -> SshConfigAliasClaims {
    let mut host_pattern_groups = Vec::new();
    let mut has_match_block = false;

    for raw_line in content.split('\n') {
        let line = js_trim(raw_line);
        if line.is_empty() || line.starts_with('#') {
            continue;
        }
        let Some((key, raw_value)) = parse_config_directive(line) else {
            continue;
        };
        if key == "host" {
            let patterns = split_open_ssh_arguments(raw_value);
            if !patterns.is_empty() && host_pattern_groups.len() < MAX_SSH_ALIAS_GROUPS {
                host_pattern_groups.push(patterns);
            }
        } else if key == "match" {
            has_match_block = true;
        }
    }

    SshConfigAliasClaims {
        host_pattern_groups,
        has_match_block,
    }
}

fn normalize_ssh_config_alias(alias: &str) -> String {
    js_trim(alias).to_lowercase()
}

fn is_catch_all_host_pattern(pattern: &str) -> bool {
    !pattern.is_empty() && pattern.bytes().all(|b| b == b'*')
}

/// Glob matching for OpenSSH Host patterns (`*` and `?`) without regex compilation overhead.
fn matches_host_pattern(pattern: &str, normalized_alias: &str) -> bool {
    let pat: Vec<char> = normalize_ssh_config_alias(pattern).chars().collect();
    let txt: Vec<char> = normalized_alias.chars().collect();
    let (mut pi, mut ti) = (0usize, 0usize);
    let (mut star_idx, mut match_idx) = (None, 0usize);

    while ti < txt.len() {
        if pi < pat.len() && (pat[pi] == '?' || pat[pi] == txt[ti]) {
            pi += 1;
            ti += 1;
        } else if pi < pat.len() && pat[pi] == '*' {
            star_idx = Some(pi);
            match_idx = ti;
            pi += 1;
        } else if let Some(star) = star_idx {
            pi = star + 1;
            match_idx += 1;
            ti = match_idx;
        } else {
            return false;
        }
    }
    while pi < pat.len() && pat[pi] == '*' {
        pi += 1;
    }
    pi == pat.len()
}

/// Conservative alias-claim check: returns `false` only when provably unclaimed.
pub fn ssh_config_may_claim_alias(alias: &str, claims: Option<&SshConfigAliasClaims>) -> bool {
    let normalized_alias = normalize_ssh_config_alias(alias);
    let Some(claims) = claims else {
        return true;
    };
    if normalized_alias.is_empty() || claims.has_match_block {
        return true;
    }
    claims.host_pattern_groups.iter().any(|patterns| {
        if patterns.iter().any(|p| p.starts_with('!')) {
            true
        } else {
            patterns.iter().any(|p| {
                !is_catch_all_host_pattern(p) && matches_host_pattern(p, &normalized_alias)
            })
        }
    })
}

pub fn normalize_windows_remote_path(path: &str) -> String {
    path.replace('\\', "/")
}

/// Reject traversal, NUL, separators, and (on Windows) reserved devices / NTFS stream chars.
pub fn assert_safe_remote_path_segment(
    segment: &str,
    flavor: RemotePathFlavor,
) -> Result<(), RemotePathError> {
    if segment.is_empty()
        || segment == "."
        || segment == ".."
        || segment.contains('/')
        || segment.contains('\0')
    {
        return Err(RemotePathError::UnsafeSegment(format!("{segment:?}")));
    }
    if flavor == RemotePathFlavor::Posix {
        return Ok(());
    }
    let normalized = normalize_windows_remote_path(segment);
    let device_stem = normalized.split('.').next().unwrap_or("").to_uppercase();
    let has_unsafe_char = normalized
        .chars()
        .any(|c| (c as u32) <= 31 || matches!(c, '<' | '>' | ':' | '"' | '|' | '?' | '*'));
    let trailing_space_or_dot = normalized.ends_with(' ') || normalized.ends_with('.');
    if normalized.contains('/')
        || has_unsafe_char
        || trailing_space_or_dot
        || is_windows_reserved_device(&device_stem)
    {
        return Err(RemotePathError::UnsafeSegment(format!("{segment:?}")));
    }
    Ok(())
}

fn is_windows_reserved_device(upper_stem: &str) -> bool {
    if matches!(
        upper_stem,
        "CON" | "PRN" | "AUX" | "NUL" | "CONIN$" | "CONOUT$" | "CLOCK$"
    ) {
        return true;
    }
    if let Some(rest) = upper_stem
        .strip_prefix("COM")
        .or_else(|| upper_stem.strip_prefix("LPT"))
    {
        let mut chars = rest.chars();
        if let (Some(ch), None) = (chars.next(), chars.next()) {
            return matches!(
                ch,
                '1'..='9' | '\u{00B9}' | '\u{00B2}' | '\u{00B3}'
            );
        }
    }
    false
}

pub fn validate_remote_home(home: &str, flavor: RemotePathFlavor) -> bool {
    if home.is_empty() || home.bytes().any(|b| b == 0 || b == b'\n' || b == b'\r') {
        return false;
    }
    match flavor {
        RemotePathFlavor::Posix => home.starts_with('/'),
        RemotePathFlavor::Windows => {
            home.starts_with("//")
                || (home.len() >= 3
                    && home.as_bytes()[0].is_ascii_alphabetic()
                    && home.as_bytes()[1] == b':'
                    && home.as_bytes()[2] == b'/')
        }
    }
}

/// Windows SFTP roots drive paths under `/`: `C:/Users/dev` -> `/C:/Users/dev`.
/// Explicitly rejects UNC and relative paths rather than guessing.
pub fn to_sftp_remote_path(remote_path: &str) -> Result<String, RemotePathError> {
    let normalized = normalize_windows_remote_path(remote_path);
    let bytes = normalized.as_bytes();
    if bytes.len() >= 4
        && bytes[0] == b'/'
        && bytes[1].is_ascii_alphabetic()
        && bytes[2] == b':'
        && bytes[3] == b'/'
    {
        return Ok(normalized);
    }
    if bytes.len() >= 3 && bytes[0].is_ascii_alphabetic() && bytes[1] == b':' && bytes[2] == b'/' {
        return Ok(format!("/{normalized}"));
    }
    Err(RemotePathError::UnsupportedSftpPath(
        serde_json::to_string(remote_path).unwrap_or_else(|_| format!("{remote_path:?}")),
    ))
}

/// Quote an SFTP batch argument, escaping `\` and `"`, and rejecting `\n`, `\r`, `\0`.
pub fn quote_sftp_batch_argument(value: &str) -> Result<String, RemotePathError> {
    if value.bytes().any(|b| b == b'\n' || b == b'\r' || b == 0) {
        return Err(RemotePathError::UnsupportedSftpPath(
            serde_json::to_string(value).unwrap_or_else(|_| format!("{value:?}")),
        ));
    }
    let mut out = String::with_capacity(value.len() + 2);
    out.push('"');
    for ch in value.chars() {
        if ch == '\\' || ch == '"' {
            out.push('\\');
        }
        out.push(ch);
    }
    out.push('"');
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_ssh_config_with_quotes_comments_and_first_value_wins() {
        let cfg = "\
# comment\n\
Host web-1 web-2 *.ignored !blocked\n\
  HostName 10.0.0.1 # inline\n\
  HostName 10.0.0.2\n\
  Port=2222\n\
  User deploy\n\
  IdentityFile ~/.ssh/first\n\
  IdentityFile ~/.ssh/second\n\
  ProxyCommand ssh -W %h:%p bastion # keep comment\n\
  IdentitiesOnly yes\n\
Match host *.internal\n\
  User ignored\n";

        let hosts = parse_ssh_config(cfg, "/home/alice", None, "darwin");
        assert_eq!(hosts.len(), 2);
        assert_eq!(hosts[0].host, "web-1");
        assert_eq!(hosts[0].hostname.as_deref(), Some("10.0.0.1"));
        assert_eq!(hosts[0].port, Some(2222));
        assert_eq!(hosts[0].user.as_deref(), Some("deploy"));
        assert_eq!(hosts[0].identity_file.as_deref(), Some("/home/alice/.ssh/second"));
        assert_eq!(
            hosts[0].proxy_command.as_deref(),
            Some("ssh -W %h:%p bastion # keep comment")
        );
        assert_eq!(hosts[0].identities_only, Some(true));
        assert_eq!(hosts[1].host, "web-2");
    }

    #[test]
    fn preserves_programdata_boundary_and_u0085_whitespace() {
        assert_eq!(
            resolve_ssh_config_home_path(
                "__PROGRAMDATA__\\ssh\\known_hosts",
                "/home/a",
                Some("C:\\ProgramData"),
                "win32"
            ),
            "C:\\ProgramData\\ssh\\known_hosts"
        );
        // Must not rewrite prefix collisions.
        assert_eq!(
            resolve_ssh_config_home_path(
                "__PROGRAMDATA__evil/x",
                "/home/a",
                Some("C:\\ProgramData"),
                "win32"
            ),
            "__PROGRAMDATA__evil/x"
        );
        // U+0085 is NOT trimmed in JS, so HostName keeps trailing U+0085.
        let hosts = parse_ssh_config("Host nel\n  HostName box\u{0085}\n", "/h", None, "darwin");
        assert_eq!(hosts[0].hostname.as_deref(), Some("box\u{0085}"));
    }

    #[test]
    fn alias_claims_are_conservative_and_glob_aware() {
        let claims = parse_ssh_config_alias_claims("Host *\nHost prod-*\nHost app-?\n");
        assert!(ssh_config_may_claim_alias("prod-1", Some(&claims)));
        assert!(ssh_config_may_claim_alias("APP-a", Some(&claims)));
        assert!(!ssh_config_may_claim_alias("staging", Some(&claims)));
        assert!(ssh_config_may_claim_alias("staging", None));

        let with_match = parse_ssh_config_alias_claims("Match host foo\n");
        assert!(ssh_config_may_claim_alias("anything", Some(&with_match)));
    }

    #[test]
    fn validates_sftp_and_remote_path_segments() {
        assert_eq!(
            to_sftp_remote_path("C:\\Users\\dev\\f.bin").unwrap(),
            "/C:/Users/dev/f.bin"
        );
        assert!(to_sftp_remote_path("//server/share/f.bin").is_err());
        assert_eq!(
            quote_sftp_batch_argument("C:\\src\\f.bin").unwrap(),
            "\"C:\\\\src\\\\f.bin\""
        );
        assert!(quote_sftp_batch_argument("/tmp/a\nrm -rf b").is_err());
        assert!(assert_safe_remote_path_segment("CON.txt", RemotePathFlavor::Windows).is_err());
        assert!(assert_safe_remote_path_segment("COM\u{00B2}", RemotePathFlavor::Windows).is_err());
        assert!(assert_safe_remote_path_segment("..", RemotePathFlavor::Posix).is_err());
        assert!(assert_safe_remote_path_segment("ok-file.txt", RemotePathFlavor::Windows).is_ok());
    }
}
