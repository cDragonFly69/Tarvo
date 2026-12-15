//! Bounded NDJSON-over-stdio protocol handler for `tavro-cli remote-ssh-bridge`.
//!
//! Covers Domain 9.4: remote file browsing & SFTP namespace/budget decisions,
//! remote SSH terminal argv & relay binary frame codec, and managed-server / daemon
//! bridge serving gate & fault recovery classification.

use crate::{
    protocol::{MAX_REQUEST_BYTES, read_bounded_line, write_json_line},
    ssh_daemon_recovery::{
        HostServerStatusInput, HostServerUpdateOnConnectInput, SetupFailureCauseNode,
        TavrodManagedServing, bounded_detail, classify_remote_runtime_recovery_error,
        classify_setup_failure, evaluate_host_server_status, evaluate_managed_result_after_update,
        evaluate_unserved_managed_result,
    },
    ssh_host_keys::{decode_canonical_base64, encode_base64},
    ssh_remote_files::{
        DirectoryTransferBudgetState, SftpMarkerProbe, SftpNamespacePathMapping,
        build_posix_browse_command, build_windows_browse_script, decide_sftp_namespace_redirect,
        is_posix_command_not_found, normalize_sftp_start_path, parse_remote_browse_output,
        validate_sftp_namespace_mapping,
    },
    ssh_terminal_bridge::{
        SshTargetArgsInput, SystemSshBuildArgsOptions, build_forward_process_ssh_args,
        build_plain_ssh_terminal_args, build_ssh_target_destination_args, build_system_ssh_args,
        decode_binary_frames, encode_binary_frame, is_open_ssh_config_backed_target,
        should_disable_tavro_control_master, validate_json_rpc_payload,
    },
};
use serde::Deserialize;
use std::{
    collections::HashMap,
    io::{BufRead, Write},
};

pub const MAX_BRIDGE_SESSIONS: usize = 256;

#[derive(Debug, Deserialize)]
#[serde(tag = "op", rename_all = "snake_case")]
enum SshBridgeRequest {
    BrowseBuildPosixCommand {
        #[serde(rename = "dirPath")]
        dir_path: String,
    },
    BrowseBuildWindowsScript {
        #[serde(rename = "dirPath")]
        dir_path: String,
    },
    BrowseParseOutput {
        stdout: String,
        #[serde(default)]
        stderr: String,
        #[serde(rename = "exitCode", default)]
        exit_code: Option<i32>,
        #[serde(rename = "pathFlavor")]
        path_flavor: String,
    },
    BrowseIsPosixNotFound {
        #[serde(rename = "exitCode", default)]
        exit_code: Option<i32>,
    },
    TransferBudgetRecord {
        #[serde(default)]
        state: DirectoryTransferBudgetState,
        paths: Vec<String>,
        depth: usize,
    },
    TransferBudgetRelease {
        #[serde(default)]
        state: DirectoryTransferBudgetState,
        bytes: usize,
        entries: usize,
    },
    TransferBudgetSessionCreate {
        #[serde(rename = "sessionId")]
        session_id: String,
    },
    TransferBudgetSessionRecord {
        #[serde(rename = "sessionId")]
        session_id: String,
        paths: Vec<String>,
        depth: usize,
    },
    TransferBudgetSessionRelease {
        #[serde(rename = "sessionId")]
        session_id: String,
        bytes: usize,
        entries: usize,
    },
    TransferBudgetSessionClose {
        #[serde(rename = "sessionId")]
        session_id: String,
    },
    SftpValidateNamespaceMapping {
        #[serde(rename = "shellAbsolutePath")]
        shell_absolute_path: String,
        mapping: SftpNamespacePathMapping,
    },
    SftpNormalizeStartPath {
        #[serde(rename = "rawPath", default)]
        raw_path: Option<String>,
    },
    SftpDecideNamespaceRedirect {
        #[serde(rename = "shellAbsolutePath")]
        shell_absolute_path: String,
        #[serde(rename = "reportedStartPath", default)]
        reported_start_path: Option<String>,
        mapping: SftpNamespacePathMapping,
        #[serde(rename = "shellMarker", default)]
        shell_marker: Option<SftpMarkerProbe>,
        #[serde(rename = "candidateMarker", default)]
        candidate_marker: Option<SftpMarkerProbe>,
    },
    BuildSystemSshArgs {
        target: SshTargetArgsInput,
        #[serde(default)]
        options: Option<SystemSshBuildArgsOptions>,
        #[serde(rename = "controlPath", default)]
        control_path: Option<String>,
    },
    BuildSshDestinationArgs {
        target: SshTargetArgsInput,
        #[serde(default)]
        options: Option<SystemSshBuildArgsOptions>,
    },
    BuildPlainSshTerminalArgs {
        target: SshTargetArgsInput,
        #[serde(rename = "aliasClaimedByConfig", default)]
        alias_claimed_by_config: Option<bool>,
    },
    BuildForwardProcessSshArgs {
        target: SshTargetArgsInput,
        #[serde(default)]
        options: Option<SystemSshBuildArgsOptions>,
    },
    ShouldDisableControlMaster {
        target: SshTargetArgsInput,
        #[serde(default)]
        options: Option<SystemSshBuildArgsOptions>,
    },
    IsOpenSshConfigBackedTarget {
        target: SshTargetArgsInput,
    },
    EncodeFrame {
        #[serde(rename = "frameType")]
        frame_type: u8,
        id: u32,
        ack: u32,
        #[serde(rename = "payloadBase64")]
        payload_base64: String,
    },
    DecodeFrames {
        #[serde(rename = "bufferBase64")]
        buffer_base64: String,
    },
    ValidateJsonRpc {
        #[serde(rename = "payloadBase64")]
        payload_base64: String,
    },
    ManagedUnservedResult {
        #[serde(rename = "environmentId")]
        environment_id: String,
        serving: TavrodManagedServing,
    },
    ManagedResultAfterUpdate {
        #[serde(rename = "environmentId")]
        environment_id: String,
        serving: TavrodManagedServing,
        update: HostServerUpdateOnConnectInput,
    },
    ClassifySetupFailure {
        chain: Vec<SetupFailureCauseNode>,
        #[serde(rename = "fallbackDetail")]
        fallback_detail: String,
    },
    BoundSetupFailureDetail {
        text: String,
    },
    EvaluateHostServerStatus {
        #[serde(default)]
        status: Option<HostServerStatusInput>,
    },
    ClassifyRemoteRuntimeError {
        #[serde(default)]
        code: Option<String>,
        message: String,
    },
}

