use chrono::{Local, NaiveDateTime, TimeZone};
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet, VecDeque};
use thiserror::Error;

#[derive(Debug, Error, PartialEq, Eq)]
pub enum ProcessTableError {
    #[error("Descendant process table is unreadable")]
    UnreadableTable,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProcessTableRow {
    pub pid: u32,
    pub ppid: u32,
    pub pgid: u32,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub tpgid: Option<i64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub zombie: Option<bool>,
    pub started_at: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PosixProcessIdentity {
    pub pid: u32,
    pub started_at: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DescendantSnapshot {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub root: Option<PosixProcessIdentity>,
    pub root_pgid: Option<u32>,
    pub descendants: Vec<ProcessTableRow>,
    pub captured_at_ms: i64,
}

const WEEKDAYS: [&str; 7] = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

fn is_valid_lstart(s: &str) -> bool {
    let Some(first_word) = s.split_whitespace().next() else {
        return false;
    };
    if !WEEKDAYS.contains(&first_word) {
        return false;
    }
    parse_lstart_ms(s).is_some()
}

pub fn parse_lstart_ms(started_at: &str) -> Option<i64> {
    let trimmed = started_at.trim();
    let (weekday, rest) = trimmed.split_once(char::is_whitespace)?;
    if !WEEKDAYS.contains(&weekday) {
        return None;
    }
    let date_part = rest.trim_start();
    let naive = NaiveDateTime::parse_from_str(date_part, "%b %e %H:%M:%S %Y")
        .or_else(|_| NaiveDateTime::parse_from_str(date_part, "%b %d %H:%M:%S %Y"))
        .ok()?;
    let dt = Local.from_local_datetime(&naive).earliest()?;
    Some(dt.timestamp_millis())
}

pub fn has_unambiguous_start_time(started_at: &str, captured_at_ms: i64) -> bool {
    let Some(started_at_ms) = parse_lstart_ms(started_at) else {
        return false;
    };
    let capture_second_ms = captured_at_ms.div_euclid(1_000) * 1_000;
    started_at_ms < capture_second_ms
}

/// Parses POSIX `ps` output (`pid=,ppid=,pgid=,tpgid=,stat=,lstart=` when `with_stat` is true).
pub fn parse_process_table(
    ps_output: &str,
    with_stat: bool,
) -> Result<Vec<ProcessTableRow>, ProcessTableError> {
    let mut rows = Vec::new();
    for raw_line in ps_output.lines() {
        let line = raw_line.trim();
        if line.is_empty() {
            continue;
        }
        if with_stat {
            let mut parts = split_leading_tokens(line, 5);
            let (Some(pid_s), Some(ppid_s), Some(pgid_s), Some(tpgid_s), Some(stat_s), Some(rest)) = (
                parts.next(),
                parts.next(),
                parts.next(),
                parts.next(),
                parts.next(),
                parts.remainder(),
            ) else {
                return Err(ProcessTableError::UnreadableTable);
            };
            let (Ok(pid), Ok(ppid), Ok(pgid), Ok(tpgid)) = (
                pid_s.parse::<u32>(),
                ppid_s.parse::<u32>(),
                pgid_s.parse::<u32>(),
                tpgid_s.parse::<i64>(),
            ) else {
                return Err(ProcessTableError::UnreadableTable);
            };
            let started_at = rest.trim();
            if started_at.is_empty() || !is_valid_lstart(started_at) {
                return Err(ProcessTableError::UnreadableTable);
            }
            rows.push(ProcessTableRow {
                pid,
                ppid,
                pgid,
                tpgid: Some(tpgid),
                zombie: if stat_s.starts_with('Z') {
                    Some(true)
                } else {
                    None
                },
                started_at: started_at.to_string(),
            });
        } else {
            let mut parts = split_leading_tokens(line, 4);
            let (Some(pid_s), Some(ppid_s), Some(pgid_s)) =
                (parts.next(), parts.next(), parts.next())
            else {
                continue;
            };
            let (Ok(pid), Ok(ppid), Ok(pgid)) = (
                pid_s.parse::<u32>(),
                ppid_s.parse::<u32>(),
                pgid_s.parse::<u32>(),
            ) else {
                continue;
            };
            let fourth = parts.next();
            let (tpgid, started_at) = match fourth {
                Some(tok) if tok.parse::<i64>().is_ok() => {
                    let rem = parts.remainder().unwrap_or("").trim();
                    (Some(tok.parse::<i64>().unwrap()), rem)
                }
                Some(tok) => {
                    // Fourth token is already the start of lstart; reconstruct from tok.
                    let offset = tok.as_ptr() as usize - line.as_ptr() as usize;
                    (None, line[offset..].trim())
                }
                None => continue,
            };
            if started_at.is_empty() {
                continue;
            }
            rows.push(ProcessTableRow {
                pid,
                ppid,
                pgid,
                tpgid,
                zombie: None,
                started_at: started_at.to_string(),
            });
        }
    }
    Ok(rows)
}

struct LeadingTokens<'a> {
    src: &'a str,
    pos: usize,
    max_tokens: usize,
    emitted: usize,
}

fn split_leading_tokens(src: &str, max_tokens: usize) -> LeadingTokens<'_> {
    LeadingTokens {
        src,
        pos: 0,
        max_tokens,
        emitted: 0,
    }
}

impl<'a> LeadingTokens<'a> {
    fn next(&mut self) -> Option<&'a str> {
        if self.emitted >= self.max_tokens {
            return None;
        }
        let bytes = self.src.as_bytes();
        while self.pos < bytes.len() && bytes[self.pos].is_ascii_whitespace() {
            self.pos += 1;
        }
        if self.pos >= bytes.len() {
            return None;
        }
        let start = self.pos;
        while self.pos < bytes.len() && !bytes[self.pos].is_ascii_whitespace() {
            self.pos += 1;
        }
        self.emitted += 1;
        Some(&self.src[start..self.pos])
    }

