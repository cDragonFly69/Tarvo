use serde::{Deserialize, Serialize};

pub const MIN_PROCESS_CEILING: u64 = 64;
pub const REQUIRED_CONSECUTIVE_REJECTIONS: u32 = 3;

pub fn daemon_scope_unit_name(launch_nonce: &str) -> String {
    let sanitized: String = launch_nonce
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || matches!(c, ':' | '_' | '.' | '-') {
                c
            } else {
                '-'
            }
        })
        .collect();
    format!("tavro-daemon-{sanitized}.scope")
}

pub fn terminal_slice_name(launch_id: &str) -> String {
    let sanitized: String = launch_id
        .chars()
        .map(|c| if c.is_ascii_alphanumeric() { c } else { '_' })
        .collect();
    format!("tavro_ptys_{sanitized}.slice")
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum ProcessCeilingParse {
    Off,
    Limit { limit: u64 },
    Invalid,
}

pub fn parse_pty_process_ceiling(raw: Option<&str>) -> ProcessCeilingParse {
    let Some(raw) = raw else {
        return ProcessCeilingParse::Off;
    };
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed == "0" {
        return ProcessCeilingParse::Off;
    }
    match trimmed.parse::<u64>() {
        Ok(limit) if limit >= MIN_PROCESS_CEILING => ProcessCeilingParse::Limit { limit },
        _ => ProcessCeilingParse::Invalid,
    }
}

pub fn cgroup_path_from_proc_line(line: &str) -> &str {
    let mut parts = line.splitn(3, ':');
    let _ = parts.next();
    let _ = parts.next();
    parts.next().unwrap_or("").trim()
}

pub fn cgroup_is_inside_user_manager(contents: &str, uid: u32) -> bool {
    let unit = format!("/user@{uid}.service");
    let unit_slash = format!("{unit}/");
    contents.lines().any(|line| {
        let path = cgroup_path_from_proc_line(line);
        path.ends_with(&unit) || path.contains(&unit_slash)
    })
}

pub fn check_scope_unit_ownership(contents: &str, unit: &str) -> bool {
    let suffix = format!("/{unit}");
    contents.lines().any(|line| {
        let trimmed = line.trim();
        (trimmed.starts_with("0::") || trimmed.contains(":name=systemd:"))
            && trimmed.ends_with(&suffix)
    })
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LoginSessionWatchTiming {
    pub periodic_probe_ms: u64,
    pub rejection_recheck_ms: u64,
    pub minimum_rejection_span_ms: u64,
    pub pty_exit_debounce_ms: u64,
    pub client_activity_min_gap_ms: u64,
    pub min_probe_gap_ms: u64,
}

impl Default for LoginSessionWatchTiming {
    fn default() -> Self {
        Self {
            periodic_probe_ms: 120_000,
            rejection_recheck_ms: 10_000,
            minimum_rejection_span_ms: 120_000,
            pty_exit_debounce_ms: 2_000,
            client_activity_min_gap_ms: 30_000,
            min_probe_gap_ms: 5_000,
        }
    }
}

#[derive(Debug, Clone, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum LoginSessionWatchEvent {
    #[serde(rename_all = "camelCase")]
    Start { now_ms: u64 },
    #[serde(rename_all = "camelCase")]
    PtyExit { now_ms: u64 },
    #[serde(rename_all = "camelCase")]
    ClientActivity { now_ms: u64 },
    #[serde(rename_all = "camelCase")]
    ProbeTick {
        trigger: String,
        scheduled_at_ms: Option<u64>,
        now_ms: u64,
    },
    #[serde(rename_all = "camelCase")]
    ProbeResult {
        trigger: String,
        started_at_ms: u64,
        now_ms: u64,
        outcome_present: bool,
        conclusive: bool,
        ok: bool,
        resolver_health: String,
    },
    Stop,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "action", rename_all = "snake_case")]
pub enum LoginSessionWatchDecision {
    #[serde(rename_all = "camelCase")]
    RunProbe { trigger: String },
    #[serde(rename_all = "camelCase")]
    ScheduleProbe { delay_ms: u64, trigger: String },
    #[serde(rename_all = "camelCase")]
    ScheduleDebounce { delay_ms: u64 },
    #[serde(rename_all = "camelCase")]
    Retire {
        cause: String,
        rejections: u32,
        resolver_health: String,
    },
    #[serde(rename_all = "camelCase")]
    Disable { trigger: String },
    Noop,
}

