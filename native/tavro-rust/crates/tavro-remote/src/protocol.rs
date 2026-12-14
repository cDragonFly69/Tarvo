//! Bounded JSON-over-stdio protocol handlers for `tavro-cli` `remote-*` subcommands.

use crate::{
    execution_host::{
        ExecutionHostOwnerRow, MAX_ROUTING_REPOS, canonical_execution_host_id,
        is_owned_ssh_target_id, is_runtime_owned_ssh_target_id, is_unresolved_owner_host_id,
        parse_execution_host_id, parse_routable_execution_host_id, resolve_worktree_execution_host,
    },
    ssh_command_wrap::{encode_posix_printf_records, wrap_remote_command_for_posix_shell},
    ssh_config::{
        MAX_SSH_CONFIG_BYTES, RemotePathFlavor, SshConfigAliasClaims,
        assert_safe_remote_path_segment, parse_ssh_config, parse_ssh_config_alias_claims,
        quote_sftp_batch_argument, resolve_ssh_config_home_path, ssh_config_may_claim_alias,
        to_sftp_remote_path, validate_remote_home,
    },
    ssh_host_keys::{
        HostKeyDecisionInput, KnownHostsEntry, KnownHostsQuery, decide_host_key,
        decode_canonical_base64, format_host_key_fingerprint, host_key_fingerprint_of,
        match_known_hosts, order_server_host_key_algorithms, parse_known_hosts,
        parse_known_hosts_line, read_host_key_type,
    },
    ssh_include::{SshIncludeExpandRequest, expand_ssh_config_includes},
    ssh_tokens::{IdentityFileTokenContext, expand_identity_file_tokens},
    wsl_paths::{
        MAX_PROC_MOUNTS_BYTES, fold_wsl_unc_path_case_insensitive_parts, is_wsl_share_path,
        parse_windows_drive_mount_points, parse_wsl_unc_path, remap_drive_realpath_to_unc,
        resolve_wsl_repo_worktree_base_path, unc_route_key, without_windows_drive_mount_dirs,
        wsl_unc_drive_fs_path,
    },
};
use serde::{Deserialize, Serialize};
use std::io::{self, BufRead, Write};

pub(crate) const MAX_REQUEST_BYTES: usize = 16 * 1024 * 1024;

pub(crate) fn read_bounded_line<R: BufRead>(
    reader: &mut R,
    max_bytes: usize,
) -> io::Result<Option<String>> {
    let mut buf = Vec::new();
    loop {
        let available = reader.fill_buf()?;
        if available.is_empty() {
            if buf.is_empty() {
                return Ok(None);
            }
            break;
        }
        if let Some(pos) = available.iter().position(|&b| b == b'\n') {
            if buf.len() + pos > max_bytes {
                return Err(io::Error::new(
                    io::ErrorKind::InvalidData,
                    format!("Request line exceeded {max_bytes} byte limit"),
                ));
            }
            buf.extend_from_slice(&available[..pos]);
            reader.consume(pos + 1);
            break;
        }
        if buf.len() + available.len() > max_bytes {
            return Err(io::Error::new(
                io::ErrorKind::InvalidData,
                format!("Request line exceeded {max_bytes} byte limit"),
            ));
        }
        buf.extend_from_slice(available);
        let len = available.len();
        reader.consume(len);
    }
    if buf.last() == Some(&b'\r') {
        buf.pop();
    }
    String::from_utf8(buf).map(Some).map_err(|err| {
        io::Error::new(
            io::ErrorKind::InvalidData,
            format!("Request is not valid UTF-8: {err}"),
        )
    })
}

pub(crate) fn write_json_line<W: Write, T: Serialize>(
    writer: &mut W,
    value: &T,
) -> io::Result<()> {
    serde_json::to_writer(&mut *writer, value)
        .map_err(|err| io::Error::new(io::ErrorKind::InvalidData, err))?;
    writer.write_all(b"\n")?;
    writer.flush()
}