    fn remainder(&self) -> Option<&'a str> {
        let rest = self.src[self.pos..].trim();
        if rest.is_empty() { None } else { Some(rest) }
    }
}

/// Collects live descendant rows under `root_pid` using BFS, guarding against duplicate root rows,
/// zombie roots, and cyclic `ppid` links.
pub fn collect_descendant_rows(
    root_pid: u32,
    table: &[ProcessTableRow],
    captured_at_ms: i64,
) -> DescendantSnapshot {
    let mut children_by_ppid: HashMap<u32, Vec<ProcessTableRow>> = HashMap::new();
    let mut root_row: Option<&ProcessTableRow> = None;
    let mut duplicate_root = false;

    for row in table {
        if row.pid == root_pid {
            if root_row.is_some() {
                duplicate_root = true;
            } else {
                root_row = Some(row);
            }
            continue;
        }
        children_by_ppid
            .entry(row.ppid)
            .or_default()
            .push(row.clone());
    }

    let Some(root) = root_row.filter(|_| !duplicate_root) else {
        return DescendantSnapshot {
            root: None,
            root_pgid: None,
            descendants: Vec::new(),
            captured_at_ms,
        };
    };

    if root.zombie == Some(true) {
        return DescendantSnapshot {
            root: None,
            root_pgid: Some(root.pgid),
            descendants: Vec::new(),
            captured_at_ms,
        };
    }

    let mut descendants = Vec::new();
    let mut queue = VecDeque::new();
    let mut visited = HashSet::new();
    queue.push_back(root_pid);
    visited.insert(root_pid);

    while let Some(pid) = queue.pop_front() {
        if let Some(children) = children_by_ppid.get(&pid) {
            for child in children {
                if visited.insert(child.pid) {
                    descendants.push(child.clone());
                    queue.push_back(child.pid);
                }
            }
        }
    }

    DescendantSnapshot {
        root: Some(PosixProcessIdentity {
            pid: root.pid,
            started_at: root.started_at.clone(),
        }),
        root_pgid: Some(root.pgid),
        descendants,
        captured_at_ms,
    }
}

/// Field 6 (`session`) of `/proc/<pid>/stat`, read past the parenthesised `comm`.
pub fn parse_linux_proc_stat_session_id(stat: &str) -> Option<u32> {
    let closing = stat.rfind(')')?;
    let after = stat[closing + 1..].trim();
    let session_str = after.split_whitespace().nth(3)?;
    let session = session_str.parse::<u32>().ok()?;
    if session > 0 { Some(session) } else { None }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_stat_process_table_and_collects_descendants() {
        let sample = "\
  100     1   100   100 Ss   Mon Dec 12 10:00:00 2026
  101   100   101   101 S+   Mon Dec 12 10:00:01 2026
  102   101   101   101 S+   Mon Dec 12 10:00:02 2026
  200     1   200    -1 Ss   Mon Dec 12 10:00:00 2026
";
        let rows = parse_process_table(sample, true).expect("valid table");
        assert_eq!(rows.len(), 4);
        let snap = collect_descendant_rows(100, &rows, 1_800_000_000_000);
        assert_eq!(snap.root_pgid, Some(100));
        assert_eq!(snap.descendants.len(), 2);
        assert_eq!(snap.descendants[0].pid, 101);
        assert_eq!(snap.descendants[1].pid, 102);
    }

    #[test]
    fn rejects_missing_stat_column_when_stat_required() {
        let bad = "  100     1   100   100 Mon Dec 12 10:00:00 2026\n";
        assert_eq!(
            parse_process_table(bad, true),
            Err(ProcessTableError::UnreadableTable)
        );
    }

    #[test]
    fn zombie_root_returns_pgid_with_empty_descendants() {
        let sample = "\
  100     1   100   100 Z    Mon Dec 12 10:00:00 2026
  101   100   101   101 S    Mon Dec 12 10:00:01 2026
";
        let rows = parse_process_table(sample, true).expect("valid table");
        let snap = collect_descendant_rows(100, &rows, 1_800_000_000_000);
        assert!(snap.root.is_none());
        assert_eq!(snap.root_pgid, Some(100));
        assert!(snap.descendants.is_empty());
    }

    #[test]
    fn parses_linux_proc_stat_session_id_with_spaces_in_comm() {
        let stat = "1234 (my (weird) proc) S 1 1200 999 34816 1200";
        assert_eq!(parse_linux_proc_stat_session_id(stat), Some(999));
    }
}