#[derive(Debug, Clone)]
pub struct MacosLoginSessionWatchState {
    timing: LoginSessionWatchTiming,
    armed: bool,
    consecutive_rejections: u32,
    first_rejection_at_ms: Option<u64>,
    last_probe_started_at_ms: Option<u64>,
    probe_in_flight: bool,
    stopped: bool,
    retired: bool,
    scheduled_probe_at_ms: Option<u64>,
    pending_probe_trigger: Option<String>,
}

impl MacosLoginSessionWatchState {
    pub fn new(timing: LoginSessionWatchTiming) -> Self {
        Self {
            timing,
            armed: false,
            consecutive_rejections: 0,
            first_rejection_at_ms: None,
            last_probe_started_at_ms: None,
            probe_in_flight: false,
            stopped: false,
            retired: false,
            scheduled_probe_at_ms: None,
            pending_probe_trigger: None,
        }
    }

    pub fn step(&mut self, event: LoginSessionWatchEvent) -> Vec<LoginSessionWatchDecision> {
        if self.stopped || self.retired {
            return vec![LoginSessionWatchDecision::Noop];
        }
        match event {
            LoginSessionWatchEvent::Stop => {
                self.stopped = true;
                self.probe_in_flight = false;
                self.scheduled_probe_at_ms = None;
                self.pending_probe_trigger = None;
                vec![LoginSessionWatchDecision::Noop]
            }
            LoginSessionWatchEvent::Start { now_ms } => {
                self.try_run_probe("startup", None, now_ms)
            }
            LoginSessionWatchEvent::PtyExit { .. } => {
                vec![LoginSessionWatchDecision::ScheduleDebounce {
                    delay_ms: self.timing.pty_exit_debounce_ms,
                }]
            }
            LoginSessionWatchEvent::ClientActivity { now_ms } => {
                if self.probe_in_flight {
                    if self.armed {
                        self.retain_pending_probe("client-hello");
                    }
                    return vec![LoginSessionWatchDecision::Noop];
                }
                if let Some(last) = self.last_probe_started_at_ms {
                    let elapsed = now_ms.saturating_sub(last);
                    if elapsed < self.timing.client_activity_min_gap_ms {
                        let delay = self.timing.client_activity_min_gap_ms - elapsed;
                        return self.schedule_probe_no_later_than(delay, "client-hello", now_ms);
                    }
                }
                self.try_run_probe("client-hello", None, now_ms)
            }
            LoginSessionWatchEvent::ProbeTick {
                trigger,
                scheduled_at_ms,
                now_ms,
            } => {
                self.scheduled_probe_at_ms = None;
                self.try_run_probe(&trigger, scheduled_at_ms, now_ms)
            }
            LoginSessionWatchEvent::ProbeResult {
                trigger,
                started_at_ms,
                now_ms,
                outcome_present,
                conclusive,
                ok,
                resolver_health,
            } => self.handle_probe_result(
                &trigger,
                started_at_ms,
                now_ms,
                outcome_present,
                conclusive,
                ok,
                &resolver_health,
            ),
        }
    }

    fn probe_gap_ms(&self, trigger: &str) -> u64 {
        if trigger == "client-hello" {
            self.timing.client_activity_min_gap_ms
        } else {
            self.timing.min_probe_gap_ms
        }
    }

    fn retain_pending_probe(&mut self, trigger: &str) {
        let should_replace = match &self.pending_probe_trigger {
            None => true,
            Some(existing) => self.probe_gap_ms(trigger) < self.probe_gap_ms(existing),
        };
        if should_replace {
            self.pending_probe_trigger = Some(trigger.to_string());
        }
    }

    fn schedule_probe(
        &mut self,
        delay_ms: u64,
        trigger: &str,
        now_ms: u64,
    ) -> Vec<LoginSessionWatchDecision> {
        self.scheduled_probe_at_ms = Some(now_ms.saturating_add(delay_ms));
        vec![LoginSessionWatchDecision::ScheduleProbe {
            delay_ms,
            trigger: trigger.to_string(),
        }]
    }

    fn schedule_probe_no_later_than(
        &mut self,
        delay_ms: u64,
        trigger: &str,
        now_ms: u64,
    ) -> Vec<LoginSessionWatchDecision> {
        let requested_at_ms = now_ms.saturating_add(delay_ms);
        if self.consecutive_rejections > 0 && self.scheduled_probe_at_ms.is_some() {
            return vec![LoginSessionWatchDecision::Noop];
        }
        if let Some(scheduled_at) = self.scheduled_probe_at_ms
            && scheduled_at <= requested_at_ms
        {
            return vec![LoginSessionWatchDecision::Noop];
        }
        self.schedule_probe(delay_ms, trigger, now_ms)
    }

