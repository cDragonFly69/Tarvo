//! Deterministic SSH host sleep-hold and post-wake reconnect suppression state machine.
//!
//! Pure state transitions only: callers own system sleep/wake hooks, timers, and VM store queries.

use crate::execution_host::is_runtime_owned_ssh_target_id;
use serde::{Deserialize, Serialize};

pub const SSH_HOST_ASLEEP_ERROR_CODE: &str = "ssh_host_asleep";
pub const STALE_BACKGROUND_ATTEMPT_MS: u64 = 5_000;
pub const DEFAULT_WAKE_SUPPRESSION_WINDOW_MS: u64 = 5_000;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "kebab-case")]
pub enum SleepHoldPhase {
    #[default]
    Awake,
    Sleeping,
    WakeSuppression,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct SshHostSleepHoldState {
    #[serde(default)]
    pub phase: SleepHoldPhase,
    #[serde(default)]
    pub sleeping_since_ms: Option<f64>,
    #[serde(default)]
    pub woke_at_ms: Option<f64>,
    #[serde(default)]
    pub suppression_until_ms: Option<f64>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SshHostSleepHoldEvaluation {
    pub held: bool,
    pub held_by_vm_asleep: bool,
    pub held_by_host_sleep: bool,
    pub is_runtime_owned: bool,
    pub remaining_suppression_ms: u64,
    pub state: SshHostSleepHoldState,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SshHostAsleepErrorPayload {
    pub code: String,
    pub message: String,
}

impl SshHostSleepHoldState {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn on_host_sleep(&mut self, now_ms: f64) {
        self.phase = SleepHoldPhase::Sleeping;
        self.sleeping_since_ms = if now_ms.is_finite() {
            Some(now_ms)
        } else {
            None
        };
        self.woke_at_ms = None;
        self.suppression_until_ms = None;
    }

    pub fn on_host_wake(&mut self, now_ms: f64, suppression_window_ms: u64) {
        if !now_ms.is_finite() || suppression_window_ms == 0 {
            self.phase = SleepHoldPhase::Awake;
            self.sleeping_since_ms = None;
            self.woke_at_ms = if now_ms.is_finite() {
                Some(now_ms)
            } else {
                None
            };
            self.suppression_until_ms = None;
            return;
        }
        self.phase = SleepHoldPhase::WakeSuppression;
        self.woke_at_ms = Some(now_ms);
        self.suppression_until_ms = Some(now_ms + suppression_window_ms as f64);
    }

    pub fn evaluate_host_suppression(&mut self, now_ms: Option<f64>) -> (bool, u64) {
        match self.phase {
            SleepHoldPhase::Awake => (false, 0),
            SleepHoldPhase::Sleeping => (true, 0),
            SleepHoldPhase::WakeSuppression => {
                let (Some(now), Some(until)) = (now_ms, self.suppression_until_ms) else {
                    return (true, 0);
                };
                if !now.is_finite() || !until.is_finite() || now >= until {
                    self.phase = SleepHoldPhase::Awake;
                    self.sleeping_since_ms = None;
                    self.suppression_until_ms = None;
                    (false, 0)
                } else {
                    let remaining = (until - now).ceil().max(0.0) as u64;
                    (true, remaining)
                }
            }
        }
    }
}

pub fn evaluate_host_sleep_hold(
    target_id: &str,
    vm_asleep: Option<bool>,
    state: Option<SshHostSleepHoldState>,
    now_ms: Option<f64>,
) -> SshHostSleepHoldEvaluation {
    let is_runtime_owned = is_runtime_owned_ssh_target_id(Some(target_id));
    let held_by_vm_asleep = is_runtime_owned && vm_asleep == Some(true);
    let mut next_state = state.unwrap_or_default();
    let (held_by_host_sleep, remaining_suppression_ms) =
        next_state.evaluate_host_suppression(now_ms);
    SshHostSleepHoldEvaluation {
        held: held_by_vm_asleep || held_by_host_sleep,
        held_by_vm_asleep,
        held_by_host_sleep,
        is_runtime_owned,
        remaining_suppression_ms,
        state: next_state,
    }
}

pub fn format_ssh_host_asleep_error(label: &str) -> SshHostAsleepErrorPayload {
    SshHostAsleepErrorPayload {
        code: SSH_HOST_ASLEEP_ERROR_CODE.to_string(),
        message: format!("{label} is asleep. Open its workspace to wake it before connecting."),
    }
}

pub fn should_retry_after_network_return(
    status: &str,
    has_reconnect_timer: bool,
    background_attempt_started_at_ms: Option<f64>,
    now_ms: f64,
    may_redial: bool,
    awaiting_credential: bool,
) -> bool {
    if !may_redial || awaiting_credential {
        return false;
    }
    if status == "reconnection-failed" {
        return true;
    }
    if status == "reconnecting" && has_reconnect_timer {
        return true;
    }
    if status == "connecting"
        && let Some(started_at) = background_attempt_started_at_ms
        && now_ms.is_finite()
        && started_at.is_finite()
        && (now_ms - started_at) >= STALE_BACKGROUND_ATTEMPT_MS as f64
    {
        return true;
    }
    false
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn runtime_owned_asleep_vm_is_held_while_plain_ssh_is_not() {
        let runtime_eval = evaluate_host_sleep_hold("runtime-ssh-env-1", Some(true), None, None);
        assert!(runtime_eval.is_runtime_owned);
        assert!(runtime_eval.held_by_vm_asleep);
        assert!(runtime_eval.held);

        let plain_eval = evaluate_host_sleep_hold("my-server", Some(true), None, None);
        assert!(!plain_eval.is_runtime_owned);
        assert!(!plain_eval.held_by_vm_asleep);
        assert!(!plain_eval.held);

        let non_ssh_runtime = evaluate_host_sleep_hold("runtime:env-1", Some(true), None, None);
        assert!(!non_ssh_runtime.is_runtime_owned);
        assert!(!non_ssh_runtime.held);
    }

    #[test]
    fn host_sleep_and_wake_suppression_window_transitions() {
        let mut state = SshHostSleepHoldState::new();
        state.on_host_sleep(10_000.0);
        let while_asleep = evaluate_host_sleep_hold("my-server", None, Some(state.clone()), Some(12_000.0));
        assert!(while_asleep.held);
        assert!(while_asleep.held_by_host_sleep);
        assert_eq!(while_asleep.state.phase, SleepHoldPhase::Sleeping);

        state.on_host_wake(20_000.0, 5_000);
        let mid_window = evaluate_host_sleep_hold("my-server", None, Some(state.clone()), Some(22_500.0));
        assert!(mid_window.held);
        assert!(mid_window.held_by_host_sleep);
        assert_eq!(mid_window.remaining_suppression_ms, 2_500);
        assert_eq!(mid_window.state.phase, SleepHoldPhase::WakeSuppression);

        let after_window = evaluate_host_sleep_hold("my-server", None, Some(mid_window.state), Some(25_000.0));
        assert!(!after_window.held);
        assert!(!after_window.held_by_host_sleep);
        assert_eq!(after_window.remaining_suppression_ms, 0);
        assert_eq!(after_window.state.phase, SleepHoldPhase::Awake);
    }

    #[test]
    fn retry_after_network_return_matches_stale_attempt_threshold() {
        assert!(should_retry_after_network_return(
            "reconnection-failed",
            false,
            None,
            10_000.0,
            true,
            false
        ));
        assert!(should_retry_after_network_return(
            "reconnecting",
            true,
            None,
            10_000.0,
            true,
            false
        ));
        assert!(!should_retry_after_network_return(
            "connecting",
            false,
            Some(6_000.0),
            10_000.0,
            true,
            false
        ));
        assert!(should_retry_after_network_return(
            "connecting",
            false,
            Some(5_000.0),
            10_000.0,
            true,
            false
        ));
        assert!(!should_retry_after_network_return(
            "reconnection-failed",
            false,
            None,
            10_000.0,
            false,
            false
        ));
    }

    #[test]
    fn formats_host_asleep_error() {
        let payload = format_ssh_host_asleep_error("dev-box");
        assert_eq!(payload.code, "ssh_host_asleep");
        assert_eq!(
            payload.message,
            "dev-box is asleep. Open its workspace to wake it before connecting."
        );
    }
}