#[derive(Debug, Deserialize)]
#[serde(tag = "op", rename_all = "snake_case")]
enum RoutingRequest {
    ParseHostId {
        value: Option<String>,
    },
    ResolveWorktreeHost {
        repos: Vec<ExecutionHostOwnerRow>,
        #[serde(rename = "worktreeRepoId")]
        worktree_repo_id: String,
        #[serde(rename = "worktreeHostId")]
        worktree_host_id: Option<String>,
    },
}

pub fn serve_remote_routing<R: BufRead, W: Write>(
    mut reader: R,
    writer: &mut W,
) -> Result<(), Box<dyn std::error::Error>> {
    while let Some(line) = read_bounded_line(&mut reader, MAX_REQUEST_BYTES)? {
        if line.trim().is_empty() {
            continue;
        }
        let req: RoutingRequest = serde_json::from_str(&line)?;
        match req {
            RoutingRequest::ParseHostId { value } => {
                let raw = value.as_deref();
                let parsed = parse_execution_host_id(raw);
                let routable = parse_routable_execution_host_id(raw).is_some();
                let canonical_id = canonical_execution_host_id(raw);
                let is_local = parsed.as_ref().is_some_and(|p| p.is_local());
                let is_remote = parsed.as_ref().is_some_and(|p| !p.is_local());
                let is_unresolved_owner = is_unresolved_owner_host_id(raw);
                let target_id = match &parsed {
                    Some(crate::execution_host::ParsedExecutionHost::Ssh { target_id, .. }) => {
                        Some(target_id.as_str())
                    }
                    _ => None,
                };
                write_json_line(
                    writer,
                    &serde_json::json!({
                        "parsed": parsed,
                        "canonicalId": canonical_id,
                        "isLocal": is_local,
                        "isRemote": is_remote,
                        "isUnresolvedOwner": is_unresolved_owner,
                        "routable": routable,
                        "isRuntimeOwnedSshTarget": is_runtime_owned_ssh_target_id(target_id),
                        "isOwnedSshTarget": is_owned_ssh_target_id(target_id),
                    }),
                )?;
            }
            RoutingRequest::ResolveWorktreeHost {
                repos,
                worktree_repo_id,
                worktree_host_id,
            } => {
                if repos.len() > MAX_ROUTING_REPOS {
                    return Err(format!(
                        "repos length {} exceeds limit {MAX_ROUTING_REPOS}",
                        repos.len()
                    )
                    .into());
                }
                let resolution = resolve_worktree_execution_host(
                    &repos,
                    &worktree_repo_id,
                    worktree_host_id.as_deref(),
                );
                write_json_line(writer, &resolution)?;
            }
        }
    }
    Ok(())
}

#[derive(Debug, Deserialize)]
#[serde(tag = "op", rename_all = "snake_case")]
enum SshConfigRequest {
    ParseConfig {
        content: String,
        #[serde(rename = "homeDir")]
        home_dir: String,
        #[serde(rename = "programData")]
        program_data: Option<String>,
        #[serde(default = "default_platform")]
        platform: String,
    },
    ParseAliasClaims {
        content: String,
    },
    MayClaimAlias {
        alias: String,
        claims: Option<SshConfigAliasClaims>,
    },
    ExpandHomePath {
        filepath: String,
        #[serde(rename = "homeDir")]
        home_dir: String,
        #[serde(rename = "programData")]
        program_data: Option<String>,
        #[serde(default = "default_platform")]
        platform: String,
    },
    ValidateRemotePath {
        kind: String,
        value: String,
        #[serde(rename = "pathFlavor", default = "default_posix_flavor")]
        path_flavor: RemotePathFlavor,
    },
}

fn default_platform() -> String {
    std::env::consts::OS.to_string()
}

fn default_posix_flavor() -> RemotePathFlavor {
    RemotePathFlavor::Posix
}