    fn reset_rejection_window_after_gap(&mut self, gap_ms: u64) -> bool {
        if self.consecutive_rejections == 0 || gap_ms <= self.timing.min_probe_gap_ms * 3 {
            return false;
        }
        self.consecutive_rejections = 0;
        self.first_rejection_at_ms = None;
        true
    }

    fn try_run_probe(
        &mut self,
        trigger: &str,
        scheduled_at_ms: Option<u64>,
        now_ms: u64,
    ) -> Vec<LoginSessionWatchDecision> {
        if self.probe_in_flight {
            self.retain_pending_probe(trigger);
            return vec![LoginSessionWatchDecision::Noop];
        }
        if self.consecutive_rejections > 0 && scheduled_at_ms.is_none() {
            return vec![LoginSessionWatchDecision::Noop];
        }
        let timer_gap_ms = scheduled_at_ms
            .map(|s| now_ms.saturating_sub(s))
            .unwrap_or(0);
        self.reset_rejection_window_after_gap(timer_gap_ms);

        if trigger != "startup"
            && let Some(last) = self.last_probe_started_at_ms
        {
            let elapsed = now_ms.saturating_sub(last);
            if elapsed < self.timing.min_probe_gap_ms {
                return self.schedule_probe_no_later_than(
                    self.timing.min_probe_gap_ms - elapsed,
                    trigger,
                    now_ms,
                );
            }
        }
        self.probe_in_flight = true;
        self.last_probe_started_at_ms = Some(now_ms);
        vec![LoginSessionWatchDecision::RunProbe {
            trigger: trigger.to_string(),
        }]
    }

