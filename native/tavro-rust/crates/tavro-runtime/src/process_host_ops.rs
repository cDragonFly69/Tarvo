use crate::output_sink::{BoundedOutputSink, OutputCapture};
use crate::process_table::parse_linux_proc_stat_session_id;
#[cfg(unix)]
use crate::process_tree::{is_posix_process_group_quiet, process_group_exists, send_posix_signal_group};
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::io::Read;
use std::path::Path;
use std::process::{Command, Stdio};
use std::time::{Duration, Instant};

const DEFAULT_PS_TIMEOUT_MS: u64 = 3_000;
const DEFAULT_PTY_TABLE_TIMEOUT_MS: u64 = 1_000;
const DEFAULT_FOREGROUND_GROUP_TIMEOUT_MS: u64 = 125;
const DEFAULT_LSOF_TIMEOUT_MS: u64 = 5_000;
#[cfg(windows)]
const DEFAULT_TASKKILL_TIMEOUT_MS: u64 = 5_000;
const DEFAULT_SYSCTL_TIMEOUT_MS: u64 = 1_000;

const MAX_PS_OUTPUT_BYTES: usize = 256 * 1024;
const MAX_PTY_TABLE_BYTES: usize = 1024 * 1024;
const MAX_LSOF_DIR_BYTES: usize = 8 * 1024;
const MAX_LSOF_SOCKET_BYTES: usize = 1024 * 1024;
const MAX_SYSCTL_BYTES: usize = 1024;
#[cfg(target_os = "linux")]
const MAX_PROC_FILE_BYTES: usize = 1024 * 1024;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum PsDialect {
    Selected,
    All,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PtyProcessRow {
    pub pid: u32,
    pub pgid: u32,
    pub tty: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub state: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TerminalProcessRow {
    pub pid: u32,
    pub ppid: u32,
    pub pgid: u32,
    pub tpgid: i64,
    pub stat: String,
    pub command: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LsofDirectoryOutcome {
    pub unused: bool,
    pub unavailable: bool,
    pub pids: Vec<u32>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum LsofSocketStatus {
    Lsof,
    Unavailable,
    CleanupUnconfirmed,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LsofSocketOutcome {
    pub status: LsofSocketStatus,
    pub pids: Vec<u32>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WindowsTreeKillOutcome {
    pub terminated: bool,
    pub exit_code: Option<i32>,
    pub timed_out: bool,
}

#[derive(Debug, Clone)]
pub struct BoundedCommandOutcome {
    pub code: Option<i32>,
    pub stdout: String,
    pub stderr: String,
    pub timed_out: bool,
    pub output_truncated: bool,
}

#[derive(Debug, Clone)]
pub struct ProcessHostState {
    pub ps_dialect: Option<PsDialect>,
    pub own_foreground_row: Option<(u32, String)>,
}

impl ProcessHostState {
    pub fn new() -> Self {
        Self {
            ps_dialect: None,
            own_foreground_row: None,
        }
    }
}

impl Default for ProcessHostState {
    fn default() -> Self {
        Self::new()
    }
}

fn read_stream_bounded<R: Read + Send + 'static>(
    mut stream: R,
    max_bytes: usize,
) -> std::thread::JoinHandle<BoundedOutputSink> {
    std::thread::spawn(move || {
        let mut sink = BoundedOutputSink::new(max_bytes, OutputCapture::Head);
        let mut buf = [0u8; 8192];
        loop {
            match stream.read(&mut buf) {
                Ok(0) => break,
                Ok(n) => {
                    sink.write(&buf[..n]);
                    if sink.truncated() {
                        break;
                    }
                }
                Err(_) => break,
            }
        }
        sink
    })
}

pub fn run_command_bounded(
    program: &str,
    args: &[&str],
    env_c_locale: bool,
    timeout_ms: u64,
    max_output_bytes: usize,
) -> Result<BoundedCommandOutcome, String> {
    let mut cmd = Command::new(program);
    cmd.args(args)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    if env_c_locale {
        cmd.env("LANG", "C").env("LC_ALL", "C");
    }
    #[cfg(unix)]
    {
        use std::os::unix::process::CommandExt;
        cmd.process_group(0);
    }
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }

    let mut child = cmd
        .spawn()
        .map_err(|err| format!("failed to spawn {program}: {err}"))?;
    let child_pid = child.id();
    let stdout = child
        .stdout
        .take()
        .ok_or_else(|| format!("missing stdout for {program}"))?;
    let stderr = child
        .stderr
        .take()
        .ok_or_else(|| format!("missing stderr for {program}"))?;

    let stdout_handle = read_stream_bounded(stdout, max_output_bytes);
    let stderr_handle = read_stream_bounded(stderr, max_output_bytes);

    let deadline = Instant::now() + Duration::from_millis(timeout_ms.max(20));
    let mut timed_out = false;
    let status = loop {
        match child.try_wait() {
            Ok(Some(status)) => break Some(status),
            Ok(None) => {
                if Instant::now() >= deadline {
                    timed_out = true;
                    #[cfg(unix)]
                    {
                        send_posix_signal_group(child_pid, libc::SIGKILL);
                    }
                    let _ = child.kill();
                    let _ = child_pid;
                    break child.wait().ok();
                }
                std::thread::sleep(Duration::from_millis(5));
            }
            Err(_) => break child.wait().ok(),
        }
    };

    let stdout_sink = stdout_handle
        .join()
        .map_err(|_| format!("{program} stdout reader panicked"))?;
    let stderr_sink = stderr_handle
        .join()
        .map_err(|_| format!("{program} stderr reader panicked"))?;

    Ok(BoundedCommandOutcome {
        code: status.and_then(|s| s.code()),
        stdout: stdout_sink.to_string_lossy(),
        stderr: stderr_sink.to_string_lossy(),
        timed_out,
        output_truncated: stdout_sink.truncated() || stderr_sink.truncated(),
    })
}

pub fn normalize_tty(value: &str) -> Option<String> {
    let trimmed = value.trim();
    let stripped = trimmed.strip_prefix("/dev/").unwrap_or(trimmed);
    if stripped.is_empty()
        || stripped == "?"
        || stripped == "??"
        || stripped == "-"
        || stripped == "console"
    {
        return None;
    }
    if stripped
        .bytes()
        .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'/' || b == b'-')
    {
        Some(stripped.to_string())
    } else {
        None
    }
}

pub fn has_controlling_tty(tty: &str) -> bool {
    let trimmed = tty.trim();
    !trimmed.is_empty() && trimmed != "?" && trimmed != "??" && trimmed != "-"
}

pub fn parse_pty_process_rows(output: &str) -> Vec<PtyProcessRow> {
    let mut rows = Vec::new();
    for line in output.lines() {
        let mut parts = line.split_whitespace();
        let (Some(pid_s), Some(pgid_s), Some(tty_s)) = (parts.next(), parts.next(), parts.next())
        else {
            continue;
        };
        let (Ok(pid), Ok(pgid)) = (pid_s.parse::<u32>(), pgid_s.parse::<u32>()) else {
            continue;
        };
        if pid > 0 && pgid > 1 {
            rows.push(PtyProcessRow {
                pid,
                pgid,
                tty: tty_s.to_string(),
                state: parts.next().map(ToString::to_string),
            });
        }
    }
    rows
}

fn is_unsupported_ps_selection(outcome: &BoundedCommandOutcome, option: char) -> bool {
    if outcome.code.is_none()
        || outcome.code == Some(0)
        || outcome.timed_out
        || outcome.output_truncated
    {
        return false;
    }
    for line in outcome.stderr.lines() {
        let trimmed = line.trim();
        if let Some(rest) = trimmed.strip_prefix("ps: ")
            && (rest.starts_with("invalid option")
                || rest.starts_with("illegal option")
                || rest.starts_with("unrecognized option"))
            && rest.contains(option)
        {
            return true;
        }
    }
    false
}

pub fn capture_pty_process_table(
    state: &mut ProcessHostState,
    root_pid: u32,
    timeout_ms: Option<u64>,
) -> Result<(String, Vec<PtyProcessRow>), String> {
    #[cfg(not(unix))]
    {
        let _ = (state, root_pid, timeout_ms);
        return Err("PTY process table is unavailable on this platform".to_string());
    }
    #[cfg(unix)]
    {
        let timeout = timeout_ms.unwrap_or(DEFAULT_PTY_TABLE_TIMEOUT_MS);
        let root_pid_str = root_pid.to_string();

        if state.ps_dialect != Some(PsDialect::All) {
            let root_out = run_command_bounded(
                "ps",
                &["-p", &root_pid_str, "-o", "pid=,pgid=,tty=,stat="],
                true,
                timeout,
                MAX_PTY_TABLE_BYTES,
            )?;
            if is_unsupported_ps_selection(&root_out, 'p') {
                state.ps_dialect = Some(PsDialect::All);
            } else if root_out.code != Some(0) || root_out.timed_out || root_out.output_truncated {
                return Err("PTY process table is unavailable".to_string());
            } else {
                let root_rows = parse_pty_process_rows(&root_out.stdout);
                if let Some(root_row) = root_rows.iter().find(|r| r.pid == root_pid) {
                    if !has_controlling_tty(&root_row.tty) {
                        return Ok((root_out.stdout, root_rows));
                    }
                    let tty_out = run_command_bounded(
                        "ps",
                        &["-t", &root_row.tty, "-o", "pid=,pgid=,tty=,stat="],
                        true,
                        timeout,
                        MAX_PTY_TABLE_BYTES,
                    )?;
                    if is_unsupported_ps_selection(&tty_out, 't') {
                        state.ps_dialect = Some(PsDialect::All);
                    } else if tty_out.code != Some(0)
                        || tty_out.timed_out
                        || tty_out.output_truncated
                    {
                        return Err("PTY process table is unavailable".to_string());
                    } else {
                        state.ps_dialect.get_or_insert(PsDialect::Selected);
                        let combined = format!("{}\n{}", root_out.stdout, tty_out.stdout);
                        let rows = parse_pty_process_rows(&combined);
                        return Ok((combined, rows));
                    }
                } else {
                    return Ok((root_out.stdout, root_rows));
                }
            }
        }

        let all_out = run_command_bounded(
            "ps",
            &[
                "-e",
                "-o",
                "pid=PROCESS_ID,pgid=PROCESS_GID,tty=TERMINAL_DEVICE_NUMBER,stat=PROCESS_STATE",
            ],
            true,
            timeout,
            MAX_PTY_TABLE_BYTES,
        )?;
        if all_out.code != Some(0) || all_out.timed_out || all_out.output_truncated {
            return Err("PTY process table is unavailable".to_string());
        }
        let rows = parse_pty_process_rows(&all_out.stdout);
        Ok((all_out.stdout, rows))
    }
}

pub fn read_linux_session_id(pid: u32) -> Option<u32> {
    let path = format!("/proc/{pid}/stat");
    let content = std::fs::read_to_string(path).ok()?;
    parse_linux_proc_stat_session_id(&content)
}

pub fn parse_foreground_group_rows(output: &str) -> Vec<(u32, i64, String)> {
    let mut rows = Vec::new();
    for line in output.lines() {
        let mut parts = line.split_whitespace();
        let (Some(pid_s), Some(tpgid_s), Some(tty_s)) = (parts.next(), parts.next(), parts.next())
        else {
            continue;
        };
        let (Ok(pid), Ok(tpgid)) = (pid_s.parse::<u32>(), tpgid_s.parse::<i64>()) else {
            continue;
        };
        if pid > 0 {
            rows.push((pid, tpgid, tty_s.to_string()));
        }
    }
    rows
}

pub fn get_posix_pty_foreground_group(
    output: &str,
    root_pid: u32,
    pts_name: &str,
    current_pid: u32,
) -> Option<u32> {
    let rows = parse_foreground_group_rows(output);
    let root = rows.iter().find(|(pid, _, _)| *pid == root_pid)?;
    if !has_controlling_tty(&root.2) {
        return None;
    }
    let root_tty = normalize_tty(&root.2)?;
    let target_tty = normalize_tty(pts_name)?;
    if root_tty != target_tty {
        return None;
    }
    if rows
        .iter()
        .any(|(pid, _, tty)| *pid == current_pid && tty == &root.2)
    {
        return None;
    }
    if root.1 > 1 {
        u32::try_from(root.1).ok()
    } else {
        None
    }
}

pub fn probe_pty_foreground_group(
    state: &mut ProcessHostState,
    root_pid: u32,
    pts_name: &str,
    current_pid: Option<u32>,
    timeout_ms: Option<u64>,
) -> Option<u32> {
    #[cfg(not(unix))]
    {
        let _ = (state, root_pid, pts_name, current_pid, timeout_ms);
        return None;
    }
    #[cfg(unix)]
    {
        let timeout = timeout_ms.unwrap_or(DEFAULT_FOREGROUND_GROUP_TIMEOUT_MS);
        let current = current_pid.unwrap_or_else(std::process::id);
        let root_pid_str = root_pid.to_string();
        let root_res = run_command_bounded(
            "ps",
            &["-p", &root_pid_str, "-o", "pid=,tpgid=,tty="],
            true,
            timeout,
            64 * 1024,
        )
        .ok()?;
        if root_res.code != Some(0) || root_res.timed_out || root_res.output_truncated {
            return None;
        }
        let own_row = match &state.own_foreground_row {
            Some((cached_pid, row)) if *cached_pid == current => row.clone(),
            _ => {
                let current_str = current.to_string();
                let own_res = run_command_bounded(
                    "ps",
                    &["-p", &current_str, "-o", "pid=,tpgid=,tty="],
                    true,
                    timeout,
                    64 * 1024,
                )
                .ok()?;
                if own_res.code != Some(0) || own_res.timed_out || own_res.output_truncated {
                    return None;
                }
                state.own_foreground_row = Some((current, own_res.stdout.clone()));
                own_res.stdout
            }
        };
        let combined = format!("{}\n{}", root_res.stdout, own_row);
        get_posix_pty_foreground_group(&combined, root_pid, pts_name, current)
    }
}

pub fn parse_shell_foreground_rows(output: &str, strict: bool) -> Option<Vec<TerminalProcessRow>> {
    let mut rows = Vec::new();
    for raw_line in output.lines() {
        let trimmed = raw_line.trim();
        if trimmed.is_empty() {
            continue;
        }
        let mut parts = trimmed.split_whitespace();
        let (Some(pid_s), Some(ppid_s), Some(pgid_s), Some(tpgid_s), Some(stat_s)) = (
            parts.next(),
            parts.next(),
            parts.next(),
            parts.next(),
            parts.next(),
        ) else {
            if strict {
                return None;
            }
            continue;
        };
        let (Ok(pid), Ok(ppid), Ok(pgid), Ok(tpgid)) = (
            pid_s.parse::<u32>(),
            ppid_s.parse::<u32>(),
            pgid_s.parse::<u32>(),
            tpgid_s.parse::<i64>(),
        ) else {
            if strict {
                return None;
            }
            continue;
        };
        if pid == 0 || tpgid < -1 {
            if strict {
                return None;
            }
            continue;
        }
        let command = parts.collect::<Vec<_>>().join(" ");
        if !strict && command.is_empty() {
            continue;
        }
        rows.push(TerminalProcessRow {
            pid,
            ppid,
            pgid,
            tpgid,
            stat: stat_s.to_string(),
            command,
        });
    }
    if rows.is_empty() {
        None
    } else {
        Some(rows)
    }
}

fn parse_terminal_session_rows(stdout: &str, anchor_pid: u32) -> Option<Vec<TerminalProcessRow>> {
    let mut sid_by_pid = HashMap::new();
    let mut body_lines = Vec::new();
    for line in stdout.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }
        let mut parts = trimmed.splitn(3, char::is_whitespace);
        if let (Some(sid_s), Some(pid_s), Some(rest)) = (parts.next(), parts.next(), parts.next())
            && let (Ok(sid), Ok(pid)) = (sid_s.parse::<u32>(), pid_s.parse::<u32>())
        {
            sid_by_pid.insert(pid, sid);
            body_lines.push(format!("{pid} {}", rest.trim_start()));
            continue;
        }
        body_lines.push(trimmed.to_string());
    }
    let body = body_lines.join("\n");
    let rows = parse_shell_foreground_rows(&body, true)?;
    if let Some(&anchor_sid) = sid_by_pid.get(&anchor_pid) {
        Some(
            rows.into_iter()
                .filter(|row| sid_by_pid.get(&row.pid) == Some(&anchor_sid))
                .collect(),
        )
    } else {
        Some(rows)
    }
}

pub fn read_terminal_ps(args: &[String], timeout_ms: Option<u64>) -> Option<String> {
    #[cfg(not(unix))]
    {
        let _ = (args, timeout_ms);
        return None;
    }
    #[cfg(unix)]
    {
        let timeout = timeout_ms.unwrap_or(DEFAULT_PS_TIMEOUT_MS);
        let arg_refs: Vec<&str> = args.iter().map(String::as_str).collect();
        let outcome = run_command_bounded("ps", &arg_refs, true, timeout, MAX_PS_OUTPUT_BYTES).ok()?;
        if outcome.code == Some(0) && !outcome.timed_out && !outcome.output_truncated {
            Some(outcome.stdout)
        } else {
            None
        }
    }
}

pub fn read_terminal_process_rows(
    root_pid: u32,
    timeout_ms: Option<u64>,
) -> Option<(String, Vec<TerminalProcessRow>)> {
    #[cfg(not(unix))]
    {
        let _ = (root_pid, timeout_ms);
        return None;
    }
    #[cfg(unix)]
    {
        let total_timeout = timeout_ms.unwrap_or(DEFAULT_PS_TIMEOUT_MS);
        let deadline = Instant::now() + Duration::from_millis(total_timeout);
        let root_str = root_pid.to_string();

        let rem1 = deadline.saturating_duration_since(Instant::now()).as_millis() as u64;
        if rem1 == 0 {
            return None;
        }
        let tty_out = read_terminal_ps(
            &["-o".to_string(), "tty=".to_string(), "-p".to_string(), root_str.clone()],
            Some(rem1),
        )?;
        let tty = normalize_tty(&tty_out)?;

        let rem2 = deadline.saturating_duration_since(Instant::now()).as_millis() as u64;
        if rem2 == 0 {
            return None;
        }
        let with_sid = cfg!(target_os = "linux");
        let columns = if with_sid {
            "sid=,pid=,ppid=,pgid=,tpgid=,stat=,command="
        } else {
            "pid=,ppid=,pgid=,tpgid=,stat=,command="
        };
        let rows_out = read_terminal_ps(
            &[
                "-ww".to_string(),
                "-o".to_string(),
                columns.to_string(),
                "-t".to_string(),
                tty.clone(),
            ],
            Some(rem2),
        )?;
        let rows = if with_sid {
            parse_terminal_session_rows(&rows_out, root_pid)?
        } else {
            parse_shell_foreground_rows(&rows_out, true)?
        };
        if !rows.iter().any(|r| r.pid == root_pid) {
            return None;
        }
        let rem3 = deadline.saturating_duration_since(Instant::now()).as_millis() as u64;
        if rem3 == 0 {
            return None;
        }
        let verify_tty_out = read_terminal_ps(
            &["-o".to_string(), "tty=".to_string(), "-p".to_string(), root_str],
            Some(rem3),
        )?;
        if normalize_tty(&verify_tty_out).as_deref() == Some(tty.as_str()) {
            Some((tty, rows))
        } else {
            None
        }
    }
}

pub fn probe_lsof_directory(directory: &str, timeout_ms: Option<u64>) -> LsofDirectoryOutcome {
    #[cfg(not(unix))]
    {
        let _ = (directory, timeout_ms);
        return LsofDirectoryOutcome {
            unused: false,
            unavailable: true,
            pids: Vec::new(),
        };
    }
    #[cfg(unix)]
    {
        let timeout = timeout_ms.unwrap_or(DEFAULT_LSOF_TIMEOUT_MS);
        let program = if Path::new("/usr/sbin/lsof").exists() {
            "/usr/sbin/lsof"
        } else {
            "lsof"
        };
        let Ok(outcome) =
            run_command_bounded(program, &["-F", "p", "+D", directory], true, timeout, MAX_LSOF_DIR_BYTES)
        else {
            return LsofDirectoryOutcome {
                unused: false,
                unavailable: true,
                pids: Vec::new(),
            };
        };

        let mut pids = Vec::new();
        let mut seen = HashSet::new();
        for line in outcome.stdout.lines() {
            if let Some(pid_str) = line.strip_prefix('p')
                && let Ok(pid) = pid_str.trim().parse::<u32>()
                && pid > 0
                && seen.insert(pid)
            {
                pids.push(pid);
            }
        }

        let unused = outcome.stdout.trim().is_empty()
            && outcome.stderr.trim().is_empty()
            && outcome.code == Some(1)
            && !outcome.timed_out
            && !outcome.output_truncated;
        let unavailable = outcome.timed_out
            || outcome.output_truncated
            || !outcome.stderr.trim().is_empty()
            || !matches!(outcome.code, Some(0) | Some(1));

        LsofDirectoryOutcome {
            unused,
            unavailable,
            pids,
        }
    }
}

pub fn linux_proc_net_unix_has_path(proc_net_unix: &str, target: &str) -> bool {
    for line in proc_net_unix.lines() {
        let mut fields = line.split_whitespace();
        let mut count = 0usize;
        for _ in 0..7 {
            if fields.next().is_some() {
                count += 1;
            }
        }
        if count < 7 {
            continue;
        }
        // The path is the remainder after the 7 fixed columns and may contain spaces.
        if let Some(inode_pos) = line
            .split_whitespace()
            .nth(6)
            .and_then(|tok| line.find(tok).map(|idx| idx + tok.len()))
        {
            let rest = line[inode_pos..].trim_start();
            if rest == target {
                return true;
            }
        }
    }
    false
}

pub fn probe_lsof_unix_socket(socket_path: &str, timeout_ms: Option<u64>) -> LsofSocketOutcome {
    #[cfg(not(unix))]
    {
        let _ = (socket_path, timeout_ms);
        return LsofSocketOutcome {
            status: LsofSocketStatus::Unavailable,
            pids: Vec::new(),
        };
    }
    #[cfg(unix)]
    {
        let timeout = timeout_ms.unwrap_or(DEFAULT_LSOF_TIMEOUT_MS);
        let program = if Path::new("/usr/sbin/lsof").exists() {
            "/usr/sbin/lsof"
        } else {
            "lsof"
        };
        let mut cmd = Command::new(program);
        cmd.args(["-t", "-a", "-U", socket_path])
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());
        {
            use std::os::unix::process::CommandExt;
            cmd.process_group(0);
        }
        let Ok(mut child) = cmd.spawn() else {
            return LsofSocketOutcome {
                status: LsofSocketStatus::Unavailable,
                pids: Vec::new(),
            };
        };
        let child_pid = child.id();
        let (Some(stdout), Some(stderr)) = (child.stdout.take(), child.stderr.take()) else {
            send_posix_signal_group(child_pid, libc::SIGKILL);
            let _ = child.kill();
            let _ = child.wait();
            return LsofSocketOutcome {
                status: LsofSocketStatus::Unavailable,
                pids: Vec::new(),
            };
        };
        let stdout_handle = read_stream_bounded(stdout, MAX_LSOF_SOCKET_BYTES);
        let stderr_handle = read_stream_bounded(stderr, MAX_LSOF_SOCKET_BYTES);

        let deadline = Instant::now() + Duration::from_millis(timeout.max(50));
        let mut timed_out = false;
        let status = loop {
            match child.try_wait() {
                Ok(Some(s)) => break Some(s),
                Ok(None) => {
                    if Instant::now() >= deadline {
                        timed_out = true;
                        send_posix_signal_group(child_pid, libc::SIGKILL);
                        let _ = child.kill();
                        break child.wait().ok();
                    }
                    std::thread::sleep(Duration::from_millis(10));
                }
                Err(_) => break child.wait().ok(),
            }
        };

        let cleanup_deadline = Instant::now() + Duration::from_millis(1_500);
        let mut group_quiet = !process_group_exists(child_pid);
        while !group_quiet && Instant::now() < cleanup_deadline {
            if is_posix_process_group_quiet(child_pid, 500) {
                group_quiet = true;
                break;
            }
            std::thread::sleep(Duration::from_millis(25));
        }

        let (Ok(stdout_sink), Ok(stderr_sink)) = (stdout_handle.join(), stderr_handle.join()) else {
            return LsofSocketOutcome {
                status: LsofSocketStatus::Unavailable,
                pids: Vec::new(),
            };
        };

        let mut pids = Vec::new();
        let mut unavailable = timed_out
            || stdout_sink.truncated()
            || stderr_sink.truncated()
            || !stderr_sink.to_string_lossy().trim().is_empty()
            || !matches!(status.and_then(|s| s.code()), Some(0) | Some(1));

        let stdout_text = stdout_sink.to_string_lossy();
        for line in stdout_text.lines() {
            let trimmed = line.trim();
            if trimmed.is_empty() {
                continue;
            }
            match trimmed.parse::<u32>() {
                Ok(pid) if pid > 0 => pids.push(pid),
                _ => unavailable = true,
            }
        }

        if !unavailable
            && pids.is_empty()
            && let Ok(proc_net) = std::fs::read_to_string("/proc/net/unix")
            && linux_proc_net_unix_has_path(&proc_net, socket_path)
        {
            unavailable = true;
        }

        let final_status = if !group_quiet {
            LsofSocketStatus::CleanupUnconfirmed
        } else if unavailable {
            LsofSocketStatus::Unavailable
        } else {
            LsofSocketStatus::Lsof
        };

        LsofSocketOutcome {
            status: final_status,
            pids,
        }
    }
}

