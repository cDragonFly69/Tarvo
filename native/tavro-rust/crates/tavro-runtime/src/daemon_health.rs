use crate::endpoint_ownership::{ParsedDaemonPid, PtyProcessCeilingState};
use serde::{Deserialize, Serialize};
use std::fs;
use std::io::{self, BufRead, BufReader, Write};
use std::path::Path;
use std::time::Duration;

#[cfg(unix)]
use std::os::unix::fs::MetadataExt;
#[cfg(unix)]
use std::os::unix::net::UnixStream;

pub const DEFAULT_HEALTH_CHECK_TIMEOUT_MS: u64 = 3_000;
pub const DEFAULT_DAEMON_PROTOCOL_VERSION: u32 = 1;
const MAX_HEALTH_LINE_BYTES: usize = 1024 * 1024;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum DaemonHealth {
    #[serde(rename = "healthy")]
    Healthy,
    #[serde(rename = "unreachable")]
    Unreachable,
    #[serde(rename = "rejected")]
    Rejected,
    #[serde(rename = "pty-spawn-unhealthy")]
    PtySpawnUnhealthy,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum DaemonHealthCoverage {
    #[serde(rename = "pty-spawn")]
    PtySpawn,
    #[serde(rename = "handshake")]
    Handshake,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DaemonHealthCheck {
    pub verdict: DaemonHealth,
    pub coverage: DaemonHealthCoverage,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ProcessSignalEvidence {
    Occupied,
    Missing,
    PermissionDenied,
    Unavailable,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "status", rename_all = "snake_case")]
pub enum ProcessLivenessVerdict {
    Live,
    Exited,
    Unverifiable { reason: String },
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TerminalDaemonLivenessReport {
    pub verdict: String,
    pub pid: Option<u32>,
    pub detail: String,
    pub process_ceiling: Option<PtyProcessCeilingState>,
}

pub fn pty_spawn_health_platform_coverage() -> DaemonHealthCoverage {
    if cfg!(windows) {
        DaemonHealthCoverage::Handshake
    } else {
        DaemonHealthCoverage::PtySpawn
    }
}

pub fn daemon_socket_dir_is_trusted(socket_path: &Path) -> bool {
    #[cfg(not(unix))]
    {
        let _ = socket_path;
        true
    }
    #[cfg(unix)]
    {
        let Some(parent) = socket_path.parent() else {
            return false;
        };
        let Ok(meta) = fs::symlink_metadata(parent) else {
            return false;
        };
        if !meta.is_dir() {
            return false;
        }
        let uid = unsafe { libc::geteuid() };
        if meta.uid() != uid {
            return false;
        }
        (meta.mode() & 0o022) == 0
    }
}

pub fn check_daemon_health(
    socket_path: &Path,
    token_path: &Path,
    protocol_version: u32,
    timeout_ms: u64,
) -> DaemonHealthCheck {
    let fallback_coverage = pty_spawn_health_platform_coverage();
    let unreachable = DaemonHealthCheck {
        verdict: DaemonHealth::Unreachable,
        coverage: fallback_coverage,
    };

    #[cfg(not(unix))]
    {
        let _ = (socket_path, token_path, protocol_version, timeout_ms);
        unreachable
    }
    #[cfg(unix)]
    {
        if !socket_path.exists() || !daemon_socket_dir_is_trusted(socket_path) {
            return unreachable;
        }
        let Ok(raw_token) = fs::read_to_string(token_path) else {
            return unreachable;
        };
        let token = raw_token.trim();
        let timeout = Duration::from_millis(timeout_ms.max(1));

        let Ok(mut stream) = UnixStream::connect(socket_path) else {
            return unreachable;
        };
        let _ = stream.set_read_timeout(Some(timeout));
        let _ = stream.set_write_timeout(Some(timeout));

        let hello = serde_json::json!({
            "type": "hello",
            "version": protocol_version,
            "token": token,
            "clientId": "health-check",
            "role": "control",
        });
        if writeln!(stream, "{hello}").is_err() || stream.flush().is_err() {
            return unreachable;
        }

        let mut reader = BufReader::new(stream.try_clone().unwrap_or_else(|_| {
            // Unreachable in practice on Unix sockets, handled by read error below.
            UnixStream::connect(socket_path).expect("fallback stream")
        }));

        loop {
            let mut line = String::new();
            match read_bounded_line(&mut reader, &mut line, MAX_HEALTH_LINE_BYTES) {
                Ok(0) => return unreachable,
                Ok(_) => {}
                Err(_) => return unreachable,
            }
            let trimmed = line.trim();
            if trimmed.is_empty() {
                continue;
            }
            let Ok(msg) = serde_json::from_str::<serde_json::Value>(trimmed) else {
                return DaemonHealthCheck {
                    verdict: DaemonHealth::Rejected,
                    coverage: fallback_coverage,
                };
            };
            if msg.get("type").and_then(|v| v.as_str()) == Some("hello") {
                if msg.get("ok").and_then(|v| v.as_bool()) != Some(true) {
                    return DaemonHealthCheck {
                        verdict: DaemonHealth::Rejected,
                        coverage: fallback_coverage,
                    };
                }
                let health_req = serde_json::json!({
                    "id": "health-1",
                    "type": "ptySpawnHealth",
                });
                if writeln!(stream, "{health_req}").is_err() || stream.flush().is_err() {
                    return unreachable;
                }
                continue;
            }
            if msg.get("id").and_then(|v| v.as_str()) == Some("health-1") {
                let verdict = if msg.get("ok").and_then(|v| v.as_bool()) == Some(true) {
                    DaemonHealth::Healthy
                } else {
                    DaemonHealth::PtySpawnUnhealthy
                };
                let coverage = match msg
                    .get("payload")
                    .and_then(|p| p.get("coverage"))
                    .and_then(|c| c.as_str())
                {
                    Some("pty-spawn") => DaemonHealthCoverage::PtySpawn,
                    Some("handshake") => DaemonHealthCoverage::Handshake,
                    _ => fallback_coverage,
                };
                return DaemonHealthCheck { verdict, coverage };
            }
        }
    }
}

#[cfg(unix)]
fn read_bounded_line<R: BufRead>(
    reader: &mut R,
    out: &mut String,
    max_bytes: usize,
) -> io::Result<usize> {
    let mut total = 0usize;
    loop {
        let buf = reader.fill_buf()?;
        if buf.is_empty() {
            return Ok(total);
        }
        let newline_pos = buf.iter().position(|&b| b == b'\n');
        let take = newline_pos.map(|p| p + 1).unwrap_or(buf.len());
        if total + take > max_bytes {
            return Err(io::Error::new(
                io::ErrorKind::InvalidData,
                "health response exceeded max line bytes",
            ));
        }
        let chunk = std::str::from_utf8(&buf[..take])
            .map_err(|_| io::Error::new(io::ErrorKind::InvalidData, "invalid utf8 in health"))?;
        out.push_str(chunk);
        total += take;
        reader.consume(take);
        if newline_pos.is_some() {
            return Ok(total);
        }
    }
}

pub fn inspect_process_signal(pid: u32) -> ProcessSignalEvidence {
    if pid == 0 {
        return ProcessSignalEvidence::Missing;
    }
    #[cfg(unix)]
    {
        let Ok(raw_pid) = libc::pid_t::try_from(pid) else {
            return ProcessSignalEvidence::Unavailable;
        };
        let rc = unsafe { libc::kill(raw_pid, 0) };
        if rc == 0 {
            return ProcessSignalEvidence::Occupied;
        }
        match io::Error::last_os_error().raw_os_error() {
            Some(code) if code == libc::ESRCH => ProcessSignalEvidence::Missing,
            Some(code) if code == libc::EPERM => ProcessSignalEvidence::PermissionDenied,
            _ => ProcessSignalEvidence::Unavailable,
        }
    }
    #[cfg(not(unix))]
    {
        ProcessSignalEvidence::Unavailable
    }
}

pub fn inspect_process_liveness(pid: u32) -> ProcessLivenessVerdict {
    match inspect_process_signal(pid) {
        ProcessSignalEvidence::Occupied | ProcessSignalEvidence::PermissionDenied => {
            ProcessLivenessVerdict::Live
        }
        ProcessSignalEvidence::Missing => ProcessLivenessVerdict::Exited,
        ProcessSignalEvidence::Unavailable => ProcessLivenessVerdict::Unverifiable {
            reason: "the daemon process could not be queried".to_string(),
        },
    }
}

pub fn parse_linux_start_ticks(stat_line: &str) -> Option<String> {
    let rparen = stat_line.rfind(')')?;
    let rest = stat_line.get(rparen + 1..)?.trim_start();
    // Field 3 (state) is index 0 in `rest`; field 22 (starttime) is index 19.
    rest.split_whitespace().nth(19).map(str::to_string)
}

pub fn inspect_daemon_record_process(
    record: &ParsedDaemonPid,
    platform: &str,
) -> ProcessLivenessVerdict {
    let signal = inspect_process_liveness(record.pid);
    if !matches!(signal, ProcessLivenessVerdict::Live) || platform != "linux" {
        return signal;
    }
    let Some(expected_ticks) = record.linux_start_ticks.as_deref() else {
        return signal;
    };
    let stat_path = format!("/proc/{}/stat", record.pid);
    match fs::read_to_string(&stat_path) {
        Ok(contents) => match parse_linux_start_ticks(&contents) {
            Some(actual_ticks) if actual_ticks != expected_ticks => ProcessLivenessVerdict::Exited,
            _ => ProcessLivenessVerdict::Live,
        },
        Err(err) if err.kind() == io::ErrorKind::NotFound => {
            ProcessLivenessVerdict::Unverifiable {
                reason: "proc stat missing for signal-live pid".to_string(),
            }
        }
        Err(_) => ProcessLivenessVerdict::Live,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;
    use std::os::unix::net::UnixListener;
    use std::thread;
    use tempfile::tempdir;

    #[test]
    fn health_check_succeeds_against_mock_daemon_socket() {
        let dir = tempdir().unwrap();
        let sock_path = dir.path().join("daemon.sock");
        let token_path = dir.path().join("daemon.token");
        fs::write(&token_path, "secret-123\n").unwrap();

        let listener = UnixListener::bind(&sock_path).unwrap();
        let handle = thread::spawn(move || {
            let (mut stream, _) = listener.accept().unwrap();
            let mut reader = BufReader::new(stream.try_clone().unwrap());
            let mut line = String::new();
            reader.read_line(&mut line).unwrap();
            assert!(line.contains("secret-123"));
            writeln!(stream, r#"{{"type":"hello","ok":true}}"#).unwrap();
            line.clear();
            reader.read_line(&mut line).unwrap();
            assert!(line.contains("ptySpawnHealth"));
            writeln!(
                stream,
                r#"{{"id":"health-1","ok":true,"payload":{{"coverage":"pty-spawn"}}}}"#
            )
            .unwrap();
        });

        let result = check_daemon_health(&sock_path, &token_path, 1, 2_000);
        handle.join().unwrap();
        assert_eq!(result.verdict, DaemonHealth::Healthy);
        assert_eq!(result.coverage, DaemonHealthCoverage::PtySpawn);
    }

    #[test]
    fn health_check_returns_rejected_on_auth_failure() {
        let dir = tempdir().unwrap();
        let sock_path = dir.path().join("daemon.sock");
        let token_path = dir.path().join("daemon.token");
        fs::write(&token_path, "bad-token").unwrap();

        let listener = UnixListener::bind(&sock_path).unwrap();
        let handle = thread::spawn(move || {
            let (mut stream, _) = listener.accept().unwrap();
            let mut reader = BufReader::new(stream.try_clone().unwrap());
            let mut line = String::new();
            reader.read_line(&mut line).unwrap();
            writeln!(stream, r#"{{"type":"hello","ok":false}}"#).unwrap();
        });

        let result = check_daemon_health(&sock_path, &token_path, 1, 2_000);
        handle.join().unwrap();
        assert_eq!(result.verdict, DaemonHealth::Rejected);
    }

    #[test]
    fn linux_start_ticks_parser_extracts_field_22() {
        let stat = "1234 (node (worker)) S 1 1234 1234 0 -1 4194304 100 0 0 0 10 2 0 0 20 0 1 0 987654321 1000 50";
        assert_eq!(parse_linux_start_ticks(stat).as_deref(), Some("987654321"));
    }

    #[test]
    fn current_process_signal_is_occupied() {
        assert_eq!(
            inspect_process_signal(std::process::id()),
            ProcessSignalEvidence::Occupied
        );
    }
}