    #[allow(clippy::too_many_arguments)]
    fn handle_probe_result(
        &mut self,
        trigger: &str,
        started_at_ms: u64,
        now_ms: u64,
        outcome_present: bool,
        conclusive: bool,
        ok: bool,
        resolver_health: &str,
    ) -> Vec<LoginSessionWatchDecision> {
        self.probe_in_flight = false;
        let probe_gap_ms = now_ms.saturating_sub(started_at_ms);
        let rebased = self.reset_rejection_window_after_gap(probe_gap_ms);

        let mut decisions = if !outcome_present {
            self.stopped = true;
            vec![LoginSessionWatchDecision::Disable {
                trigger: trigger.to_string(),
            }]
        } else if !conclusive {
            self.schedule_probe(self.timing.periodic_probe_ms, "periodic", now_ms)
        } else if ok {
            self.armed = true;
            self.consecutive_rejections = 0;
            self.first_rejection_at_ms = None;
            self.schedule_probe(self.timing.periodic_probe_ms, "periodic", now_ms)
        } else if !self.armed {
            self.schedule_probe(self.timing.periodic_probe_ms, "periodic", now_ms)
        } else {
            if self.first_rejection_at_ms.is_none() {
                self.first_rejection_at_ms = Some(now_ms);
            }
            self.consecutive_rejections += 1;
            if self.consecutive_rejections < REQUIRED_CONSECUTIVE_REJECTIONS {
                let delay = if rebased {
                    self.timing.periodic_probe_ms
                } else {
                    self.timing.rejection_recheck_ms
                };
                self.schedule_probe(delay, "periodic", now_ms)
            } else {
                let first_at = self.first_rejection_at_ms.unwrap_or(now_ms);
                let span = now_ms.saturating_sub(first_at);
                if span < self.timing.minimum_rejection_span_ms {
                    let retry_in = self.timing.minimum_rejection_span_ms - span;
                    self.consecutive_rejections = REQUIRED_CONSECUTIVE_REJECTIONS - 1;
                    self.schedule_probe(retry_in, "periodic", now_ms)
                } else if resolver_health != "unhealthy" {
                    self.consecutive_rejections = REQUIRED_CONSECUTIVE_REJECTIONS - 1;
                    self.schedule_probe(self.timing.periodic_probe_ms, "periodic", now_ms)
                } else {
                    self.retired = true;
                    vec![LoginSessionWatchDecision::Retire {
                        cause: "pam-rejections".to_string(),
                        rejections: self.consecutive_rejections,
                        resolver_health: resolver_health.to_string(),
                    }]
                }
            }
        };

        if !self.stopped
            && !self.retired
            && let Some(pending) = self.pending_probe_trigger.take()
        {
            let elapsed = now_ms.saturating_sub(self.last_probe_started_at_ms.unwrap_or(now_ms));
            let gap = self.probe_gap_ms(&pending).saturating_sub(elapsed);
            let extra = self.schedule_probe_no_later_than(gap, &pending, now_ms);
            for d in extra {
                if !matches!(d, LoginSessionWatchDecision::Noop) {
                    decisions.push(d);
                }
            }
        }
        decisions
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn scope_names_and_process_ceiling_parsing() {
        assert_eq!(
            daemon_scope_unit_name("abc/123"),
            "tavro-daemon-abc-123.scope"
        );
        assert_eq!(terminal_slice_name("a-b.c"), "tavro_ptys_a_b_c.slice");
        assert_eq!(parse_pty_process_ceiling(None), ProcessCeilingParse::Off);
        assert_eq!(
            parse_pty_process_ceiling(Some("0")),
            ProcessCeilingParse::Off
        );
        assert_eq!(
            parse_pty_process_ceiling(Some("63")),
            ProcessCeilingParse::Invalid
        );
        assert_eq!(
            parse_pty_process_ceiling(Some("128")),
            ProcessCeilingParse::Limit { limit: 128 }
        );
    }

    #[test]
    fn cgroup_user_manager_and_scope_ownership_matching() {
        let proc_cgroup = "0::/user.slice/user-1000.slice/user@1000.service/app.slice/tavro-daemon-n1.scope\n";
        assert!(cgroup_is_inside_user_manager(proc_cgroup, 1000));
        assert!(!cgroup_is_inside_user_manager(proc_cgroup, 1001));
        assert!(check_scope_unit_ownership(
            proc_cgroup,
            "tavro-daemon-n1.scope"
        ));
        assert!(!check_scope_unit_ownership(
            proc_cgroup,
            "tavro-daemon-other.scope"
        ));
    }

    #[test]
    fn macos_login_watch_requires_sustained_rejections_and_unhealthy_resolver() {
        let mut watch = MacosLoginSessionWatchState::new(LoginSessionWatchTiming::default());
        assert_eq!(
            watch.step(LoginSessionWatchEvent::Start { now_ms: 0 }),
            vec![LoginSessionWatchDecision::RunProbe {
                trigger: "startup".to_string()
            }]
        );
        // Arm the watch on first ok probe.
        let d = watch.step(LoginSessionWatchEvent::ProbeResult {
            trigger: "startup".to_string(),
            started_at_ms: 0,
            now_ms: 100,
            outcome_present: true,
            conclusive: true,
            ok: true,
            resolver_health: "healthy".to_string(),
        });
        assert!(matches!(
            d[0],
            LoginSessionWatchDecision::ScheduleProbe {
                delay_ms: 120_000,
                ..
            }
        ));

        // 3 consecutive rejections within minimumRejectionSpanMs defer retirement.
        for (i, t) in [120_100u64, 130_100, 140_100].iter().enumerate() {
            let _ = watch.step(LoginSessionWatchEvent::ProbeTick {
                trigger: "periodic".to_string(),
                scheduled_at_ms: Some(*t),
                now_ms: *t,
            });
            let res = watch.step(LoginSessionWatchEvent::ProbeResult {
                trigger: "periodic".to_string(),
                started_at_ms: *t,
                now_ms: *t + 50,
                outcome_present: true,
                conclusive: true,
                ok: false,
                resolver_health: "unhealthy".to_string(),
            });
            if i < 2 {
                assert!(matches!(
                    res[0],
                    LoginSessionWatchDecision::ScheduleProbe {
                        delay_ms: 10_000,
                        ..
                    }
                ));
            } else {
                // Deferred until 120_000ms span elapses from first rejection (120_150).
                assert!(matches!(
                    res[0],
                    LoginSessionWatchDecision::ScheduleProbe { .. }
                ));
            }
        }

        // After minimumRejectionSpanMs elapses (120_150 + 120_000 = 240_150), still healthy resolver suppresses retire; unhealthy retires.
        let t_final = 245_000u64;
        let _ = watch.step(LoginSessionWatchEvent::ProbeTick {
            trigger: "periodic".to_string(),
            scheduled_at_ms: Some(t_final),
            now_ms: t_final,
        });
        let retired = watch.step(LoginSessionWatchEvent::ProbeResult {
            trigger: "periodic".to_string(),
            started_at_ms: t_final,
            now_ms: t_final + 10,
            outcome_present: true,
            conclusive: true,
            ok: false,
            resolver_health: "unhealthy".to_string(),
        });
        assert_eq!(
            retired,
            vec![LoginSessionWatchDecision::Retire {
                cause: "pam-rejections".to_string(),
                rejections: 3,
                resolver_health: "unhealthy".to_string(),
            }]
        );
    }
}
