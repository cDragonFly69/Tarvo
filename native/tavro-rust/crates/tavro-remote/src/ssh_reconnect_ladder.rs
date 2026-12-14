//! Deterministic SSH reconnect backoff ladder and flap-cap state machine.
//!
//! Pure state transitions only: callers own all timers and socket I/O.

use serde::{Deserialize, Serialize};

pub const RECONNECT_BACKOFF_MS: [u64; 9] =
    [1000, 2000, 5000, 5000, 10000, 10000, 10000, 30000, 30000];
pub const CONNECT_TIMEOUT_MS: u64 = 30_000;
pub const MIN_SSH_RELAY_GRACE_PERIOD_SECONDS: u64 = 60;
pub const STABLE_CONNECTION_MS: u64 = 60_000;
pub const RELAY_REESTABLISH_BUDGET_MS: u64 = 20_000;

/// Cap flap delay within minimum relay grace after handshake/reattach budgets,
/// or retry could arrive after relay shutdown destroys PTYs.
pub const fn compute_flap_delay_cap_ms() -> u64 {
    let budget_ms = (MIN_SSH_RELAY_GRACE_PERIOD_SECONDS * 1000)
        .saturating_sub(CONNECT_TIMEOUT_MS)
        .saturating_sub(RELAY_REESTABLISH_BUDGET_MS);
    let mut best: Option<u64> = None;
    let mut i = 0;
    while i < RECONNECT_BACKOFF_MS.len() {
        let delay = RECONNECT_BACKOFF_MS[i];
        if delay < budget_ms {
            match best {
                Some(current) if current >= delay => {}
                _ => best = Some(delay),
            }
        }
        i += 1;
    }
    match best {
        Some(v) => v,
        None => RECONNECT_BACKOFF_MS[0],
    }
}

pub const FLAP_DELAY_CAP_MS: u64 = compute_flap_delay_cap_ms();

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct SshReconnectLadderState {
    #[serde(default)]
    pub delay_index: usize,
    #[serde(default)]
    pub consecutive_failed_attempts: usize,
    #[serde(default)]
    pub connected_at_ms: Option<f64>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "kebab-case")]
pub enum SshReconnectDecision {
    #[serde(rename_all = "camelCase")]
    Retry {
        delay_ms: u64,
        attempt_index: usize,
    },
    GiveUp,
}

impl SshReconnectLadderState {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn next(&mut self, now_ms: f64) -> SshReconnectDecision {
        let connected_at = self.connected_at_ms.take();
        if let Some(at) = connected_at
            && now_ms.is_finite()
            && at.is_finite()
            && (now_ms - at) >= STABLE_CONNECTION_MS as f64
        {
            self.delay_index = 0;
        }
        if self.consecutive_failed_attempts >= RECONNECT_BACKOFF_MS.len() {
            return SshReconnectDecision::GiveUp;
        }
        let attempt_index = self.delay_index.min(RECONNECT_BACKOFF_MS.len() - 1);
        self.delay_index = attempt_index + 1;
        let table_delay_ms = RECONNECT_BACKOFF_MS[attempt_index];
        let delay_ms = if self.consecutive_failed_attempts == 0 {
            table_delay_ms.min(FLAP_DELAY_CAP_MS)
        } else {
            table_delay_ms
        };
        SshReconnectDecision::Retry {
            delay_ms,
            attempt_index,
        }
    }

    pub fn mark_connected(&mut self, now_ms: f64) {
        self.consecutive_failed_attempts = 0;
        self.connected_at_ms = if now_ms.is_finite() {
            Some(now_ms)
        } else {
            None
        };
    }

    pub fn mark_attempt_failed(&mut self) {
        self.consecutive_failed_attempts = self.consecutive_failed_attempts.saturating_add(1);
        self.connected_at_ms = None;
    }

    pub fn reset(&mut self) {
        self.delay_index = 0;
        self.consecutive_failed_attempts = 0;
        self.connected_at_ms = None;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn flap_delay_cap_matches_grace_budget() {
        assert_eq!(FLAP_DELAY_CAP_MS, 5000);
    }

    #[test]
    fn failed_handshakes_walk_full_backoff_then_give_up() {
        let mut ladder = SshReconnectLadderState::new();
        for (idx, expected_delay) in RECONNECT_BACKOFF_MS.iter().enumerate() {
            if idx > 0 {
                ladder.mark_attempt_failed();
            }
            let decision = ladder.next(1000.0 + idx as f64 * 1000.0);
            let expected = if idx == 0 {
                (*expected_delay).min(FLAP_DELAY_CAP_MS)
            } else {
                *expected_delay
            };
            assert_eq!(
                decision,
                SshReconnectDecision::Retry {
                    delay_ms: expected,
                    attempt_index: idx,
                }
            );
        }
        ladder.mark_attempt_failed();
        assert_eq!(ladder.consecutive_failed_attempts, RECONNECT_BACKOFF_MS.len());
        assert_eq!(ladder.next(99_000.0), SshReconnectDecision::GiveUp);
    }

    #[test]
    fn flapping_successful_connects_cap_delay_without_giving_up() {
        let mut ladder = SshReconnectLadderState::new();
        let mut t = 10_000.0;
        for step in 0..12 {
            ladder.mark_connected(t);
            t += 1_000.0; // shorter than STABLE_CONNECTION_MS
            let decision = ladder.next(t);
            let expected_index = step.min(RECONNECT_BACKOFF_MS.len() - 1);
            let expected_delay = RECONNECT_BACKOFF_MS[expected_index].min(FLAP_DELAY_CAP_MS);
            assert_eq!(
                decision,
                SshReconnectDecision::Retry {
                    delay_ms: expected_delay,
                    attempt_index: expected_index,
                }
            );
        }
        assert_eq!(ladder.consecutive_failed_attempts, 0);
    }

    #[test]
    fn stable_connection_resets_delay_ladder_once() {
        let mut ladder = SshReconnectLadderState::new();
        ladder.next(1_000.0);
        ladder.next(2_000.0);
        ladder.mark_connected(5_000.0);
        let decision = ladder.next(5_000.0 + STABLE_CONNECTION_MS as f64);
        assert_eq!(
            decision,
            SshReconnectDecision::Retry {
                delay_ms: 1000,
                attempt_index: 0,
            }
        );
        // Second drop without a new stable connect advances to step 1.
        let second = ladder.next(5_000.0 + (STABLE_CONNECTION_MS as f64) * 3.0);
        assert_eq!(
            second,
            SshReconnectDecision::Retry {
                delay_ms: 2000,
                attempt_index: 1,
            }
        );
    }
}