pub fn serve_remote_ssh_config<R: BufRead, W: Write>(
    mut reader: R,
    writer: &mut W,
) -> Result<(), Box<dyn std::error::Error>> {
    while let Some(line) = read_bounded_line(&mut reader, MAX_REQUEST_BYTES)? {
        if line.trim().is_empty() {
            continue;
        }
        let req: SshConfigRequest = serde_json::from_str(&line)?;
        match req {
            SshConfigRequest::ParseConfig {
                content,
                home_dir,
                program_data,
                platform,
            } => {
                if content.len() > MAX_SSH_CONFIG_BYTES {
                    return Err(format!(
                        "SSH config size {} exceeds limit {MAX_SSH_CONFIG_BYTES}",
                        content.len()
                    )
                    .into());
                }
                let hosts =
                    parse_ssh_config(&content, &home_dir, program_data.as_deref(), &platform);
                write_json_line(writer, &serde_json::json!({ "hosts": hosts }))?;
            }
            SshConfigRequest::ParseAliasClaims { content } => {
                if content.len() > MAX_SSH_CONFIG_BYTES {
                    return Err(format!(
                        "SSH config size {} exceeds limit {MAX_SSH_CONFIG_BYTES}",
                        content.len()
                    )
                    .into());
                }
                let claims = parse_ssh_config_alias_claims(&content);
                write_json_line(writer, &claims)?;
            }
            SshConfigRequest::MayClaimAlias { alias, claims } => {
                let claimed = ssh_config_may_claim_alias(&alias, claims.as_ref());
                write_json_line(writer, &serde_json::json!({ "claimed": claimed }))?;
            }
            SshConfigRequest::ExpandHomePath {
                filepath,
                home_dir,
                program_data,
                platform,
            } => {
                let resolved = resolve_ssh_config_home_path(
                    &filepath,
                    &home_dir,
                    program_data.as_deref(),
                    &platform,
                );
                write_json_line(writer, &serde_json::json!({ "resolved": resolved }))?;
            }
            SshConfigRequest::ValidateRemotePath {
                kind,
                value,
                path_flavor,
            } => match kind.as_str() {
                "segment" => match assert_safe_remote_path_segment(&value, path_flavor) {
                    Ok(()) => write_json_line(writer, &serde_json::json!({ "ok": true }))?,
                    Err(err) => write_json_line(
                        writer,
                        &serde_json::json!({ "ok": false, "error": err.to_string() }),
                    )?,
                },
                "home" => {
                    let ok = validate_remote_home(&value, path_flavor);
                    write_json_line(writer, &serde_json::json!({ "ok": ok }))?;
                }
                "sftp_path" => match to_sftp_remote_path(&value) {
                    Ok(path) => write_json_line(
                        writer,
                        &serde_json::json!({ "ok": true, "value": path }),
                    )?,
                    Err(err) => write_json_line(
                        writer,
                        &serde_json::json!({ "ok": false, "error": err.to_string() }),
                    )?,
                },
                "sftp_quote" => match quote_sftp_batch_argument(&value) {
                    Ok(quoted) => write_json_line(
                        writer,
                        &serde_json::json!({ "ok": true, "value": quoted }),
                    )?,
                    Err(err) => write_json_line(
                        writer,
                        &serde_json::json!({ "ok": false, "error": err.to_string() }),
                    )?,
                },
                other => {
                    return Err(format!("Unsupported validate_remote_path kind: {other}").into());
                }
            },
        }
    }
    Ok(())
}

#[derive(Debug, Deserialize)]
#[serde(tag = "op", rename_all = "snake_case")]
enum WslPathRequest {
    ParseUnc {
        path: String,
    },
    UncDriveFsPath {
        path: String,
        platform: String,
    },
    RemapDriveRealpath {
        #[serde(rename = "originalUncPath")]
        original_unc_path: String,
        #[serde(rename = "resolvedDrivePath")]
        resolved_drive_path: String,
    },
    IsWslShare {
        path: String,
    },
    ResolveWorktreeBase {
        #[serde(rename = "repoPath")]
        repo_path: String,
        #[serde(rename = "basePath")]
        base_path: String,
    },
    FoldUncCase {
        path: String,
    },
    UncRouteKey {
        cwd: String,
    },
    ParseDriveMounts {
        #[serde(rename = "procMounts")]
        proc_mounts: String,
    },
    FilterPathEnv {
        #[serde(rename = "pathValue")]
        path_value: String,
        mounts: Vec<String>,
    },
}

