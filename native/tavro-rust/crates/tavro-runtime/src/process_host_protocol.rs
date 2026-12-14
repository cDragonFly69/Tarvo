use crate::process_host_ops::{
    LsofDirectoryOutcome, LsofSocketOutcome, ProcessHostState, PtyProcessRow, TerminalProcessRow,
    WindowsTreeKillOutcome, capture_pty_process_table, probe_lsof_directory,
    probe_lsof_unix_socket, probe_pty_foreground_group, probe_system_pty_limit,
    read_linux_session_id, read_terminal_process_rows, read_terminal_ps,
    terminate_windows_process_tree,
};
use serde::{Deserialize, Serialize};
use std::io::{self, BufRead, Read, Write};

const MAX_LINE_BYTES: usize = 8 * 1024 * 1024;

#[derive(Debug, Clone, Deserialize)]
#[serde(tag = "op", rename_all = "snake_case")]
pub enum ProcessHostRequest {
    CapturePtyProcessTable {
        root_pid: u32,
        #[serde(default)]
        timeout_ms: Option<u64>,
    },
    ReadLinuxSessionId {
        pid: u32,
    },
    ProbePtyForegroundGroup {
        root_pid: u32,
        pts_name: String,
        #[serde(default)]
        current_pid: Option<u32>,
        #[serde(default)]
        timeout_ms: Option<u64>,
    },
    ReadTerminalPs {
        args: Vec<String>,
        #[serde(default)]
        timeout_ms: Option<u64>,
    },
    ReadTerminalProcessRows {
        root_pid: u32,
        #[serde(default)]
        timeout_ms: Option<u64>,
    },
    ProbeLsofDirectory {
        directory: String,
        #[serde(default)]
        timeout_ms: Option<u64>,
    },
    ProbeLsofUnixSocket {
        socket_path: String,
        #[serde(default)]
        timeout_ms: Option<u64>,
    },
    TerminateWindowsProcessTree {
        root_pid: u32,
        #[serde(default)]
        timeout_ms: Option<u64>,
    },
    ProbeSystemPtyLimit {
        #[serde(default)]
        timeout_ms: Option<u64>,
    },
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProcessHostResponse {
    pub ok: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub raw_output: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub pty_rows: Option<Vec<PtyProcessRow>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub session_id: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub pgid: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub tty: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub terminal_rows: Option<Vec<TerminalProcessRow>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub lsof_directory: Option<LsofDirectoryOutcome>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub lsof_socket: Option<LsofSocketOutcome>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub windows_tree_kill: Option<WindowsTreeKillOutcome>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub pty_limit: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

impl ProcessHostResponse {
    fn empty_ok() -> Self {
        Self {
            ok: true,
            raw_output: None,
            pty_rows: None,
            session_id: None,
            pgid: None,
            tty: None,
            terminal_rows: None,
            lsof_directory: None,
            lsof_socket: None,
            windows_tree_kill: None,
            pty_limit: None,
            error: None,
        }
    }

    fn err(message: impl Into<String>) -> Self {
        Self {
            ok: false,
            raw_output: None,
            pty_rows: None,
            session_id: None,
            pgid: None,
            tty: None,
            terminal_rows: None,
            lsof_directory: None,
            lsof_socket: None,
            windows_tree_kill: None,
            pty_limit: None,
            error: Some(message.into()),
        }
    }
}

pub struct ProcessHostService {
    state: ProcessHostState,
}

impl ProcessHostService {
    pub fn new() -> Self {
        Self {
            state: ProcessHostState::new(),
        }
    }

    pub fn handle(&mut self, req: ProcessHostRequest) -> ProcessHostResponse {
        match req {
            ProcessHostRequest::CapturePtyProcessTable {
                root_pid,
                timeout_ms,
            } => match capture_pty_process_table(&mut self.state, root_pid, timeout_ms) {
                Ok((raw_output, rows)) => {
                    let mut resp = ProcessHostResponse::empty_ok();
                    resp.raw_output = Some(raw_output);
                    resp.pty_rows = Some(rows);
                    resp
                }
                Err(err) => ProcessHostResponse::err(err),
            },
            ProcessHostRequest::ReadLinuxSessionId { pid } => {
                let mut resp = ProcessHostResponse::empty_ok();
                resp.session_id = read_linux_session_id(pid);
                resp
            }
            ProcessHostRequest::ProbePtyForegroundGroup {
                root_pid,
                pts_name,
                current_pid,
                timeout_ms,
            } => {
                let mut resp = ProcessHostResponse::empty_ok();
                resp.pgid = probe_pty_foreground_group(
                    &mut self.state,
                    root_pid,
                    &pts_name,
                    current_pid,
                    timeout_ms,
                );
                resp
            }
            ProcessHostRequest::ReadTerminalPs { args, timeout_ms } => {
                let mut resp = ProcessHostResponse::empty_ok();
                resp.raw_output = read_terminal_ps(&args, timeout_ms);
                resp
            }
            ProcessHostRequest::ReadTerminalProcessRows {
                root_pid,
                timeout_ms,
            } => {
                let mut resp = ProcessHostResponse::empty_ok();
                if let Some((tty, rows)) = read_terminal_process_rows(root_pid, timeout_ms) {
                    resp.tty = Some(tty);
                    resp.terminal_rows = Some(rows);
                }
                resp
            }
            ProcessHostRequest::ProbeLsofDirectory {
                directory,
                timeout_ms,
            } => {
                let mut resp = ProcessHostResponse::empty_ok();
                resp.lsof_directory = Some(probe_lsof_directory(&directory, timeout_ms));
                resp
            }
            ProcessHostRequest::ProbeLsofUnixSocket {
                socket_path,
                timeout_ms,
            } => {
                let mut resp = ProcessHostResponse::empty_ok();
                resp.lsof_socket = Some(probe_lsof_unix_socket(&socket_path, timeout_ms));
                resp
            }
            ProcessHostRequest::TerminateWindowsProcessTree {
                root_pid,
                timeout_ms,
            } => match terminate_windows_process_tree(root_pid, timeout_ms) {
                Ok(outcome) => {
                    let mut resp = ProcessHostResponse::empty_ok();
                    resp.windows_tree_kill = Some(outcome);
                    resp
                }
                Err(err) => ProcessHostResponse::err(err),
            },
            ProcessHostRequest::ProbeSystemPtyLimit { timeout_ms } => {
                let mut resp = ProcessHostResponse::empty_ok();
                resp.pty_limit = probe_system_pty_limit(timeout_ms);
                resp
            }
        }
    }
}

impl Default for ProcessHostService {
    fn default() -> Self {
        Self::new()
    }
}

pub fn serve_runtime_process_host(
    mut reader: impl BufRead,
    mut writer: impl Write,
) -> io::Result<()> {
    let mut service = ProcessHostService::new();
    let mut buf = Vec::new();
    loop {
        buf.clear();
        let bytes_read = (&mut reader)
            .take((MAX_LINE_BYTES + 1) as u64)
            .read_until(b'\n', &mut buf)?;
        if bytes_read == 0 {
            break;
        }
        if bytes_read > MAX_LINE_BYTES {
            let resp = ProcessHostResponse::err("runtime-process-host request exceeds 8 MiB limit");
            serde_json::to_writer(&mut writer, &resp)?;
            writeln!(writer)?;
            writer.flush()?;
            continue;
        }
        let trimmed = String::from_utf8_lossy(&buf);
        let trimmed = trimmed.trim();
        if trimmed.is_empty() {
            continue;
        }
        let resp = match serde_json::from_str::<ProcessHostRequest>(trimmed) {
            Ok(req) => service.handle(req),
            Err(err) => {
                ProcessHostResponse::err(format!("invalid runtime-process-host request: {err}"))
            }
        };
        serde_json::to_writer(&mut writer, &resp)?;
        writeln!(writer)?;
        writer.flush()?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rejects_invalid_json_without_crashing_ndjson_loop() {
        let input = b"{not valid json}\n{\"op\":\"read_linux_session_id\",\"pid\":1}\n";
        let mut out = Vec::new();
        serve_runtime_process_host(io::Cursor::new(&input[..]), &mut out).unwrap();
        let text = String::from_utf8(out).unwrap();
        let lines: Vec<&str> = text.lines().collect();
        assert_eq!(lines.len(), 2);
        assert!(lines[0].contains("\"ok\":false"));
        assert!(lines[1].contains("\"ok\":true"));
    }
}
