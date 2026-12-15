use crate::spawn_admission::{AutomaticWorkMode, AutomaticWorkPauseReason};
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::Path;

pub const MAX_TRACKED_SELF_KILLS: usize = 32;
pub const SELF_TREE_KILL_LOOKBACK_MS: f64 = 5_000.0;
pub const SELF_TREE_KILL_LOOKAHEAD_MS: f64 = 250.0;
pub const GROUP_KILL_COALESCE_MS: f64 = 60_000.0;
pub const MAX_SELF_TREE_KILLS_DETAIL_LENGTH: usize = 200;
pub const BOOT_TIME_TOLERANCE_MS: f64 = 120_000.0;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum SelfInitiatedTreeKillScope {
    WinTaskkillTree,
    PosixProcessGroup,
    WinPtyJob,
}

impl SelfInitiatedTreeKillScope {
    pub fn as_str(&self) -> &'static str {
        match self {
            Self::WinTaskkillTree => "win-taskkill-tree",
            Self::PosixProcessGroup => "posix-process-group",
            Self::WinPtyJob => "win-pty-job",
        }
    }

    pub fn is_pid_addressed(&self) -> bool {
        matches!(self, Self::WinTaskkillTree)
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SelfInitiatedTreeKill {
    pub pid: u32,
    pub site: String,
    pub scope: SelfInitiatedTreeKillScope,
    pub at: f64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TreeKillRecordMeta {
    pub recorded: bool,
    pub coalesce_key: String,
    pub min_interval_ms: f64,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SelfInitiatedTreeKillDetails {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub self_initiated_tree_kill_count: Option<usize>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub self_initiated_group_kill_count: Option<usize>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub self_initiated_kills: Option<String>,
}

#[derive(Debug, Default)]
pub struct SelfInitiatedTreeKillLog {
    kills: Vec<SelfInitiatedTreeKill>,
}

impl SelfInitiatedTreeKillLog {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn record(
        &mut self,
        pid: u32,
        site: String,
        scope: SelfInitiatedTreeKillScope,
        at: f64,
    ) -> TreeKillRecordMeta {
        let min_interval_ms = if scope.is_pid_addressed() {
            SELF_TREE_KILL_LOOKBACK_MS
        } else {
            GROUP_KILL_COALESCE_MS
        };
        let coalesce_key = format!("{}\u{0000}{}", scope.as_str(), site);
        if pid == 0 || !at.is_finite() {
            return TreeKillRecordMeta {
                recorded: false,
                coalesce_key,
                min_interval_ms,
            };
        }
        self.kills.push(SelfInitiatedTreeKill {
            pid,
            site,
            scope,
            at,
        });
        while self.kills.len() > MAX_TRACKED_SELF_KILLS {
            self.evict_one();
        }
        TreeKillRecordMeta {
            recorded: true,
            coalesce_key,
            min_interval_ms,
        }
    }

    fn evict_one(&mut self) {
        if self.kills.is_empty() {
            return;
        }
        let last_candidate = self.kills.len() - 1;
        let idx = self
            .kills
            .iter()
            .enumerate()
            .position(|(i, k)| i < last_candidate && !k.scope.is_pid_addressed())
            .unwrap_or(0);
        self.kills.remove(idx);
    }

    pub fn find(&self, at: f64) -> Vec<SelfInitiatedTreeKill> {
        self.kills
            .iter()
            .filter(|kill| {
                let offset = kill.at - at;
                (-SELF_TREE_KILL_LOOKBACK_MS..=SELF_TREE_KILL_LOOKAHEAD_MS).contains(&offset)
            })
            .cloned()
            .collect()
    }

    pub fn details(&self, gone_at: f64) -> SelfInitiatedTreeKillDetails {
        let mut kills = self.find(gone_at);
        if kills.is_empty() {
            return SelfInitiatedTreeKillDetails::default();
        }
        let tree_kill_count = kills.iter().filter(|k| k.scope.is_pid_addressed()).count();
        let group_kill_count = kills.len() - tree_kill_count;
        kills.sort_by(|a, b| {
            let reach = b
                .scope
                .is_pid_addressed()
                .cmp(&a.scope.is_pid_addressed());
            if reach != std::cmp::Ordering::Equal {
                return reach;
            }
            (a.at - gone_at)
                .abs()
                .total_cmp(&(b.at - gone_at).abs())
        });

        let described: Vec<String> = kills
            .iter()
            .map(|k| describe_kill(k, gone_at))
            .collect();
        let mut kept: Vec<String> = Vec::new();
        for entry in &described {
            if !kept.is_empty() {
                let joined_len =
                    kept.iter().map(String::len).sum::<usize>() + kept.len() * 2 + entry.len();
                if joined_len > MAX_SELF_TREE_KILLS_DETAIL_LENGTH {
                    break;
                }
            }
            kept.push(truncate_utf8(entry, MAX_SELF_TREE_KILLS_DETAIL_LENGTH));
        }
        let dropped = described.len() - kept.len();
        let summary = if dropped > 0 {
            format!("{} (+{} more)", kept.join(", "), dropped)
        } else {
            kept.join(", ")
        };

        SelfInitiatedTreeKillDetails {
            self_initiated_tree_kill_count: (tree_kill_count > 0).then_some(tree_kill_count),
            self_initiated_group_kill_count: (group_kill_count > 0).then_some(group_kill_count),
            self_initiated_kills: Some(summary),
        }
    }
}

fn describe_kill(kill: &SelfInitiatedTreeKill, gone_at: f64) -> String {
    let offset_ms = (kill.at - gone_at).round() as i64;
    let sign = if offset_ms >= 0 { "+" } else { "" };
    format!(
        "{}/{}/pid{} {}{}ms",
        kill.scope.as_str(),
        kill.site,
        kill.pid,
        sign,
        offset_ms
    )
}

fn truncate_utf8(s: &str, max_bytes: usize) -> String {
    if s.len() <= max_bytes {
        return s.to_string();
    }
    let mut end = max_bytes;
    while end > 0 && !s.is_char_boundary(end) {
        end -= 1;
    }
    s[..end].to_string()
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BootIdentity {
    pub boot_time_ms: Option<f64>,
    pub boot_id: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum AutomaticWorkRunState {
    Running,
    CleanExit,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AutomaticWorkRunMarkerFile {
    pub schema_version: u32,
    pub boot: BootIdentity,
    pub state: AutomaticWorkRunState,
    pub mode: AutomaticWorkMode,
}

pub fn automatic_work_marker_path_for(pid_record_path: &str) -> String {
    let stripped = pid_record_path
        .strip_suffix(".pid")
        .unwrap_or(pid_record_path);
    format!("{stripped}.automatic-work-run.json")
}

pub fn is_same_boot(a: &BootIdentity, b: &BootIdentity) -> bool {
    if let (Some(a_id), Some(b_id)) = (a.boot_id.as_deref(), b.boot_id.as_deref()) {
        return a_id == b_id;
    }
    match (a.boot_time_ms, b.boot_time_ms) {
        (Some(at), Some(bt)) => (at - bt).abs() <= BOOT_TIME_TOLERANCE_MS,
        _ => false,
    }
}

pub fn decide_startup_automatic_work_mode(
    previous: Option<&AutomaticWorkRunMarkerFile>,
    current: &BootIdentity,
    now_ms: f64,
) -> AutomaticWorkMode {
    let Some(prev) = previous else {
        return AutomaticWorkMode::Normal;
    };
    if matches!(prev.mode, AutomaticWorkMode::Paused { .. }) {
        return prev.mode;
    }
    if prev.state == AutomaticWorkRunState::Running && is_same_boot(&prev.boot, current) {
        return AutomaticWorkMode::Paused {
            reason: AutomaticWorkPauseReason::UncleanHostDeath,
            since: now_ms,
        };
    }
    AutomaticWorkMode::Normal
}

pub fn parse_automatic_work_run_marker(raw: &str) -> Option<AutomaticWorkRunMarkerFile> {
    let marker: AutomaticWorkRunMarkerFile = serde_json::from_str(raw).ok()?;
    if marker.schema_version != 1 {
        return None;
    }
    if let Some(bt) = marker.boot.boot_time_ms
        && !bt.is_finite()
    {
        return None;
    }
    Some(marker)
}

pub fn read_boot_identity(now_ms: f64) -> BootIdentity {
    let boot_id = if cfg!(target_os = "linux") {
        fs::read_to_string("/proc/sys/kernel/random/boot_id")
            .ok()
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
    } else {
        None
    };

    let boot_time_ms = if cfg!(target_os = "windows") {
        None
    } else {
        read_unix_uptime_ms().map(|uptime_ms| now_ms - uptime_ms)
    };

    BootIdentity {
        boot_time_ms,
        boot_id,
    }
}

#[cfg(target_os = "linux")]
fn read_unix_uptime_ms() -> Option<f64> {
    let raw = fs::read_to_string("/proc/uptime").ok()?;
    let secs: f64 = raw.split_whitespace().next()?.parse().ok()?;
    Some(secs * 1000.0)
}

#[cfg(all(unix, not(target_os = "linux")))]
fn read_unix_uptime_ms() -> Option<f64> {
    let mut ts = libc::timespec {
        tv_sec: 0,
        tv_nsec: 0,
    };
    #[cfg(target_os = "macos")]
    let rc = unsafe { libc::clock_gettime(libc::CLOCK_UPTIME_RAW, &mut ts) };
    #[cfg(not(target_os = "macos"))]
    let rc = unsafe { libc::clock_gettime(libc::CLOCK_MONOTONIC, &mut ts) };
    if rc == 0 {
        Some((ts.tv_sec as f64) * 1000.0 + (ts.tv_nsec as f64) / 1_000_000.0)
    } else {
        None
    }
}

#[cfg(not(unix))]
fn read_unix_uptime_ms() -> Option<f64> {
    None
}

pub fn write_automatic_work_marker_atomic(
    path: &Path,
    marker: &AutomaticWorkRunMarkerFile,
) -> std::io::Result<()> {
    let json = serde_json::to_string(marker)
        .map_err(|e| std::io::Error::new(std::io::ErrorKind::InvalidData, e))?;
    let tmp_path = path.with_extension("json.tmp");
    #[cfg(unix)]
    {
        use std::io::Write;
        use std::os::unix::fs::OpenOptionsExt;
        let mut f = fs::OpenOptions::new()
            .write(true)
            .create(true)
            .truncate(true)
            .mode(0o600)
            .open(&tmp_path)?;
        f.write_all(json.as_bytes())?;
    }
    #[cfg(not(unix))]
    {
        fs::write(&tmp_path, json.as_bytes())?;
    }
    fs::rename(&tmp_path, path)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn evicts_group_kills_before_pid_addressed_kills() {
        let mut log = SelfInitiatedTreeKillLog::new();
        log.record(101, "win-kill".to_string(), SelfInitiatedTreeKillScope::WinTaskkillTree, 1000.0);
        for i in 0..MAX_TRACKED_SELF_KILLS {
            log.record(
                200 + i as u32,
                "pty-teardown".to_string(),
                SelfInitiatedTreeKillScope::PosixProcessGroup,
                1100.0 + i as f64,
            );
        }
        let found = log.find(1100.0);
        assert!(found.iter().any(|k| k.pid == 101));
    }

    #[test]
    fn details_prioritize_pid_addressed_and_truncate_cleanly() {
        let mut log = SelfInitiatedTreeKillLog::new();
        log.record(99, "group-a".to_string(), SelfInitiatedTreeKillScope::PosixProcessGroup, 4900.0);
        log.record(88, "win-a".to_string(), SelfInitiatedTreeKillScope::WinTaskkillTree, 4800.0);
        let details = log.details(5000.0);
        assert_eq!(details.self_initiated_tree_kill_count, Some(1));
        assert_eq!(details.self_initiated_group_kill_count, Some(1));
        let summary = details.self_initiated_kills.expect("summary");
        assert!(summary.starts_with("win-taskkill-tree/win-a/pid88"));
    }

    #[test]
    fn unclean_same_boot_pauses_automatic_work() {
        let boot = BootIdentity {
            boot_time_ms: Some(1_000_000.0),
            boot_id: Some("boot-1".to_string()),
        };
        let prev = AutomaticWorkRunMarkerFile {
            schema_version: 1,
            boot: boot.clone(),
            state: AutomaticWorkRunState::Running,
            mode: AutomaticWorkMode::Normal,
        };
        let mode = decide_startup_automatic_work_mode(Some(&prev), &boot, 2_000_000.0);
        assert!(matches!(
            mode,
            AutomaticWorkMode::Paused {
                reason: AutomaticWorkPauseReason::UncleanHostDeath,
                ..
            }
        ));
    }
}