pub fn serve_remote_wsl_path<R: BufRead, W: Write>(
    mut reader: R,
    writer: &mut W,
) -> Result<(), Box<dyn std::error::Error>> {
    while let Some(line) = read_bounded_line(&mut reader, MAX_REQUEST_BYTES)? {
        if line.trim().is_empty() {
            continue;
        }
        let req: WslPathRequest = serde_json::from_str(&line)?;
        match req {
            WslPathRequest::ParseUnc { path } => {
                let info = parse_wsl_unc_path(&path);
                write_json_line(writer, &serde_json::json!({ "info": info }))?;
            }
            WslPathRequest::UncDriveFsPath { path, platform } => {
                let drive_path = wsl_unc_drive_fs_path(&path, &platform);
                write_json_line(writer, &serde_json::json!({ "drivePath": drive_path }))?;
            }
            WslPathRequest::RemapDriveRealpath {
                original_unc_path,
                resolved_drive_path,
            } => {
                let remapped =
                    remap_drive_realpath_to_unc(&original_unc_path, &resolved_drive_path);
                write_json_line(writer, &serde_json::json!({ "remappedPath": remapped }))?;
            }
            WslPathRequest::IsWslShare { path } => {
                let is_share = is_wsl_share_path(&path);
                write_json_line(writer, &serde_json::json!({ "isShare": is_share }))?;
            }
            WslPathRequest::ResolveWorktreeBase {
                repo_path,
                base_path,
            } => {
                let resolved = resolve_wsl_repo_worktree_base_path(&repo_path, &base_path);
                write_json_line(writer, &serde_json::json!({ "resolvedPath": resolved }))?;
            }
            WslPathRequest::FoldUncCase { path } => {
                let folded = fold_wsl_unc_path_case_insensitive_parts(&path);
                write_json_line(writer, &serde_json::json!({ "foldedPath": folded }))?;
            }
            WslPathRequest::UncRouteKey { cwd } => {
                let route_key = unc_route_key(&cwd);
                write_json_line(writer, &serde_json::json!({ "routeKey": route_key }))?;
            }
            WslPathRequest::ParseDriveMounts { proc_mounts } => {
                if proc_mounts.len() > MAX_PROC_MOUNTS_BYTES {
                    return Err(format!(
                        "/proc/mounts size {} exceeds limit {MAX_PROC_MOUNTS_BYTES}",
                        proc_mounts.len()
                    )
                    .into());
                }
                let mounts = parse_windows_drive_mount_points(&proc_mounts);
                write_json_line(writer, &serde_json::json!({ "mounts": mounts }))?;
            }
            WslPathRequest::FilterPathEnv { path_value, mounts } => {
                let filtered = without_windows_drive_mount_dirs(&path_value, &mounts);
                write_json_line(writer, &serde_json::json!({ "pathValue": filtered }))?;
            }
        }
    }
    Ok(())
}

fn default_true() -> bool {
    true
}

#[derive(Debug, Deserialize)]
#[serde(tag = "op", rename_all = "snake_case")]
enum SshProtocolRequest {
    ExpandIncludes(SshIncludeExpandRequest),
    ExpandIdentityFileTokens {
        value: String,
        #[serde(flatten)]
        context: IdentityFileTokenContext,
    },
    ReadHostKeyType {
        #[serde(rename = "keyBase64")]
        key_base64: String,
    },
    FormatHostKeyFingerprint {
        #[serde(rename = "sha256Base64")]
        sha256_base64: String,
    },
    HostKeyFingerprint {
        #[serde(rename = "keyBase64")]
        key_base64: String,
    },
    ParseKnownHostsLine {
        line: String,
    },
    ParseKnownHosts {
        contents: String,
    },
    MatchKnownHosts {
        entries: Vec<KnownHostsEntry>,
        query: KnownHostsQuery,
    },
    OrderServerHostKeyAlgorithms {
        entries: Vec<KnownHostsEntry>,
        host: String,
        port: u16,
        supported: Vec<String>,
        #[serde(rename = "storedKeyTypes", default)]
        stored_key_types: Vec<String>,
        #[serde(rename = "isHostKeyAlias", default)]
        is_host_key_alias: bool,
    },
    DecideHostKey {
        input: HostKeyDecisionInput,
    },
    EncodePosixPrintfRecords {
        command: String,
    },
    WrapPosixCommand {
        command: String,
        #[serde(default = "default_true")]
        compress: bool,
    },
}

