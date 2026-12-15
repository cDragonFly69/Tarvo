use crate::process_tree::read_fresh_process_table;
use crate::spawn_admission::HostPressureLevel;
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};

pub const MAX_REPORTED_TRIPS: usize = 5;
const HOST_KEY: &str = "";

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProcessRow {
    pub pid: u32,
    pub ppid: u32,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProcessGrowthSample {
    pub at_ms: f64,
    pub host_descendants: Option<usize>,
    pub scopes: HashMap<String, usize>,
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProcessGrowthLimits {
    pub host_elevated_descendants: usize,
    pub growth_per_second: f64,
    pub sustain_ms: f64,
    pub min_rising_samples: usize,
}

impl Default for ProcessGrowthLimits {
    fn default() -> Self {
        Self {
            host_elevated_descendants: 1500,
            growth_per_second: 40.0,
            sustain_ms: 10_000.0,
            min_rising_samples: 3,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProcessGrowthTrip {
    pub scope_id: Option<String>,
    pub descendants: usize,
    pub growth_per_second: i64,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct RisingStreak {
    pub since: f64,
    pub samples: usize,
}

#[derive(Debug, Clone, Default)]
pub struct ProcessGrowthState {
    pub previous: Option<ProcessGrowthSample>,
    pub streaks: HashMap<String, RisingStreak>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProcessGrowthVerdict {
    pub level: HostPressureLevel,
    pub trips: Vec<ProcessGrowthTrip>,
    pub rising: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionRootSpec {
    pub session_id: String,
    pub pid: Option<u32>,
}

fn growth_rate(previous: Option<usize>, current: usize, elapsed_ms: f64) -> f64 {
    let Some(prev) = previous else {
        return 0.0;
    };
    if elapsed_ms <= 0.0 {
        return 0.0;
    }
    ((current as f64 - prev as f64) * 1000.0) / elapsed_ms
}

pub fn evaluate_process_growth(
    state: &mut ProcessGrowthState,
    sample: ProcessGrowthSample,
    limits: &ProcessGrowthLimits,
) -> ProcessGrowthVerdict {
    let Some(host_descendants) = sample.host_descendants else {
        return ProcessGrowthVerdict {
            level: HostPressureLevel::Unknown,
            trips: Vec::new(),
            rising: !state.streaks.is_empty(),
        };
    };

    let elapsed_ms = state
        .previous
        .as_ref()
        .map_or(0.0, |prev| sample.at_ms - prev.at_ms);
    let mut trips = Vec::new();
    let mut growing = false;

    let mut observe = |key: &str, before: Option<usize>, current: usize| {
        let rate = growth_rate(before, current, elapsed_ms);
        if rate < limits.growth_per_second {
            state.streaks.remove(key);
            return;
        }
        growing = true;
        let streak = state
            .streaks
            .entry(key.to_string())
            .or_insert(RisingStreak {
                since: state.previous.as_ref().map_or(sample.at_ms, |p| p.at_ms),
                samples: 0,
            });
        streak.samples += 1;
        if streak.samples >= limits.min_rising_samples
            && sample.at_ms - streak.since >= limits.sustain_ms
        {
            trips.push(ProcessGrowthTrip {
                scope_id: if key == HOST_KEY {
                    None
                } else {
                    Some(key.to_string())
                },
                descendants: current,
                growth_per_second: rate.round() as i64,
            });
        }
    };

    let prev_host = state
        .previous
        .as_ref()
        .and_then(|prev| prev.host_descendants);
    observe(HOST_KEY, prev_host, host_descendants);

    for (scope_id, &count) in &sample.scopes {
        let prev_scope = state
            .previous
            .as_ref()
            .and_then(|prev| prev.scopes.get(scope_id).copied());
        observe(scope_id, prev_scope, count);
    }

    state
        .streaks
        .retain(|key, _| key == HOST_KEY || sample.scopes.contains_key(key));

    state.previous = Some(sample);

    if !trips.is_empty() {
        trips.sort_by_key(|a| std::cmp::Reverse(a.growth_per_second));
        trips.truncate(MAX_REPORTED_TRIPS);
        return ProcessGrowthVerdict {
            level: HostPressureLevel::Critical,
            trips,
            rising: true,
        };
    }

    let level = if growing || host_descendants >= limits.host_elevated_descendants {
        HostPressureLevel::Elevated
    } else {
        HostPressureLevel::Ok
    };

    ProcessGrowthVerdict {
        level,
        trips,
        rising: growing,
    }
}

pub fn count_descendants_by_root(
    rows: &[ProcessRow],
    roots: &[u32],
    skip: &HashSet<u32>,
) -> HashMap<u32, usize> {
    let mut children: HashMap<u32, Vec<u32>> = HashMap::new();
    for row in rows {
        if row.pid == row.ppid {
            continue;
        }
        children.entry(row.ppid).or_default().push(row.pid);
    }

    let mut counts = HashMap::with_capacity(roots.len());
    for &root in roots {
        let mut count = 0usize;
        let mut seen = HashSet::new();
        seen.insert(root);
        let mut stack = children.get(&root).cloned().unwrap_or_default();
        while let Some(pid) = stack.pop() {
            if !seen.insert(pid) || skip.contains(&pid) {
                continue;
            }
            count += 1;
            if let Some(grandchildren) = children.get(&pid) {
                stack.extend_from_slice(grandchildren);
            }
        }
        counts.insert(root, count);
    }
    counts
}

pub fn sample_os_process_growth(
    state: &mut ProcessGrowthState,
    root_pid: u32,
    sessions: &[SessionRootSpec],
    skip_roots: &HashSet<u32>,
    limits: &ProcessGrowthLimits,
    now_ms: f64,
) -> ProcessGrowthVerdict {
    let active_sessions: Vec<&SessionRootSpec> =
        sessions.iter().filter(|s| s.pid.is_some()).collect();
    if active_sessions.is_empty() {
        return ProcessGrowthVerdict {
            level: HostPressureLevel::Ok,
            trips: Vec::new(),
            rising: false,
        };
    }

    let rows: Option<Vec<ProcessRow>> = read_fresh_process_table(5_000).ok().map(|(table, _)| {
        table
            .into_iter()
            .map(|row| ProcessRow {
                pid: row.pid,
                ppid: row.ppid,
            })
            .collect()
    });

    let (host_descendants, scopes) = match rows {
        Some(ref rows) => {
            let mut roots = Vec::with_capacity(1 + active_sessions.len());
            roots.push(root_pid);
            for session in &active_sessions {
                roots.push(session.pid.unwrap_or(0));
            }
            let counts = count_descendants_by_root(rows, &roots, skip_roots);
            let host = counts.get(&root_pid).copied().unwrap_or(0);
            let mut scope_map = HashMap::with_capacity(active_sessions.len());
            for session in &active_sessions {
                let count = counts.get(&session.pid.unwrap_or(0)).copied().unwrap_or(0);
                scope_map.insert(session.session_id.clone(), count);
            }
            (Some(host), scope_map)
        }
        None => (None, HashMap::new()),
    };

    evaluate_process_growth(
        state,
        ProcessGrowthSample {
            at_ms: now_ms,
            host_descendants,
            scopes,
        },
        limits,
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sustained_growth_trips_after_min_samples_and_sustain_ms() {
        let mut state = ProcessGrowthState::default();
        let limits = ProcessGrowthLimits {
            host_elevated_descendants: 1500,
            growth_per_second: 40.0,
            sustain_ms: 10_000.0,
            min_rising_samples: 3,
        };

        let v1 = evaluate_process_growth(
            &mut state,
            ProcessGrowthSample {
                at_ms: 0.0,
                host_descendants: Some(10),
                scopes: HashMap::new(),
            },
            &limits,
        );
        assert_eq!(v1.level, HostPressureLevel::Ok);

        let v2 = evaluate_process_growth(
            &mut state,
            ProcessGrowthSample {
                at_ms: 4_000.0,
                host_descendants: Some(250),
                scopes: HashMap::new(),
            },
            &limits,
        );
        assert_eq!(v2.level, HostPressureLevel::Elevated);
        assert!(v2.rising);

        let v3 = evaluate_process_growth(
            &mut state,
            ProcessGrowthSample {
                at_ms: 8_000.0,
                host_descendants: Some(500),
                scopes: HashMap::new(),
            },
            &limits,
        );
        assert_eq!(v3.level, HostPressureLevel::Elevated);

        let v4 = evaluate_process_growth(
            &mut state,
            ProcessGrowthSample {
                at_ms: 11_000.0,
                host_descendants: Some(700),
                scopes: HashMap::new(),
            },
            &limits,
        );
        assert_eq!(v4.level, HostPressureLevel::Critical);
        assert_eq!(v4.trips.len(), 1);
        assert_eq!(v4.trips[0].scope_id, None);
    }

    #[test]
    fn count_descendants_skips_excluded_subtrees_and_cycles() {
        let rows = vec![
            ProcessRow { pid: 10, ppid: 1 },
            ProcessRow { pid: 11, ppid: 10 },
            ProcessRow { pid: 12, ppid: 11 },
            ProcessRow { pid: 20, ppid: 10 },
            ProcessRow { pid: 21, ppid: 20 },
        ];
        let mut skip = HashSet::new();
        skip.insert(20);
        let counts = count_descendants_by_root(&rows, &[10], &skip);
        assert_eq!(counts.get(&10).copied(), Some(2));
    }
}
