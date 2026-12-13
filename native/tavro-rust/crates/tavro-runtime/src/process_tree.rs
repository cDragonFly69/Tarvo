use crate::output_sink::{BoundedOutputSink, OutputCapture};
use crate::process_table::{
    DescendantSnapshot, ProcessTableRow, collect_descendant_rows, has_unambiguous_start_time,
    parse_process_table,
};
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::io::{self, Read};
use std::process::{Command, Stdio};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};
use thiserror::Error;

const DEFAULT_PS_TIMEOUT_MS: u64 = 1_000;
const MAX_PS_OUTPUT_BYTES: usize = 32 * 1024 * 1024;
const PROBE_INTERVAL_MS: u64 = 25;

#[derive(Debug, Error)]
pub enum ProcessTreeError {
    #[error("invalid probe request: {0}")]
    InvalidRequest(String),
    #[error("process table capture failed: {0}")]
    CaptureFailed(String),
    #[error("io error: {0}")]
    Io(#[from] io::Error),
}

#[derive(Debug, Clone, Deserialize)]
#[serde(tag = "op", rename_all = "snake_case")]
pub enum ProbeTreeRequest {
    ParseTable {
        output: String,
        #[serde(default = "default_true")]
        stat: bool,
    },
    CaptureTable {
        #[serde(default = "default_ps_timeout")]
        timeout_ms: u64,
    },
    CaptureDescendants {
        root_pid: u32,
        #[serde(default = "default_ps_timeout")]
        timeout_ms: u64,
    },
    GroupQuiet {
        pgid: u32,
        #[serde(default = "default_ps_timeout")]
        timeout_ms: u64,
    },
    ReapTree {
        root_pid: u32,
        #[serde(default = "default_grace_ms")]
        grace_ms: u64,
        #[serde(default = "default_ps_timeout")]
        timeout_ms: u64,
    },
}

fn default_true() -> bool {
    true
}

fn default_ps_timeout() -> u64 {
    DEFAULT_PS_TIMEOUT_MS
}

fn default_grace_ms() -> u64 {
    2_000
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ReapTreeOutcome {
    pub root_pid: u32,
    pub snapshot: Option<DescendantSnapshot>,
    pub signaled_term: usize,
    pub signaled_kill: usize,
    pub group_quiet: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum ProbeTreeResponse {
    Table {
        rows: Vec<ProcessTableRow>,
        captured_at_ms: i64,
    },
    Descendants {
        snapshot: Option<DescendantSnapshot>,
    },
    GroupQuiet {
        pgid: u32,
        quiet: bool,
    },
    Reaped {
        outcome: ReapTreeOutcome,
    },
    Error {
        message: String,
    },
}

pub fn now_epoch_ms() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

#[cfg(unix)]
pub fn process_group_exists(pgid: u32) -> bool {
    if pgid <= 1 {
        return false;
    }
    let raw = -(pgid as libc::pid_t);
    let rc = unsafe { libc::kill(raw, 0) };
    if rc == 0 {
        return true;
    }
    let err = io::Error::last_os_error().raw_os_error();
    err != Some(libc::ESRCH)
}

#[cfg(not(unix))]
pub fn process_group_exists(_pgid: u32) -> bool {
    false
}

#[cfg(unix)]
pub fn send_posix_signal_pid(pid: u32, sig: i32) -> bool {
    if pid <= 1 || pid == std::process::id() {
        return false;
    }
    unsafe { libc::kill(pid as libc::pid_t, sig) == 0 }
}

#[cfg(not(unix))]
pub fn send_posix_signal_pid(_pid: u32, _sig: i32) -> bool {
    false
}

#[cfg(unix)]
pub fn send_posix_signal_group(pgid: u32, sig: i32) -> bool {
    if pgid <= 1 || pgid == std::process::id() {
        return false;
    }
    unsafe { libc::kill(-(pgid as libc::pid_t), sig) == 0 }
}

#[cfg(not(unix))]
pub fn send_posix_signal_group(_pgid: u32, _sig: i32) -> bool {
    false
}

fn run_ps_bounded(args: &[&str], timeout_ms: u64) -> Result<String, ProcessTreeError> {
    #[cfg(not(unix))]
    {
        let _ = (args, timeout_ms);
        return Err(ProcessTreeError::CaptureFailed(
            "POSIX ps is unavailable on this platform".to_string(),
        ));
    }
    #[cfg(unix)]
    {
        use std::os::unix::process::CommandExt;

        let mut child = Command::new("ps")
            .args(args)
            .env("LANG", "C")
            .env("LC_ALL", "C")
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .process_group(0)
            .spawn()?;

        let child_pid = child.id();
        let mut stdout = child
            .stdout
            .take()
            .ok_or_else(|| ProcessTreeError::CaptureFailed("missing ps stdout".to_string()))?;

        let reader = std::thread::spawn(move || {
            let mut sink = BoundedOutputSink::new(MAX_PS_OUTPUT_BYTES, OutputCapture::Head);
            let mut buf = [0u8; 8192];
            loop {
                match stdout.read(&mut buf) {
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
        });

        let deadline = Instant::now() + Duration::from_millis(timeout_ms.max(50));
        let mut timed_out = false;
        let status = loop {
            if let Some(status) = child.try_wait()? {
                break Some(status);
            }
            if Instant::now() >= deadline {
                timed_out = true;
                send_posix_signal_group(child_pid, libc::SIGKILL);
                let _ = child.kill();
                break child.wait().ok();
            }
            std::thread::sleep(Duration::from_millis(5));
        };

        let sink = reader
            .join()
            .map_err(|_| ProcessTreeError::CaptureFailed("ps reader panicked".to_string()))?;

        if timed_out {
            return Err(ProcessTreeError::CaptureFailed("ps timed out".to_string()));
        }
        if sink.truncated() {
            return Err(ProcessTreeError::CaptureFailed(
                "ps output exceeded 32 MiB".to_string(),
            ));
        }
        match status {
            Some(s) if s.success() => Ok(sink.to_string_lossy()),
            _ => Err(ProcessTreeError::CaptureFailed(
                "ps exited with non-zero status".to_string(),
            )),
        }
    }
}

pub fn read_fresh_process_table(
    timeout_ms: u64,
) -> Result<(Vec<ProcessTableRow>, i64), ProcessTreeError> {
    let captured_at_ms = now_epoch_ms();
    let output = run_ps_bounded(
        &["-axo", "pid=,ppid=,pgid=,tpgid=,stat=,lstart="],
        timeout_ms,
    )?;
    let rows = parse_process_table(&output, true)
        .map_err(|e| ProcessTreeError::CaptureFailed(e.to_string()))?;
    Ok((rows, captured_at_ms))
}

pub fn is_posix_process_group_quiet(pgid: u32, timeout_ms: u64) -> bool {
    if !process_group_exists(pgid) {
        return true;
    }
    let Ok(output) = run_ps_bounded(&["-axo", "pgid=,state="], timeout_ms) else {
        return false;
    };
    let mut found_member = false;
    for line in output.lines() {
        let mut parts = line.split_whitespace();
        let (Some(pgid_s), Some(state)) = (parts.next(), parts.next()) else {
            continue;
        };
        if let Ok(row_pgid) = pgid_s.parse::<u32>()
            && row_pgid == pgid
        {
            found_member = true;
            if !state.starts_with('Z') {
                return false;
            }
        }
    }
    !found_member || !process_group_exists(pgid) || {
        // Every found member was a zombie ('Z').
        true
    }
}

pub fn reap_process_tree(
    root_pid: u32,
    grace_ms: u64,
    timeout_ms: u64,
) -> Result<ReapTreeOutcome, ProcessTreeError> {
    if root_pid <= 1 {
        return Err(ProcessTreeError::InvalidRequest(
            "root_pid must be > 1".to_string(),
        ));
    }

    #[cfg(not(unix))]
    {
        let _ = (grace_ms, timeout_ms);
        return Ok(ReapTreeOutcome {
            root_pid,
            snapshot: None,
            signaled_term: 0,
            signaled_kill: 0,
            group_quiet: false,
        });
    }

    #[cfg(unix)]
    {
        let (rows, captured_at_ms) = read_fresh_process_table(timeout_ms)?;
        let snapshot = collect_descendant_rows(root_pid, &rows, captured_at_ms);

        let mut signaled_term = 0usize;
        for row in &snapshot.descendants {
            if send_posix_signal_pid(row.pid, libc::SIGTERM) {
                signaled_term += 1;
            }
        }
        if send_posix_signal_pid(root_pid, libc::SIGTERM) {
            signaled_term += 1;
        }

        if grace_ms > 0 && (!snapshot.descendants.is_empty() || process_group_exists(root_pid)) {
            let grace_deadline = Instant::now() + Duration::from_millis(grace_ms);
            while Instant::now() < grace_deadline {
                if !process_group_exists(root_pid) && snapshot.descendants.is_empty() {
                    break;
                }
                std::thread::sleep(Duration::from_millis(PROBE_INTERVAL_MS));
            }
        }

        let mut signaled_kill = 0usize;
        if !snapshot.descendants.is_empty()
            && let Ok((fresh_rows, _)) = read_fresh_process_table(timeout_ms)
        {
            let expected: HashSet<u32> = snapshot.descendants.iter().map(|r| r.pid).collect();
            let mut live_targets: HashMap<u32, Option<ProcessTableRow>> = HashMap::new();
            for live in fresh_rows {
                if expected.contains(&live.pid) {
                    live_targets
                        .entry(live.pid)
                        .and_modify(|slot| *slot = None)
                        .or_insert(Some(live));
                }
            }
            for row in &snapshot.descendants {
                if has_unambiguous_start_time(&row.started_at, snapshot.captured_at_ms)
                    && let Some(Some(live)) = live_targets.get(&row.pid)
                    && live.started_at == row.started_at
                    && live.pgid == row.pgid
                    && send_posix_signal_pid(row.pid, libc::SIGKILL)
                {
                    signaled_kill += 1;
                }
            }
        }

        if let Some(pgid) = snapshot.root_pgid
            && send_posix_signal_group(pgid, libc::SIGKILL)
        {
            signaled_kill += 1;
        }

        let group_quiet = snapshot
            .root_pgid
            .map(|pgid| is_posix_process_group_quiet(pgid, timeout_ms))
            .unwrap_or(true);

        Ok(ReapTreeOutcome {
            root_pid,
            snapshot: Some(snapshot),
            signaled_term,
            signaled_kill,
            group_quiet,
        })
    }
}

pub fn run_probe_tree_stdio(input: &[u8]) -> ProbeTreeResponse {
    if input.len() > 1024 * 1024 {
        return ProbeTreeResponse::Error {
            message: "probe request exceeds 1 MiB limit".to_string(),
        };
    }
    let req: ProbeTreeRequest = match serde_json::from_slice(input) {
        Ok(r) => r,
        Err(err) => {
            return ProbeTreeResponse::Error {
                message: format!("invalid probe request JSON: {err}"),
            };
        }
    };
    match req {
        ProbeTreeRequest::ParseTable { output, stat } => {
            let captured_at_ms = now_epoch_ms();
            match parse_process_table(&output, stat) {
                Ok(rows) => ProbeTreeResponse::Table {
                    rows,
                    captured_at_ms,
                },
                Err(err) => ProbeTreeResponse::Error {
                    message: err.to_string(),
                },
            }
        }
        ProbeTreeRequest::CaptureTable { timeout_ms } => match read_fresh_process_table(timeout_ms)
        {
            Ok((rows, captured_at_ms)) => ProbeTreeResponse::Table {
                rows,
                captured_at_ms,
            },
            Err(err) => ProbeTreeResponse::Error {
                message: err.to_string(),
            },
        },
        ProbeTreeRequest::CaptureDescendants {
            root_pid,
            timeout_ms,
        } => {
            if root_pid == 0 {
                return ProbeTreeResponse::Descendants { snapshot: None };
            }
            match read_fresh_process_table(timeout_ms) {
                Ok((rows, captured_at_ms)) => ProbeTreeResponse::Descendants {
                    snapshot: Some(collect_descendant_rows(root_pid, &rows, captured_at_ms)),
                },
                Err(err) => ProbeTreeResponse::Error {
                    message: err.to_string(),
                },
            }
        }
        ProbeTreeRequest::GroupQuiet { pgid, timeout_ms } => ProbeTreeResponse::GroupQuiet {
            pgid,
            quiet: is_posix_process_group_quiet(pgid, timeout_ms),
        },
        ProbeTreeRequest::ReapTree {
            root_pid,
            grace_ms,
            timeout_ms,
        } => match reap_process_tree(root_pid, grace_ms, timeout_ms) {
            Ok(outcome) => ProbeTreeResponse::Reaped { outcome },
            Err(err) => ProbeTreeResponse::Error {
                message: err.to_string(),
            },
        },
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parse_table_stdio_roundtrip() {
        let req = serde_json::json!({
            "op": "parse_table",
            "stat": true,
            "output": "  42 1 42 42 Ss Mon Dec 12 10:00:00 2026\n"
        });
        let resp = run_probe_tree_stdio(req.to_string().as_bytes());
        match resp {
            ProbeTreeResponse::Table { rows, .. } => {
                assert_eq!(rows.len(), 1);
                assert_eq!(rows[0].pid, 42);
            }
            other => panic!("unexpected response: {other:?}"),
        }
    }

    #[cfg(unix)]
    #[test]
    fn reap_process_tree_terminates_live_child_and_descendant() {
        use std::os::unix::process::CommandExt;

        let mut parent = Command::new("sh")
            .args(["-c", "sleep 30 & wait"])
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .process_group(0)
            .spawn()
            .expect("spawn test shell");
        let root_pid = parent.id();
        // Give the shell a moment to spawn `sleep 30`.
        std::thread::sleep(Duration::from_millis(80));

        let outcome = reap_process_tree(root_pid, 100, 1_000).expect("reap tree");
        let _ = parent.wait();
        assert!(outcome.signaled_term >= 1);
        assert!(outcome.group_quiet || !process_group_exists(root_pid));
    }
}