pub fn serve_remote_ssh_protocol<R: BufRead, W: Write>(
    mut reader: R,
    writer: &mut W,
) -> Result<(), Box<dyn std::error::Error>> {
    while let Some(line) = read_bounded_line(&mut reader, MAX_REQUEST_BYTES)? {
        if line.trim().is_empty() {
            continue;
        }
        let req: SshProtocolRequest = serde_json::from_str(&line)?;
        match req {
            SshProtocolRequest::ExpandIncludes(include_req) => {
                let result = expand_ssh_config_includes(&include_req);
                write_json_line(writer, &result)?;
            }
            SshProtocolRequest::ExpandIdentityFileTokens { value, context } => {
                let expanded = expand_identity_file_tokens(&value, &context)?;
                write_json_line(writer, &serde_json::json!({ "expanded": expanded }))?;
            }
            SshProtocolRequest::ReadHostKeyType { key_base64 } => {
                let key_type = decode_canonical_base64(&key_base64)
                    .and_then(|bytes| read_host_key_type(&bytes));
                write_json_line(writer, &serde_json::json!({ "keyType": key_type }))?;
            }
            SshProtocolRequest::FormatHostKeyFingerprint { sha256_base64 } => {
                let fingerprint = format_host_key_fingerprint(&sha256_base64);
                write_json_line(writer, &serde_json::json!({ "fingerprint": fingerprint }))?;
            }
            SshProtocolRequest::HostKeyFingerprint { key_base64 } => {
                let key_bytes = decode_canonical_base64(&key_base64)
                    .ok_or("Invalid canonical base64 host key")?;
                let fingerprint = host_key_fingerprint_of(&key_bytes);
                write_json_line(writer, &serde_json::json!({ "fingerprint": fingerprint }))?;
            }
            SshProtocolRequest::ParseKnownHostsLine { line } => {
                let entry = parse_known_hosts_line(&line);
                write_json_line(writer, &serde_json::json!({ "entry": entry }))?;
            }
            SshProtocolRequest::ParseKnownHosts { contents } => {
                let entries = parse_known_hosts(&contents)?;
                write_json_line(writer, &serde_json::json!({ "entries": entries }))?;
            }
            SshProtocolRequest::MatchKnownHosts { entries, query } => {
                let outcome = match_known_hosts(&entries, &query);
                write_json_line(writer, &serde_json::json!({ "outcome": outcome }))?;
            }
            SshProtocolRequest::OrderServerHostKeyAlgorithms {
                entries,
                host,
                port,
                supported,
                stored_key_types,
                is_host_key_alias,
            } => {
                let ordered = order_server_host_key_algorithms(
                    &entries,
                    &host,
                    port,
                    &supported,
                    &stored_key_types,
                    is_host_key_alias,
                );
                write_json_line(writer, &serde_json::json!({ "ordered": ordered }))?;
            }
            SshProtocolRequest::DecideHostKey { input } => {
                let decision = decide_host_key(&input);
                write_json_line(writer, &decision)?;
            }
            SshProtocolRequest::EncodePosixPrintfRecords { command } => {
                let records = encode_posix_printf_records(&command);
                write_json_line(writer, &serde_json::json!({ "records": records }))?;
            }
            SshProtocolRequest::WrapPosixCommand { command, compress } => {
                let wrapped = wrap_remote_command_for_posix_shell(&command, compress)?;
                write_json_line(writer, &serde_json::json!({ "wrapped": wrapped }))?;
            }
        }
    }
    Ok(())
}