pub fn terminate_windows_process_tree(
    root_pid: u32,
    timeout_ms: Option<u64>,
) -> Result<WindowsTreeKillOutcome, String> {
    if root_pid == 0 {
        return Ok(WindowsTreeKillOutcome {
            terminated: false,
            exit_code: None,
            timed_out: false,
        });
    }
    #[cfg(not(windows))]
    {
        let _ = (root_pid, timeout_ms);
        Err("Windows taskkill is unavailable on this platform".to_string())
    }
    #[cfg(windows)]
    {
        let timeout = timeout_ms.unwrap_or(DEFAULT_TASKKILL_TIMEOUT_MS);
        let system_root = std::env::var("SystemRoot")
            .or_else(|_| std::env::var("WINDIR"))
            .unwrap_or_else(|_| "C:\\Windows".to_string());
        let taskkill_path = Path::new(&system_root)
            .join("System32")
            .join("taskkill.exe");
        let program = taskkill_path.to_string_lossy().to_string();
        let pid_str = root_pid.to_string();
        let outcome = run_command_bounded(
            &program,
            &["/pid", &pid_str, "/T", "/F"],
            false,
            timeout,
            8 * 1024,
        )?;
        Ok(WindowsTreeKillOutcome {
            terminated: outcome.code == Some(0) && !outcome.timed_out,
            exit_code: outcome.code,
            timed_out: outcome.timed_out,
        })
    }
}