pub fn serve_remote_ssh_bridge<R: BufRead, W: Write>(
    mut reader: R,
    mut writer: W,
) -> Result<(), Box<dyn std::error::Error>> {
    let mut budget_sessions: HashMap<String, DirectoryTransferBudgetState> = HashMap::new();

    while let Some(raw) = read_bounded_line(&mut reader, MAX_REQUEST_BYTES)? {
        if raw.trim().is_empty() {
            continue;
        }
        let req: SshBridgeRequest = serde_json::from_str(&raw)
            .map_err(|e| format!("invalid remote-ssh-bridge request: {e}"))?;
        let response = handle_request(req, &mut budget_sessions)?;
        write_json_line(&mut writer, &response)?;
    }

    Ok(())
}

fn handle_request(
    req: SshBridgeRequest,
    budget_sessions: &mut HashMap<String, DirectoryTransferBudgetState>,
) -> Result<serde_json::Value, String> {
    match req {
        SshBridgeRequest::BrowseBuildPosixCommand { dir_path } => Ok(serde_json::json!({
            "ok": true,
            "command": build_posix_browse_command(&dir_path),
        })),
        SshBridgeRequest::BrowseBuildWindowsScript { dir_path } => Ok(serde_json::json!({
            "ok": true,
            "script": build_windows_browse_script(&dir_path),
        })),
        SshBridgeRequest::BrowseParseOutput {
            stdout,
            stderr,
            exit_code,
            path_flavor,
        } => {
            let parsed = parse_remote_browse_output(&stdout, &stderr, exit_code, &path_flavor);
            Ok(serde_json::json!({
                "ok": true,
                "result": parsed,
            }))
        }
        SshBridgeRequest::BrowseIsPosixNotFound { exit_code } => Ok(serde_json::json!({
            "ok": true,
            "isNotFound": is_posix_command_not_found(exit_code),
        })),
        SshBridgeRequest::TransferBudgetRecord {
            mut state,
            paths,
            depth,
        } => {
            let result = state.record(&paths, depth);
            Ok(serde_json::json!({
                "ok": true,
                "result": result,
            }))
        }
        SshBridgeRequest::TransferBudgetRelease {
            mut state,
            bytes,
            entries,
        } => {
            state.release(bytes, entries);
            Ok(serde_json::json!({
                "ok": true,
                "state": state,
            }))
        }
        SshBridgeRequest::TransferBudgetSessionCreate { session_id } => {
            if !budget_sessions.contains_key(&session_id)
                && budget_sessions.len() >= MAX_BRIDGE_SESSIONS
            {
                return Ok(serde_json::json!({
                    "ok": false,
                    "error": format!("remote-ssh-bridge session limit exceeded (max {MAX_BRIDGE_SESSIONS})"),
                }));
            }
            budget_sessions.insert(session_id.clone(), DirectoryTransferBudgetState::default());
            Ok(serde_json::json!({
                "ok": true,
                "sessionId": session_id,
            }))
        }
        SshBridgeRequest::TransferBudgetSessionRecord {
            session_id,
            paths,
            depth,
        } => {
            let Some(state) = budget_sessions.get_mut(&session_id) else {
                return Ok(serde_json::json!({
                    "ok": false,
                    "error": format!("unknown transfer budget session: {session_id}"),
                }));
            };
            let result = state.record(&paths, depth);
            Ok(serde_json::json!({
                "ok": true,
                "result": result,
            }))
        }
        SshBridgeRequest::TransferBudgetSessionRelease {
            session_id,
            bytes,
            entries,
        } => {
            let Some(state) = budget_sessions.get_mut(&session_id) else {
                return Ok(serde_json::json!({
                    "ok": false,
                    "error": format!("unknown transfer budget session: {session_id}"),
                }));
            };
            state.release(bytes, entries);
            Ok(serde_json::json!({
                "ok": true,
                "state": state,
            }))
        }
        SshBridgeRequest::TransferBudgetSessionClose { session_id } => {
            let removed = budget_sessions.remove(&session_id).is_some();
            Ok(serde_json::json!({
                "ok": true,
                "removed": removed,
            }))
        }
        SshBridgeRequest::SftpValidateNamespaceMapping {
            shell_absolute_path,
            mapping,
        } => match validate_sftp_namespace_mapping(&shell_absolute_path, &mapping) {
            Ok(()) => Ok(serde_json::json!({ "ok": true, "valid": true })),
            Err(error) => Ok(serde_json::json!({ "ok": true, "valid": false, "error": error })),
        },
        SshBridgeRequest::SftpNormalizeStartPath { raw_path } => Ok(serde_json::json!({
            "ok": true,
            "normalized": normalize_sftp_start_path(raw_path.as_deref()),
        })),
        SshBridgeRequest::SftpDecideNamespaceRedirect {
            shell_absolute_path,
            reported_start_path,
            mapping,
            shell_marker,
            candidate_marker,
        } => match decide_sftp_namespace_redirect(
            &shell_absolute_path,
            reported_start_path.as_deref(),
            &mapping,
            shell_marker.as_ref(),
            candidate_marker.as_ref(),
        ) {
            Ok(decision) => Ok(serde_json::json!({
                "ok": true,
                "valid": true,
                "decision": decision,
            })),
            Err(error) => Ok(serde_json::json!({
                "ok": true,
                "valid": false,
                "error": error,
            })),
        },
        SshBridgeRequest::BuildSystemSshArgs {
            target,
            options,
            control_path,
        } => Ok(serde_json::json!({
            "ok": true,
            "args": build_system_ssh_args(&target, options.as_ref(), control_path.as_deref()),
        })),
        SshBridgeRequest::BuildSshDestinationArgs { target, options } => Ok(serde_json::json!({
            "ok": true,
            "args": build_ssh_target_destination_args(&target, options.as_ref()),
        })),
        SshBridgeRequest::BuildPlainSshTerminalArgs {
            target,
            alias_claimed_by_config,
        } => Ok(serde_json::json!({
            "ok": true,
            "args": build_plain_ssh_terminal_args(&target, alias_claimed_by_config),
        })),
        SshBridgeRequest::BuildForwardProcessSshArgs { target, options } => Ok(serde_json::json!({
            "ok": true,
            "args": build_forward_process_ssh_args(&target, options.as_ref()),
        })),
        SshBridgeRequest::ShouldDisableControlMaster { target, options } => Ok(serde_json::json!({
            "ok": true,
            "disabled": should_disable_tavro_control_master(&target, options.as_ref()),
        })),
        SshBridgeRequest::IsOpenSshConfigBackedTarget { target } => Ok(serde_json::json!({
            "ok": true,
            "configBacked": is_open_ssh_config_backed_target(&target),
        })),
        SshBridgeRequest::EncodeFrame {
            frame_type,
            id,
            ack,
            payload_base64,
        } => {
            let payload = if payload_base64.is_empty() {
                Vec::new()
            } else {
                decode_canonical_base64(&payload_base64)
                    .ok_or_else(|| "invalid base64 payload".to_string())?
            };
            match encode_binary_frame(frame_type, id, ack, &payload) {
                Ok(frame) => Ok(serde_json::json!({
                    "ok": true,
                    "encoded": true,
                    "frameBase64": encode_base64(&frame),
                })),
                Err(error) => Ok(serde_json::json!({
                    "ok": true,
                    "encoded": false,
                    "error": error,
                })),
            }
        }
        SshBridgeRequest::DecodeFrames { buffer_base64 } => {
            let raw = if buffer_base64.is_empty() {
                Vec::new()
            } else {
                decode_canonical_base64(&buffer_base64)
                    .ok_or_else(|| "invalid base64 buffer".to_string())?
            };
            let decoded = decode_binary_frames(&raw);
            let frames: Vec<serde_json::Value> = decoded
                .frames
                .into_iter()
                .map(|f| {
                    serde_json::json!({
                        "type": f.frame_type,
                        "id": f.id,
                        "ack": f.ack,
                        "payloadBase64": encode_base64(&f.payload),
                    })
                })
                .collect();
            Ok(serde_json::json!({
                "ok": true,
                "frames": frames,
                "errors": decoded.errors,
                "remainingBase64": encode_base64(&decoded.remaining),
            }))
        }
        SshBridgeRequest::ValidateJsonRpc { payload_base64 } => {
            let payload = if payload_base64.is_empty() {
                Vec::new()
            } else {
                decode_canonical_base64(&payload_base64)
                    .ok_or_else(|| "invalid base64 payload".to_string())?
            };
            match validate_json_rpc_payload(&payload) {
                Ok(message) => Ok(serde_json::json!({
                    "ok": true,
                    "valid": true,
                    "message": message,
                })),
                Err(error) => Ok(serde_json::json!({
                    "ok": true,
                    "valid": false,
                    "error": error,
                })),
            }
        }
        SshBridgeRequest::ManagedUnservedResult {
            environment_id,
            serving,
        } => Ok(serde_json::json!({
            "ok": true,
            "result": evaluate_unserved_managed_result(&environment_id, &serving),
        })),
        SshBridgeRequest::ManagedResultAfterUpdate {
            environment_id,
            serving,
            update,
        } => Ok(serde_json::json!({
            "ok": true,
            "result": evaluate_managed_result_after_update(&environment_id, &serving, &update),
        })),
        SshBridgeRequest::ClassifySetupFailure {
            chain,
            fallback_detail,
        } => Ok(serde_json::json!({
            "ok": true,
            "failure": classify_setup_failure(&chain, &fallback_detail),
        })),
        SshBridgeRequest::BoundSetupFailureDetail { text } => Ok(serde_json::json!({
            "ok": true,
            "detail": bounded_detail(&text),
        })),
        SshBridgeRequest::EvaluateHostServerStatus { status } => Ok(serde_json::json!({
            "ok": true,
            "evaluation": evaluate_host_server_status(status.as_ref()),
        })),
        SshBridgeRequest::ClassifyRemoteRuntimeError { code, message } => Ok(serde_json::json!({
            "ok": true,
            "classification": classify_remote_runtime_recovery_error(code.as_deref(), &message),
        })),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Cursor;

    #[test]
    fn persistent_ndjson_roundtrip_covers_files_terminal_and_recovery() {
        let input = [
            r#"{"op":"browse_build_posix_command","dirPath":"~/src"}"#,
            r#"{"op":"transfer_budget_session_create","sessionId":"s1"}"#,
            r#"{"op":"transfer_budget_session_record","sessionId":"s1","paths":["/a"],"depth":1}"#,
            r#"{"op":"transfer_budget_session_close","sessionId":"s1"}"#,
            r#"{"op":"classify_remote_runtime_error","code":"runtime_rpc_queue_overloaded","message":"queue full"}"#,
        ]
        .join("\n")
            + "\n";

        let mut output = Vec::new();
        serve_remote_ssh_bridge(Cursor::new(input.as_bytes()), &mut output).unwrap();
        let text = String::from_utf8(output).unwrap();
        let lines: Vec<serde_json::Value> = text
            .lines()
            .map(|l| serde_json::from_str(l).unwrap())
            .collect();
        assert_eq!(lines.len(), 5);
        assert!(lines[0]["command"].as_str().unwrap().contains("\"$HOME\"/'src'"));
        assert_eq!(lines[2]["result"]["ok"], true);
        assert_eq!(lines[3]["removed"], true);
        assert_eq!(lines[4]["classification"]["suggestedAction"], "retry_after_drain");
    }
}
