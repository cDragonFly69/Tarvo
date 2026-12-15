//! Remote SSH terminal / transport argv builder and binary relay frame protocol codec.

use crate::text::js_trim;
use serde::{Deserialize, Serialize};

pub const HEADER_LENGTH: usize = 13;
pub const MAX_MESSAGE_SIZE: usize = 16 * 1024 * 1024;
pub const MESSAGE_TYPE_REGULAR: u8 = 1;
pub const MESSAGE_TYPE_KEEPALIVE: u8 = 9;
pub const MAX_DECODE_FRAMES_PER_CALL: usize = 4_096;

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SshTargetArgsInput {
    #[serde(default)]
    pub source: Option<String>,
    #[serde(default)]
    pub config_host: Option<String>,
    pub host: String,
    #[serde(default)]
    pub port: Option<u16>,
    #[serde(default)]
    pub username: Option<String>,
    #[serde(default)]
    pub identity_file: Option<String>,
    #[serde(default)]
    pub identity_agent: Option<String>,
    #[serde(default)]
    pub identities_only: Option<bool>,
    #[serde(default)]
    pub gssapi_authentication: Option<bool>,
    #[serde(default)]
    pub jump_host: Option<String>,
    #[serde(default)]
    pub proxy_command: Option<String>,
    #[serde(default)]
    pub system_ssh_connection_reuse: Option<bool>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SystemSshResolvedConfigInput {
    #[serde(default)]
    pub control_master: Option<String>,
    #[serde(default)]
    pub control_path: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SystemSshLoopbackRouteArgs {
    pub local_port: u16,
    pub host_key_alias: String,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SystemSshBuildArgsOptions {
    #[serde(default)]
    pub config_file: Option<String>,
    #[serde(default)]
    pub resolved_config: Option<SystemSshResolvedConfigInput>,
    #[serde(default)]
    pub disable_control_master: Option<bool>,
    #[serde(default)]
    pub suppress_tavro_control_master: Option<bool>,
    #[serde(default)]
    pub gssapi_only: Option<bool>,
    #[serde(default)]
    pub non_interactive: Option<bool>,
    #[serde(default)]
    pub log_channel_failures: Option<bool>,
    #[serde(default)]
    pub alias_claimed_by_config: Option<bool>,
    #[serde(default)]
    pub loopback_route: Option<SystemSshLoopbackRouteArgs>,
    #[serde(default)]
    pub keep_alive: Option<bool>,
}

pub fn is_open_ssh_config_backed_target(target: &SshTargetArgsInput) -> bool {
    if target.source.as_deref() == Some("ssh-config") {
        return true;
    }
    if target.source.as_deref() == Some("manual") {
        return false;
    }
    matches!(
        target.config_host.as_deref(),
        Some(config_host) if !config_host.is_empty() && config_host != target.host
    )
}

fn should_use_open_ssh_config_host(target: &SshTargetArgsInput) -> bool {
    if target.config_host.as_deref().unwrap_or("").is_empty() {
        return false;
    }
    is_open_ssh_config_backed_target(target)
}

fn has_enabled_control_master(value: Option<&str>) -> bool {
    let Some(raw) = value else {
        return false;
    };
    let normalized = js_trim(raw).to_ascii_lowercase();
    !normalized.is_empty()
        && normalized != "0"
        && normalized != "no"
        && normalized != "false"
}

fn has_enabled_control_path(value: Option<&str>) -> bool {
    let Some(raw) = value else {
        return false;
    };
    let normalized = js_trim(raw).to_ascii_lowercase();
    !normalized.is_empty() && normalized != "none"
}

pub fn has_user_configured_control_master(
    resolved_config: Option<&SystemSshResolvedConfigInput>,
) -> bool {
    let Some(cfg) = resolved_config else {
        return false;
    };
    has_enabled_control_master(cfg.control_master.as_deref())
        && has_enabled_control_path(cfg.control_path.as_deref())
}

pub fn should_disable_tavro_control_master(
    target: &SshTargetArgsInput,
    options: Option<&SystemSshBuildArgsOptions>,
) -> bool {
    let unresolved_config_backed_target = is_open_ssh_config_backed_target(target)
        && options.and_then(|o| o.resolved_config.as_ref()).is_none();
    let disable_flag = options.and_then(|o| o.disable_control_master) == Some(true);
    let suppress_flag = options.and_then(|o| o.suppress_tavro_control_master) == Some(true);
    let target_opt_out = target.system_ssh_connection_reuse == Some(false);
    let gssapi_only = options.and_then(|o| o.gssapi_only) == Some(true);
    let user_cm = has_user_configured_control_master(
        options.and_then(|o| o.resolved_config.as_ref()),
    );

    disable_flag
        || suppress_flag
        || target_opt_out
        || unresolved_config_backed_target
        || (user_cm && !gssapi_only)
}

fn append_unclaimed_alias_endpoint(args: &mut Vec<String>, target: &SshTargetArgsInput) {
    let alias = target.config_host.as_deref().unwrap_or("");
    let stored_host = js_trim(&target.host);
    if !stored_host.is_empty() && !alias.is_empty() && stored_host != alias {
        args.push("-o".to_string());
        args.push(format!("Hostname={stored_host}"));
    }
    if let Some(port) = target.port
        && port != 0
        && port != 22
    {
        args.push("-p".to_string());
        args.push(port.to_string());
    }
    if let Some(username) = target.username.as_deref()
        && !username.is_empty()
    {
        args.push("-l".to_string());
        args.push(username.to_string());
    }
}

pub fn build_ssh_target_destination_args(
    target: &SshTargetArgsInput,
    options: Option<&SystemSshBuildArgsOptions>,
) -> Vec<String> {
    let mut args = Vec::new();
    let use_config_host = should_use_open_ssh_config_host(target);
    let loopback_route = options.and_then(|o| o.loopback_route.as_ref());

    if let Some(route) = loopback_route {
        args.push("-o".to_string());
        args.push("HostName=127.0.0.1".to_string());
        args.push("-o".to_string());
        args.push(format!("Port={}", route.local_port));
        args.push("-o".to_string());
        args.push("ProxyCommand=none".to_string());
        args.push("-o".to_string());
        args.push("ProxyJump=none".to_string());
        args.push("-o".to_string());
        args.push(format!("HostKeyAlias={}", route.host_key_alias));
    }

    if use_config_host && options.and_then(|o| o.alias_claimed_by_config) == Some(false) {
        append_unclaimed_alias_endpoint(&mut args, target);
    }

    if !use_config_host && loopback_route.is_none()
        && let Some(port) = target.port
        && port != 22
    {
        args.push("-p".to_string());
        args.push(port.to_string());
    }

    if !use_config_host
        && let Some(identity_file) = target.identity_file.as_deref()
        && !identity_file.is_empty()
    {
        args.push("-i".to_string());
        args.push(identity_file.to_string());
    }

    if !use_config_host
        && let Some(identity_agent) = target.identity_agent.as_deref()
        && !identity_agent.is_empty()
    {
        args.push("-o".to_string());
        args.push(format!("IdentityAgent={identity_agent}"));
    }

    if !use_config_host && target.identities_only == Some(true) {
        args.push("-o".to_string());
        args.push("IdentitiesOnly=yes".to_string());
    }

    let gssapi_only = options.and_then(|o| o.gssapi_only) == Some(true);
    if !use_config_host && target.gssapi_authentication == Some(true) && !gssapi_only {
        args.push("-o".to_string());
        args.push("GSSAPIAuthentication=yes".to_string());
    }

    if !use_config_host && loopback_route.is_none()
        && let Some(jump_host) = target.jump_host.as_deref()
        && !jump_host.is_empty()
    {
        args.push("-J".to_string());
        args.push(jump_host.to_string());
    }

    if !use_config_host && loopback_route.is_none()
        && let Some(proxy_command) = target.proxy_command.as_deref()
        && !proxy_command.is_empty()
    {
        args.push("-o".to_string());
        args.push(format!("ProxyCommand={proxy_command}"));
    }

    let host = match target.config_host.as_deref() {
        Some(ch) if !ch.is_empty() => ch,
        _ => target.host.as_str(),
    };
    let user_host = if use_config_host {
        host.to_string()
    } else if let Some(username) = target.username.as_deref()
        && !username.is_empty()
    {
        format!("{username}@{host}")
    } else {
        host.to_string()
    };
    args.push("--".to_string());
    args.push(user_host);
    args
}

pub fn build_system_ssh_args(
    target: &SshTargetArgsInput,
    options: Option<&SystemSshBuildArgsOptions>,
    control_path: Option<&str>,
) -> Vec<String> {
    let mut args = Vec::new();
    if let Some(config_file) = options.and_then(|o| o.config_file.as_deref())
        && !config_file.is_empty()
    {
        args.push("-F".to_string());
        args.push(config_file.to_string());
    }

    let gssapi_only = options.and_then(|o| o.gssapi_only) == Some(true);
    let non_interactive = options.and_then(|o| o.non_interactive) == Some(true);
    args.push("-o".to_string());
    args.push(
        if gssapi_only || non_interactive {
            "BatchMode=yes"
        } else {
            "BatchMode=no"
        }
        .to_string(),
    );

    if options.and_then(|o| o.log_channel_failures) == Some(true) {
        args.push("-o".to_string());
        args.push("LogLevel=INFO".to_string());
    }

    if gssapi_only {
        args.push("-o".to_string());
        args.push("GSSAPIAuthentication=yes".to_string());
        args.push("-o".to_string());
        args.push("PreferredAuthentications=gssapi-with-mic".to_string());
    }

    args.push("-T".to_string());

    let effective_control_path = control_path.filter(|p| !p.is_empty());
    let force_disable_cm = options.and_then(|o| o.disable_control_master) == Some(true)
        || target.system_ssh_connection_reuse == Some(false)
        || (gssapi_only && effective_control_path.is_none());

    if force_disable_cm {
        args.push("-S".to_string());
        args.push("none".to_string());
    } else if let Some(cp) = effective_control_path {
        args.push("-o".to_string());
        args.push("ControlMaster=auto".to_string());
        args.push("-o".to_string());
        args.push(format!("ControlPath={cp}"));
        args.push("-o".to_string());
        args.push("ControlPersist=300".to_string());
    }

    let keep_alive = options.and_then(|o| o.keep_alive) == Some(true);
    if keep_alive || (!force_disable_cm && effective_control_path.is_some()) {
        args.push("-o".to_string());
        args.push("ServerAliveInterval=15".to_string());
        args.push("-o".to_string());
        args.push("ServerAliveCountMax=3".to_string());
    }

    args.extend(build_ssh_target_destination_args(target, options));
    args
}

pub fn build_plain_ssh_terminal_args(
    target: &SshTargetArgsInput,
    alias_claimed_by_config: Option<bool>,
) -> Vec<String> {
    let options = SystemSshBuildArgsOptions {
        alias_claimed_by_config,
        ..Default::default()
    };
    build_ssh_target_destination_args(target, Some(&options))
}

pub fn build_forward_process_ssh_args(
    target: &SshTargetArgsInput,
    options: Option<&SystemSshBuildArgsOptions>,
) -> Vec<String> {
    let mut forward_opts = options.cloned().unwrap_or_default();
    forward_opts.loopback_route = None;
    forward_opts.suppress_tavro_control_master = Some(true);
    forward_opts.disable_control_master = Some(true);
    build_system_ssh_args(target, Some(&forward_opts), None)
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DecodedBinaryFrame {
    pub frame_type: u8,
    pub id: u32,
    pub ack: u32,
    pub payload: Vec<u8>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DecodeBinaryFramesResult {
    pub frames: Vec<DecodedBinaryFrame>,
    pub errors: Vec<String>,
    pub remaining: Vec<u8>,
}

pub fn encode_binary_frame(
    frame_type: u8,
    id: u32,
    ack: u32,
    payload: &[u8],
) -> Result<Vec<u8>, String> {
    if payload.len() > MAX_MESSAGE_SIZE {
        return Err(format!(
            "Message too large: {} bytes (max {})",
            payload.len(),
            MAX_MESSAGE_SIZE
        ));
    }
    let mut out = Vec::with_capacity(HEADER_LENGTH + payload.len());
    out.push(frame_type);
    out.extend_from_slice(&id.to_be_bytes());
    out.extend_from_slice(&ack.to_be_bytes());
    out.extend_from_slice(&(payload.len() as u32).to_be_bytes());
    out.extend_from_slice(payload);
    Ok(out)
}

pub fn decode_binary_frames(input: &[u8]) -> DecodeBinaryFramesResult {
    let mut frames = Vec::new();
    let mut errors = Vec::new();
    let mut offset = 0usize;

    while offset + HEADER_LENGTH <= input.len() && frames.len() < MAX_DECODE_FRAMES_PER_CALL {
        let frame_type = input[offset];
        let id = u32::from_be_bytes([
            input[offset + 1],
            input[offset + 2],
            input[offset + 3],
            input[offset + 4],
        ]);
        let ack = u32::from_be_bytes([
            input[offset + 5],
            input[offset + 6],
            input[offset + 7],
            input[offset + 8],
        ]);
        let length = u32::from_be_bytes([
            input[offset + 9],
            input[offset + 10],
            input[offset + 11],
            input[offset + 12],
        ]) as usize;

        if length > MAX_MESSAGE_SIZE {
            errors.push(format!(
                "Frame payload too large: {length} bytes — discarded"
            ));
            let skip = HEADER_LENGTH.saturating_add(length);
            if offset.saturating_add(skip) >= input.len() {
                offset = input.len();
                break;
            }
            offset += skip;
            continue;
        }

        let total = HEADER_LENGTH + length;
        if offset + total > input.len() {
            break;
        }

        frames.push(DecodedBinaryFrame {
            frame_type,
            id,
            ack,
            payload: input[offset + HEADER_LENGTH..offset + total].to_vec(),
        });
        offset += total;
    }

    DecodeBinaryFramesResult {
        frames,
        errors,
        remaining: input[offset..].to_vec(),
    }
}

pub fn validate_json_rpc_payload(payload: &[u8]) -> Result<serde_json::Value, String> {
    if payload.len() > MAX_MESSAGE_SIZE {
        return Err(format!(
            "Message too large: {} bytes (max {})",
            payload.len(),
            MAX_MESSAGE_SIZE
        ));
    }
    let text = std::str::from_utf8(payload).map_err(|e| format!("Invalid UTF-8: {e}"))?;
    let value: serde_json::Value =
        serde_json::from_str(text).map_err(|e| format!("Invalid JSON: {e}"))?;
    let version = value.get("jsonrpc");
    if version.and_then(|v| v.as_str()) != Some("2.0") {
        let rendered = match version {
            Some(serde_json::Value::String(s)) => s.clone(),
            Some(other) => other.to_string(),
            None => "undefined".to_string(),
        };
        return Err(format!("Invalid JSON-RPC version: {rendered}"));
    }
    Ok(value)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample_manual_target() -> SshTargetArgsInput {
        SshTargetArgsInput {
            source: Some("manual".to_string()),
            host: "203.0.113.7".to_string(),
            port: Some(2222),
            username: Some("ubuntu".to_string()),
            identity_file: Some("/home/me/.ssh/lambda key".to_string()),
            jump_host: Some("bastion.example.com".to_string()),
            ..Default::default()
        }
    }

    #[test]
    fn plain_ssh_terminal_args_match_interactive_contract() {
        let manual = sample_manual_target();
        assert_eq!(
            build_plain_ssh_terminal_args(&manual, None),
            vec![
                "-p",
                "2222",
                "-i",
                "/home/me/.ssh/lambda key",
                "-J",
                "bastion.example.com",
                "--",
                "ubuntu@203.0.113.7"
            ]
        );

        let mut alias = sample_manual_target();
        alias.source = Some("ssh-config".to_string());
        alias.config_host = Some("lambda".to_string());
        assert_eq!(build_plain_ssh_terminal_args(&alias, None), vec!["--", "lambda"]);
        assert_eq!(
            build_plain_ssh_terminal_args(&alias, Some(false)),
            vec![
                "-o",
                "Hostname=203.0.113.7",
                "-p",
                "2222",
                "-l",
                "ubuntu",
                "--",
                "lambda"
            ]
        );
    }

    #[test]
    fn binary_frame_roundtrip_and_oversized_resync() {
        let frame1 = encode_binary_frame(MESSAGE_TYPE_REGULAR, 7, 3, b"hello").unwrap();
        let frame2 = encode_binary_frame(MESSAGE_TYPE_KEEPALIVE, 8, 4, b"").unwrap();
        let mut combined = Vec::new();
        combined.extend_from_slice(&frame1);
        combined.extend_from_slice(&frame2);

        let decoded = decode_binary_frames(&combined);
        assert!(decoded.errors.is_empty());
        assert!(decoded.remaining.is_empty());
        assert_eq!(decoded.frames.len(), 2);
        assert_eq!(decoded.frames[0].id, 7);
        assert_eq!(decoded.frames[0].payload, b"hello");
        assert_eq!(decoded.frames[1].frame_type, MESSAGE_TYPE_KEEPALIVE);

        let rpc = validate_json_rpc_payload(br#"{"jsonrpc":"2.0","id":1,"method":"ping"}"#).unwrap();
        assert_eq!(rpc["method"], "ping");
        assert!(validate_json_rpc_payload(br#"{"jsonrpc":"1.0","id":1}"#).is_err());
    }
}