pub fn parse_positive_integer(raw: &str) -> Option<u32> {
    let text = raw.trim();
    if text.is_empty() || !text.bytes().all(|b| b.is_ascii_digit()) {
        return None;
    }
    text.parse::<u32>().ok().filter(|&v| v > 0)
}

pub fn parse_linux_pty_limit(global_raw: &str, mounts: &str) -> Option<u32> {
    let global = parse_positive_integer(global_raw)?;
    let instance = mounts.lines().find(|line| {
        let mut fields = line.split_whitespace();
        matches!((fields.nth(1), fields.next()), (Some("/dev/pts"), Some("devpts")))
    });
    let maximum = instance.and_then(|line| {
        line.split_whitespace()
            .nth(3)
            .and_then(|opts| opts.split(',').find(|part| part.starts_with("max=")))
    });
    match maximum {
        Some(opt) => {
            let local = parse_positive_integer(&opt[4..])?;
            Some(global.min(local))
        }
        None => Some(global),
    }
}

pub fn probe_system_pty_limit(timeout_ms: Option<u64>) -> Option<u32> {
    #[cfg(target_os = "macos")]
    {
        let timeout = timeout_ms.unwrap_or(DEFAULT_SYSCTL_TIMEOUT_MS);
        let outcome = run_command_bounded(
            "/usr/sbin/sysctl",
            &["-n", "kern.tty.ptmx_max"],
            true,
            timeout,
            MAX_SYSCTL_BYTES,
        )
        .ok()?;
        if outcome.code == Some(0) && !outcome.timed_out && !outcome.output_truncated {
            parse_positive_integer(&outcome.stdout)
        } else {
            None
        }
    }
    #[cfg(target_os = "linux")]
    {
        let _ = timeout_ms;
        let global = read_bounded_proc_file("/proc/sys/kernel/pty/max", MAX_SYSCTL_BYTES)?;
        let mounts = read_bounded_proc_file("/proc/self/mounts", MAX_PROC_FILE_BYTES)?;
        parse_linux_pty_limit(&global, &mounts)
    }
    #[cfg(not(any(target_os = "macos", target_os = "linux")))]
    {
        let _ = timeout_ms;
        None
    }
}

