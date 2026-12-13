use serde::{Deserialize, Serialize};
use std::fs::{self, File};
use std::io::{self, Read};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

#[cfg(unix)]
use std::os::unix::fs::MetadataExt;
#[cfg(unix)]
use std::os::unix::net::UnixStream;

const PUBLISH_ATTEMPTS: usize = 3;
pub const DEFAULT_ENDPOINT_PROBE_TIMEOUT_MS: u64 = 500;
static BIND_COUNTER: AtomicU64 = AtomicU64::new(1);

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DaemonSocketIdentity {
    pub dev: u64,
    pub ino: u64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum SocketProbeOutcome {
    Connected,
    Missing,
    Refused,
    Unknown,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "status", rename_all = "snake_case")]
pub enum DaemonEndpointPublishOutcome {
    Published {
        identity: Option<DaemonSocketIdentity>,
    },
    Occupied,
    Lost,
    Inconclusive,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum DaemonEndpointOwnershipState {
    Owned,
    Lost,
    Indeterminate,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PtyProcessCeilingState {
    pub state: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub limit: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub reason: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ParsedDaemonPid {
    pub pid: u32,
    pub started_at_ms: Option<i64>,
    pub entry_path: Option<String>,
    pub app_version: Option<String>,
    pub launch_nonce: Option<String>,
    pub linux_start_ticks: Option<String>,
    pub boot_id: Option<String>,
    pub spawner_exec_path: Option<String>,
    pub cgroup_unit: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub process_ceiling: Option<PtyProcessCeilingState>,
}

pub fn endpoint_is_proven_dead(outcome: SocketProbeOutcome) -> bool {
    matches!(
        outcome,
        SocketProbeOutcome::Refused | SocketProbeOutcome::Missing
    )
}

pub fn get_daemon_socket_bind_path(socket_path: &Path) -> PathBuf {
    let bytes = random_5_bytes();
    let hex = format!(
        ".p{:02x}{:02x}{:02x}{:02x}{:02x}",
        bytes[0], bytes[1], bytes[2], bytes[3], bytes[4]
    );
    match socket_path.parent() {
        Some(parent) => parent.join(hex),
        None => PathBuf::from(hex),
    }
}

fn random_5_bytes() -> [u8; 5] {
    let mut buf = [0u8; 5];
    if let Ok(mut f) = File::open("/dev/urandom")
        && f.read_exact(&mut buf).is_ok()
    {
        return buf;
    }
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_nanos() as u64)
        .unwrap_or(0);
    let seq = BIND_COUNTER.fetch_add(1, Ordering::Relaxed);
    let mixed = nanos ^ seq.wrapping_mul(0x9E37_79B9_7F4A_7C15) ^ (std::process::id() as u64);
    let le = mixed.to_le_bytes();
    buf.copy_from_slice(&le[..5]);
    buf
}

pub fn read_daemon_socket_identity(socket_path: &Path) -> Option<DaemonSocketIdentity> {
    #[cfg(unix)]
    {
        fs::metadata(socket_path)
            .ok()
            .map(|m| DaemonSocketIdentity {
                dev: m.dev(),
                ino: m.ino(),
            })
    }
    #[cfg(not(unix))]
    {
        let _ = socket_path;
        None
    }
}

fn read_daemon_endpoint_entry_identity(socket_path: &Path) -> Option<DaemonSocketIdentity> {
    #[cfg(unix)]
    {
        fs::symlink_metadata(socket_path)
            .ok()
            .map(|m| DaemonSocketIdentity {
                dev: m.dev(),
                ino: m.ino(),
            })
    }
    #[cfg(not(unix))]
    {
        let _ = socket_path;
        None
    }
}

pub fn read_daemon_endpoint_ownership_state(
    socket_path: &Path,
    owned: Option<DaemonSocketIdentity>,
) -> DaemonEndpointOwnershipState {
    #[cfg(not(unix))]
    {
        let _ = (socket_path, owned);
        DaemonEndpointOwnershipState::Indeterminate
    }
    #[cfg(unix)]
    {
        let Some(owned) = owned else {
            return DaemonEndpointOwnershipState::Indeterminate;
        };
        match fs::metadata(socket_path) {
            Ok(meta) => {
                if meta.dev() == owned.dev && meta.ino() == owned.ino {
                    DaemonEndpointOwnershipState::Owned
                } else {
                    DaemonEndpointOwnershipState::Lost
                }
            }
            Err(err) if err.kind() == io::ErrorKind::NotFound => DaemonEndpointOwnershipState::Lost,
            Err(_) => DaemonEndpointOwnershipState::Indeterminate,
        }
    }
}

pub fn probe_socket_connect(socket_path: &Path, timeout_ms: u64) -> SocketProbeOutcome {
    #[cfg(not(unix))]
    {
        let _ = (socket_path, timeout_ms);
        SocketProbeOutcome::Unknown
    }
    #[cfg(unix)]
    {
        let occupied_unix_entry = match fs::symlink_metadata(socket_path) {
            Ok(_) => true,
            Err(err) if err.kind() == io::ErrorKind::NotFound => {
                return SocketProbeOutcome::Missing;
            }
            Err(_) => return SocketProbeOutcome::Unknown,
        };

        let path_owned = socket_path.to_path_buf();
        let (tx, rx) = std::sync::mpsc::channel();
        let _ = std::thread::Builder::new()
            .name("tavro-ep-probe".to_string())
            .spawn(move || {
                let outcome = match UnixStream::connect(&path_owned) {
                    Ok(stream) => {
                        drop(stream);
                        SocketProbeOutcome::Connected
                    }
                    Err(err) => classify_connect_error(&err, occupied_unix_entry),
                };
                let _ = tx.send(outcome);
            });

        let timeout = Duration::from_millis(timeout_ms.max(1));
        rx.recv_timeout(timeout)
            .unwrap_or(SocketProbeOutcome::Unknown)
    }
}

#[cfg(unix)]
fn classify_connect_error(err: &io::Error, occupied_unix_entry: bool) -> SocketProbeOutcome {
    match err.raw_os_error() {
        Some(code) if code == libc::ECONNREFUSED || code == libc::ENOTSOCK => {
            SocketProbeOutcome::Refused
        }
        Some(code) if code == libc::ENOENT => {
            if occupied_unix_entry {
                SocketProbeOutcome::Refused
            } else {
                SocketProbeOutcome::Missing
            }
        }
        _ => SocketProbeOutcome::Unknown,
    }
}

pub fn publish_daemon_endpoint(
    bound_path: &Path,
    canonical_path: &Path,
    timeout_ms: u64,
) -> io::Result<DaemonEndpointPublishOutcome> {
    #[cfg(not(unix))]
    {
        let _ = (bound_path, canonical_path, timeout_ms);
        Ok(DaemonEndpointPublishOutcome::Published { identity: None })
    }
    #[cfg(unix)]
    {
        let identity = read_daemon_socket_identity(bound_path).ok_or_else(|| {
            io::Error::new(
                io::ErrorKind::NotFound,
                format!(
                    "Cannot identify the bound daemon endpoint at {}",
                    bound_path.display()
                ),
            )
        })?;

        for _ in 0..PUBLISH_ATTEMPTS {
            match fs::hard_link(bound_path, canonical_path) {
                Ok(()) => {
                    let _ = fs::remove_file(bound_path);
                    return Ok(confirm_published_endpoint(canonical_path, identity));
                }
                Err(err) => {
                    let no_hard_links = is_link_unsupported_error(&err);
                    if err.kind() != io::ErrorKind::AlreadyExists && !no_hard_links {
                        return Err(err);
                    }
                    match replace_proven_dead_endpoint(
                        bound_path,
                        canonical_path,
                        timeout_ms,
                        no_hard_links,
                    )? {
                        ReplaceStep::EvidenceStale => continue,
                        ReplaceStep::Done(outcome) => return Ok(outcome),
                        ReplaceStep::Replaced => {
                            return Ok(confirm_published_endpoint(canonical_path, identity));
                        }
                    }
                }
            }
        }
        Ok(DaemonEndpointPublishOutcome::Inconclusive)
    }
}

#[cfg(unix)]
enum ReplaceStep {
    EvidenceStale,
    Done(DaemonEndpointPublishOutcome),
    Replaced,
}

#[cfg(unix)]
fn replace_proven_dead_endpoint(
    bound_path: &Path,
    canonical_path: &Path,
    timeout_ms: u64,
    absent_is_stable: bool,
) -> io::Result<ReplaceStep> {
    let proven = read_daemon_endpoint_entry_identity(canonical_path);
    let outcome = probe_socket_connect(canonical_path, timeout_ms);
    if outcome == SocketProbeOutcome::Connected {
        return Ok(ReplaceStep::Done(DaemonEndpointPublishOutcome::Occupied));
    }
    if !endpoint_is_proven_dead(outcome) {
        return Ok(ReplaceStep::Done(
            DaemonEndpointPublishOutcome::Inconclusive,
        ));
    }
    if !is_same_endpoint_entry(
        proven,
        read_daemon_endpoint_entry_identity(canonical_path),
        absent_is_stable,
    ) {
        return Ok(ReplaceStep::EvidenceStale);
    }
    let still_dead = probe_socket_connect(canonical_path, timeout_ms);
    if still_dead == SocketProbeOutcome::Connected {
        return Ok(ReplaceStep::Done(DaemonEndpointPublishOutcome::Occupied));
    }
    if !endpoint_is_proven_dead(still_dead) {
        return Ok(ReplaceStep::Done(
            DaemonEndpointPublishOutcome::Inconclusive,
        ));
    }
    fs::rename(bound_path, canonical_path)?;
    Ok(ReplaceStep::Replaced)
}

#[cfg(unix)]
fn is_same_endpoint_entry(
    a: Option<DaemonSocketIdentity>,
    b: Option<DaemonSocketIdentity>,
    absent_is_stable: bool,
) -> bool {
    match (a, b) {
        (Some(left), Some(right)) => left == right,
        (None, None) => absent_is_stable,
        _ => false,
    }
}

#[cfg(unix)]
fn confirm_published_endpoint(
    canonical_path: &Path,
    identity: DaemonSocketIdentity,
) -> DaemonEndpointPublishOutcome {
    match fs::metadata(canonical_path) {
        Ok(meta) => {
            let published = DaemonSocketIdentity {
                dev: meta.dev(),
                ino: meta.ino(),
            };
            if published == identity {
                DaemonEndpointPublishOutcome::Published {
                    identity: Some(published),
                }
            } else {
                DaemonEndpointPublishOutcome::Lost
            }
        }
        Err(err) if err.kind() == io::ErrorKind::NotFound => DaemonEndpointPublishOutcome::Lost,
        Err(_) => DaemonEndpointPublishOutcome::Inconclusive,
    }
}

#[cfg(unix)]
fn is_link_unsupported_error(err: &io::Error) -> bool {
    matches!(
        err.raw_os_error(),
        Some(code)
            if code == libc::EPERM
                || code == libc::EOPNOTSUPP
                || code == libc::ENOTSUP
                || code == libc::ENOSYS
    )
}

pub fn salvage_pid_from_corrupt_daemon_record(contents: &str) -> Option<u32> {
    let bytes = contents.as_bytes();
    let needle = b"\"pid\"";
    let mut idx = 0usize;
    while idx + needle.len() < bytes.len() {
        if &bytes[idx..idx + needle.len()] == needle {
            let mut pos = idx + needle.len();
            while pos < bytes.len() && bytes[pos].is_ascii_whitespace() {
                pos += 1;
            }
            if pos < bytes.len() && bytes[pos] == b':' {
                pos += 1;
                while pos < bytes.len() && bytes[pos].is_ascii_whitespace() {
                    pos += 1;
                }
                let start = pos;
                while pos < bytes.len() && bytes[pos].is_ascii_digit() {
                    pos += 1;
                }
                // Require a non-digit delimiter after digits so a torn prefix is never trusted.
                if pos > start
                    && pos < bytes.len()
                    && !bytes[pos].is_ascii_digit()
                    && let Ok(pid) = contents[start..pos].parse::<u32>()
                    && pid > 0
                {
                    return Some(pid);
                }
            }
        }
        idx += 1;
    }
    None
}

pub fn parse_daemon_pid_file(contents: &str) -> Option<ParsedDaemonPid> {
    let trimmed = contents.trim();
    if let Ok(value) = serde_json::from_str::<serde_json::Value>(trimmed)
        && let Some(obj) = value.as_object()
        && let Some(pid_val) = obj.get("pid").and_then(|v| v.as_u64())
        && pid_val > 0
        && let Ok(pid) = u32::try_from(pid_val)
    {
        let opt_str = |k: &str| obj.get(k).and_then(|v| v.as_str()).map(str::to_string);
        let started_at_ms = obj.get("startedAtMs").and_then(|v| v.as_i64());
        let process_ceiling = obj
            .get("processCeiling")
            .and_then(|v| serde_json::from_value::<PtyProcessCeilingState>(v.clone()).ok());
        return Some(ParsedDaemonPid {
            pid,
            started_at_ms,
            entry_path: opt_str("entryPath"),
            app_version: opt_str("appVersion"),
            launch_nonce: opt_str("launchNonce"),
            linux_start_ticks: opt_str("linuxStartTicks"),
            boot_id: opt_str("bootId"),
            spawner_exec_path: opt_str("spawnerExecPath"),
            cgroup_unit: opt_str("cgroupUnit"),
            process_ceiling,
        });
    }

    if let Ok(pid) = trimmed.parse::<u32>()
        && pid > 0
    {
        return Some(ParsedDaemonPid {
            pid,
            started_at_ms: None,
            entry_path: None,
            app_version: None,
            launch_nonce: None,
            linux_start_ticks: None,
            boot_id: None,
            spawner_exec_path: None,
            cgroup_unit: None,
            process_ceiling: None,
        });
    }

    None
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::os::unix::net::UnixListener;
    use tempfile::tempdir;

    #[test]
    fn bind_path_uses_short_p_hex_prefix_in_same_directory() {
        let canonical = Path::new("/tmp/tavro-test/daemon.sock");
        let bind = get_daemon_socket_bind_path(canonical);
        assert_eq!(bind.parent(), canonical.parent());
        let name = bind.file_name().unwrap().to_string_lossy();
        assert!(name.starts_with(".p"));
        assert_eq!(name.len(), 12);
        assert!(name[2..].chars().all(|c| c.is_ascii_hexdigit()));
    }

    #[test]
    fn publish_links_new_endpoint_and_reports_ownership() {
        let dir = tempdir().unwrap();
        let canonical = dir.path().join("daemon.sock");
        let bind = get_daemon_socket_bind_path(&canonical);
        let _listener = UnixListener::bind(&bind).unwrap();

        let outcome = publish_daemon_endpoint(&bind, &canonical, 500).unwrap();
        match outcome {
            DaemonEndpointPublishOutcome::Published { identity } => {
                let id = identity.expect("unix identity");
                assert_eq!(
                    read_daemon_endpoint_ownership_state(&canonical, Some(id)),
                    DaemonEndpointOwnershipState::Owned
                );
                assert!(!bind.exists());
                assert!(canonical.exists());
            }
            other => panic!("expected Published, got {other:?}"),
        }
    }

    #[test]
    fn publish_declines_when_canonical_endpoint_is_live() {
        let dir = tempdir().unwrap();
        let canonical = dir.path().join("daemon.sock");
        let _live = UnixListener::bind(&canonical).unwrap();

        let bind = get_daemon_socket_bind_path(&canonical);
        let _challenger = UnixListener::bind(&bind).unwrap();

        let outcome = publish_daemon_endpoint(&bind, &canonical, 500).unwrap();
        assert_eq!(outcome, DaemonEndpointPublishOutcome::Occupied);
    }

    #[test]
    fn publish_replaces_dead_socket_atomically() {
        let dir = tempdir().unwrap();
        let canonical = dir.path().join("daemon.sock");
        // A stale non-socket entry deterministically produces ENOTSOCK -> Refused on all Unix hosts.
        fs::write(&canonical, b"stale-endpoint").unwrap();
        assert_eq!(
            probe_socket_connect(&canonical, 500),
            SocketProbeOutcome::Refused
        );

        let bind = get_daemon_socket_bind_path(&canonical);
        let _live = UnixListener::bind(&bind).unwrap();
        let outcome = publish_daemon_endpoint(&bind, &canonical, 500).unwrap();
        assert!(matches!(
            outcome,
            DaemonEndpointPublishOutcome::Published { identity: Some(_) }
        ));
        assert_eq!(
            probe_socket_connect(&canonical, 500),
            SocketProbeOutcome::Connected
        );
    }

    #[test]
    fn pid_file_parsing_and_corrupt_salvage() {
        let json = r#"{"pid":4242,"startedAtMs":1700000000,"launchNonce":"abc-123"}"#;
        let parsed = parse_daemon_pid_file(json).unwrap();
        assert_eq!(parsed.pid, 4242);
        assert_eq!(parsed.launch_nonce.as_deref(), Some("abc-123"));

        let legacy = parse_daemon_pid_file("  9876 \n").unwrap();
        assert_eq!(legacy.pid, 9876);

        assert_eq!(
            salvage_pid_from_corrupt_daemon_record(r#"{"pid": 5150,"truncated"#),
            Some(5150)
        );
        assert_eq!(salvage_pid_from_corrupt_daemon_record(r#"{"pid": 5150"#), None);
    }
}
