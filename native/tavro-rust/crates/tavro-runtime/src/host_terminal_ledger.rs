use crate::daemon_health::{ProcessSignalEvidence, inspect_process_signal};
use crate::spawn_admission::{OtherAutomaticWork, recent_automatic_admits};
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};

pub const DEFAULT_MAX_HOST_TERMINALS: usize = 256;
pub const MAX_OVERRIDE_TERMINALS: usize = 4096;
pub const STALE_AFTER_MS: f64 = 5.0 * 60_000.0;
pub const MAX_ADMITS: usize = 64;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HostTerminalShare {
    pub terminals: usize,
    pub automatic_in_flight: usize,
    pub automatic_live: usize,
    pub automatic_admits: Vec<f64>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HostTerminalLedgerEntry {
    pub schema_version: u32,
    pub pid: u32,
    pub updated_at: f64,
    pub terminals: usize,
    pub automatic_in_flight: usize,
    pub automatic_live: usize,
    pub automatic_admits: Vec<f64>,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OtherDaemonsShare {
    pub terminals: usize,
    pub automatic: OtherAutomaticWork,
}

pub fn resolve_max_host_terminals(raw: Option<&str>) -> usize {
    let Some(trimmed) = raw.map(str::trim).filter(|s| !s.is_empty()) else {
        return DEFAULT_MAX_HOST_TERMINALS;
    };
    if !trimmed.bytes().all(|b| b.is_ascii_digit()) {
        return DEFAULT_MAX_HOST_TERMINALS;
    }
    match trimmed.parse::<usize>() {
        Ok(val) if (1..=MAX_OVERRIDE_TERMINALS).contains(&val) => val,
        _ => DEFAULT_MAX_HOST_TERMINALS,
    }
}

pub fn default_host_terminal_ledger_dir(platform: &str, uid: Option<u32>) -> Option<String> {
    if platform == "win32" {
        let tmp = std::env::temp_dir();
        return Some(
            tmp.join("tavro-daemon-host-terminals")
                .to_string_lossy()
                .into_owned(),
        );
    }
    uid.map(|id| format!("/tmp/tavro-daemon-{id}/terminals"))
}

pub fn same_host_terminal_share(a: &HostTerminalShare, b: &HostTerminalShare) -> bool {
    a.terminals == b.terminals
        && a.automatic_in_flight == b.automatic_in_flight
        && a.automatic_live == b.automatic_live
        && a.automatic_admits.len() == b.automatic_admits.len()
        && a.automatic_admits
            .iter()
            .zip(&b.automatic_admits)
            .all(|(x, y)| x == y)
}

pub fn parse_host_terminal_ledger_entry(raw: &str) -> Option<HostTerminalLedgerEntry> {
    let val: serde_json::Value = serde_json::from_str(raw).ok()?;
    let obj = val.as_object()?;
    if obj.get("schemaVersion")?.as_u64()? != 1 {
        return None;
    }
    let pid_u64 = obj.get("pid")?.as_u64()?;
    let pid = u32::try_from(pid_u64).ok()?;
    if pid == 0 {
        return None;
    }
    let terminals_u64 = obj.get("terminals")?.as_u64()?;
    let terminals = usize::try_from(terminals_u64).ok()?;
    let updated_at = obj.get("updatedAt")?.as_f64()?;
    if !updated_at.is_finite() {
        return None;
    }

    let automatic_in_flight = obj
        .get("automaticInFlight")
        .and_then(|v| v.as_u64())
        .and_then(|v| usize::try_from(v).ok())
        .unwrap_or(0);
    let automatic_live = obj
        .get("automaticLive")
        .and_then(|v| v.as_u64())
        .and_then(|v| usize::try_from(v).ok())
        .unwrap_or(0);

    let mut admits = obj
        .get("automaticAdmits")
        .and_then(|v| v.as_array())
        .map(|arr| {
            arr.iter()
                .filter_map(|v| v.as_f64().filter(|f| f.is_finite()))
                .collect::<Vec<_>>()
        })
        .unwrap_or_default();
    if admits.len() > MAX_ADMITS {
        let start = admits.len() - MAX_ADMITS;
        admits = admits.split_off(start);
    }

    Some(HostTerminalLedgerEntry {
        schema_version: 1,
        pid,
        updated_at,
        terminals,
        automatic_in_flight,
        automatic_live,
        automatic_admits: admits,
    })
}

pub fn default_process_alive(pid: u32) -> bool {
    matches!(
        inspect_process_signal(pid),
        ProcessSignalEvidence::Occupied | ProcessSignalEvidence::PermissionDenied
    )
}

#[derive(Debug)]
pub struct HostTerminalLedger {
    dir: Option<PathBuf>,
    max_terminals: usize,
    pid: u32,
    published: Option<HostTerminalShare>,
}

impl HostTerminalLedger {
    pub fn new(dir: Option<PathBuf>, max_terminals: usize, pid: u32) -> Self {
        Self {
            dir,
            max_terminals,
            pid,
            published: None,
        }
    }

    pub fn max_terminals(&self) -> usize {
        self.max_terminals
    }

    pub fn try_reserve(
        &mut self,
        own: &HostTerminalShare,
        maximum: Option<usize>,
        now_ms: f64,
    ) -> bool {
        let cap = maximum.unwrap_or(self.max_terminals);
        if own.terminals + 1 > cap {
            return false;
        }
        let mut reserved = own.clone();
        reserved.terminals += 1;
        self.write(&reserved, now_ms);
        let others = self.read_others(now_ms, default_process_alive);
        if reserved.terminals + others.terminals <= cap {
            return true;
        }
        self.write(own, now_ms);
        false
    }

    pub fn publish(&mut self, own: &HostTerminalShare, now_ms: f64) {
        if self
            .published
            .as_ref()
            .is_none_or(|prev| !same_host_terminal_share(prev, own))
        {
            self.write(own, now_ms);
        }
    }

    pub fn close(&mut self) {
        if let Some(path) = self.entry_path() {
            let _ = fs::remove_file(path);
        }
        self.published = None;
    }

    fn entry_path(&self) -> Option<PathBuf> {
        self.dir
            .as_ref()
            .map(|d| d.join(format!("{}.json", self.pid)))
    }

    fn write(&mut self, share: &HostTerminalShare, now_ms: f64) {
        self.published = Some(share.clone());
        let Some(dir) = self.dir.as_ref() else {
            return;
        };
        if fs::create_dir_all(dir).is_err() {
            return;
        }
        let path = dir.join(format!("{}.json", self.pid));
        let tmp_path = dir.join(format!("{}.json.tmp", self.pid));
        let entry = HostTerminalLedgerEntry {
            schema_version: 1,
            pid: self.pid,
            updated_at: now_ms,
            terminals: share.terminals,
            automatic_in_flight: share.automatic_in_flight,
            automatic_live: share.automatic_live,
            automatic_admits: recent_automatic_admits(&share.automatic_admits, now_ms),
        };
        if let Ok(json) = serde_json::to_string(&entry)
            && write_private_atomic(&tmp_path, &path, json.as_bytes()).is_err()
        {
            let _ = fs::remove_file(&tmp_path);
        }
    }

    pub fn read_others<F>(&self, now_ms: f64, is_alive: F) -> OtherDaemonsShare
    where
        F: Fn(u32) -> bool,
    {
        let Some(dir) = self.dir.as_ref() else {
            return OtherDaemonsShare::default();
        };
        let Ok(entries) = fs::read_dir(dir) else {
            return OtherDaemonsShare::default();
        };
        let mut total = OtherDaemonsShare::default();
        for dir_entry in entries.flatten() {
            let file_name = dir_entry.file_name();
            let Some(name) = file_name.to_str() else {
                continue;
            };
            let Some(pid_str) = name.strip_suffix(".json") else {
                continue;
            };
            if pid_str.is_empty() || !pid_str.bytes().all(|b| b.is_ascii_digit()) {
                continue;
            }
            let Ok(file_pid) = pid_str.parse::<u32>() else {
                continue;
            };
            if file_pid == self.pid {
                continue;
            }
            let path = dir_entry.path();
            let Ok(contents) = fs::read_to_string(&path) else {
                continue;
            };
            let Some(entry) = parse_host_terminal_ledger_entry(&contents) else {
                continue;
            };
            if entry.pid != file_pid {
                continue;
            }
            if !is_alive(entry.pid) {
                let _ = fs::remove_file(&path);
                continue;
            }
            if now_ms - entry.updated_at > STALE_AFTER_MS {
                continue;
            }
            total.terminals += entry.terminals;
            total.automatic.in_flight += entry.automatic_in_flight;
            total.automatic.live += entry.automatic_live;
            total
                .automatic
                .admits
                .extend(recent_automatic_admits(&entry.automatic_admits, now_ms));
        }
        total
    }
}

fn write_private_atomic(tmp_path: &Path, target_path: &Path, bytes: &[u8]) -> std::io::Result<()> {
    #[cfg(unix)]
    {
        use std::io::Write;
        use std::os::unix::fs::OpenOptionsExt;
        let mut file = fs::OpenOptions::new()
            .write(true)
            .create(true)
            .truncate(true)
            .mode(0o600)
            .open(tmp_path)?;
        file.write_all(bytes)?;
    }
    #[cfg(not(unix))]
    {
        fs::write(tmp_path, bytes)?;
    }
    fs::rename(tmp_path, target_path)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn resolves_max_host_terminals_within_bounds() {
        assert_eq!(resolve_max_host_terminals(None), DEFAULT_MAX_HOST_TERMINALS);
        assert_eq!(resolve_max_host_terminals(Some("0")), DEFAULT_MAX_HOST_TERMINALS);
        assert_eq!(resolve_max_host_terminals(Some("9999")), DEFAULT_MAX_HOST_TERMINALS);
        assert_eq!(resolve_max_host_terminals(Some("abc")), DEFAULT_MAX_HOST_TERMINALS);
        assert_eq!(resolve_max_host_terminals(Some("512")), 512);
    }

    #[test]
    fn parse_entry_bounds_admits_to_max_64() {
        let admits: Vec<f64> = (1..=80).map(|i| i as f64 * 100.0).collect();
        let json = serde_json::json!({
            "schemaVersion": 1,
            "pid": 42,
            "updatedAt": 10000.0,
            "terminals": 3,
            "automaticAdmits": admits,
        })
        .to_string();
        let entry = parse_host_terminal_ledger_entry(&json).expect("should parse");
        assert_eq!(entry.automatic_admits.len(), MAX_ADMITS);
        assert_eq!(entry.automatic_admits[0], 1700.0);
        assert_eq!(entry.automatic_in_flight, 0);
        assert_eq!(entry.automatic_live, 0);
    }

    #[test]
    fn ledger_read_others_filters_stale_and_dead() {
        let dir = tempfile::tempdir().expect("tempdir");
        let ledger = HostTerminalLedger::new(Some(dir.path().to_path_buf()), 10, 100);
        fs::write(
            dir.path().join("101.json"),
            r#"{"schemaVersion":1,"pid":101,"updatedAt":9500,"terminals":3,"automaticInFlight":1,"automaticLive":2,"automaticAdmits":[9000]}"#,
        )
        .unwrap();
        fs::write(
            dir.path().join("102.json"),
            r#"{"schemaVersion":1,"pid":102,"updatedAt":1000,"terminals":5}"#,
        )
        .unwrap();
        fs::write(
            dir.path().join("103.json"),
            r#"{"schemaVersion":1,"pid":103,"updatedAt":9500,"terminals":4}"#,
        )
        .unwrap();
        let others = ledger.read_others(9_500.0 + STALE_AFTER_MS, |pid| pid != 103);
        assert_eq!(others.terminals, 3);
        assert_eq!(others.automatic.in_flight, 1);
        assert_eq!(others.automatic.live, 2);
        assert!(!dir.path().join("103.json").exists());
    }
}