#[cfg(target_os = "linux")]
fn read_bounded_proc_file(path: &str, max_bytes: usize) -> Option<String> {
    let file = std::fs::File::open(path).ok()?;
    let mut limited = file.take((max_bytes + 1) as u64);
    let mut buf = Vec::new();
    limited.read_to_end(&mut buf).ok()?;
    if buf.len() > max_bytes {
        return None;
    }
    String::from_utf8(buf).ok()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_pty_process_rows_and_ignores_kernel_pgids() {
        let output = "  123   123 ttys001 Ss+\n  456     1 ??      Ss\n  789   789 /dev/pts/2 R+\n";
        let rows = parse_pty_process_rows(output);
        assert_eq!(rows.len(), 2);
        assert_eq!(rows[0].pid, 123);
        assert_eq!(rows[0].tty, "ttys001");
        assert_eq!(rows[1].pid, 789);
        assert_eq!(rows[1].tty, "/dev/pts/2");
    }

    #[test]
    fn resolves_foreground_group_with_tty_pinning_and_own_pid_guard() {
        let output = "100 200 ttys003\n500 500 ttys004\n";
        assert_eq!(
            get_posix_pty_foreground_group(output, 100, "/dev/ttys003", 500),
            Some(200)
        );
        assert_eq!(
            get_posix_pty_foreground_group(output, 100, "/dev/ttys009", 500),
            None
        );
        let shared = "100 200 ttys003\n500 500 ttys003\n";
        assert_eq!(
            get_posix_pty_foreground_group(shared, 100, "/dev/ttys003", 500),
            None
        );
    }

    #[test]
    fn parses_linux_pty_limit_with_namespace_mount() {
        assert_eq!(
            parse_linux_pty_limit("4096\n", "devpts /dev/pts devpts rw,nosuid,max=1024 0 0\n"),
            Some(1024)
        );
        assert_eq!(
            parse_linux_pty_limit("4096\n", "devpts /dev/pts devpts rw,nosuid 0 0\n"),
            Some(4096)
        );
        assert_eq!(
            parse_linux_pty_limit("4096\n", "devpts /dev/pts devpts rw,max=bad 0 0\n"),
            None
        );
    }

    #[test]
    fn detects_bound_socket_in_proc_net_unix() {
        let sample = "Num       RefCount Protocol Flags    Type St Inode Path\n00000000: 00000002 00000000 00010000 0001 01 12345 /tmp/tavro test.sock\n";
        assert!(linux_proc_net_unix_has_path(sample, "/tmp/tavro test.sock"));
        assert!(!linux_proc_net_unix_has_path(sample, "/tmp/other.sock"));
    }
}
