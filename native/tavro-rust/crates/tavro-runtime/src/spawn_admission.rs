use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};

pub const RECENT_AUTOMATIC_WORK_MS: i64 = 10 * 60_000;
pub const AUTOMATIC_ADMIT_HISTORY_MS: i64 = 10_000;
pub const OTHER_DAEMON_POLL_MS: i64 = 500;
const MAX_USER_RESUME_BUCKETS: usize = 1024;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum SpawnIntent {
    Interactive,
    UserResume,
    AutomaticRestore,
    Automation,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum SpawnCharge {
    Interactive,
    User,
    Automatic,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum HostPressureLevel {
    Ok,
    Elevated,
    Critical,
    Unknown,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum AutomaticWorkPauseReason {
    UncleanHostDeath,
    Pressure,
    Operator,
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "lowercase")]
pub enum AutomaticWorkMode {
    Normal,
    Paused {
        reason: AutomaticWorkPauseReason,
        since: f64,
    },
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum SpawnDeferralReason {
    Paused,
    LiveCap,
    Pressure,
    Deadline,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum TerminalSpawnAdmissionMode {
    Observe,
    Enforce,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SpawnRequestFacts {
    pub client_id: String,
    pub declared_intent: Option<SpawnIntent>,
    pub has_agent_session_claim: bool,
    pub has_history_seed: bool,
    pub deadline_at: f64,
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SpawnAdmissionLimits {
    pub automatic_concurrency: usize,
    pub automatic_tokens_per_second: f64,
    pub automatic_burst: f64,
    pub max_live_automatic: usize,
    pub user_resume_concurrency: usize,
    pub user_resume_bucket_capacity: f64,
    pub user_resume_bucket_window_ms: f64,
}

impl Default for SpawnAdmissionLimits {
    fn default() -> Self {
        Self {
            automatic_concurrency: 3,
            automatic_tokens_per_second: 1.0,
            automatic_burst: 3.0,
            max_live_automatic: 8,
            user_resume_concurrency: 3,
            user_resume_bucket_capacity: 4.0,
            user_resume_bucket_window_ms: 10_000.0,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum SpawnAdmissionDecision {
    Admit {
        charge: SpawnCharge,
    },
    #[serde(rename_all = "camelCase")]
    Wait {
        charge: SpawnCharge,
        retry_at: Option<f64>,
    },
    Defer {
        reason: SpawnDeferralReason,
    },
    RefuseRetryable,
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TokenBucket {
    pub tokens: f64,
    pub updated_at: f64,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub struct InFlightCounts {
    pub interactive: usize,
    pub user: usize,
    pub automatic: usize,
}

impl InFlightCounts {
    pub fn total(&self) -> usize {
        self.interactive + self.user + self.automatic
    }

    pub fn get(&self, charge: SpawnCharge) -> usize {
        match charge {
            SpawnCharge::Interactive => self.interactive,
            SpawnCharge::User => self.user,
            SpawnCharge::Automatic => self.automatic,
        }
    }

    pub fn inc(&mut self, charge: SpawnCharge) {
        match charge {
            SpawnCharge::Interactive => self.interactive += 1,
            SpawnCharge::User => self.user += 1,
            SpawnCharge::Automatic => self.automatic += 1,
        }
    }

    pub fn dec(&mut self, charge: SpawnCharge) {
        match charge {
            SpawnCharge::Interactive => self.interactive = self.interactive.saturating_sub(1),
            SpawnCharge::User => self.user = self.user.saturating_sub(1),
            SpawnCharge::Automatic => self.automatic = self.automatic.saturating_sub(1),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SpawnAdmissionState {
    pub in_flight: InFlightCounts,
    pub live_automatic: usize,
    pub automatic_bucket: TokenBucket,
    pub user_resume_buckets: HashMap<String, TokenBucket>,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OtherAutomaticWork {
    pub in_flight: usize,
    pub live: usize,
    pub admits: Vec<f64>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HostTerminalUsage {
    pub terminals_in_use: usize,
    pub max_terminals: usize,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TerminalSpawnGateSnapshot {
    pub mode: TerminalSpawnAdmissionMode,
    pub in_flight: InFlightCounts,
    pub live_automatic: usize,
    pub terminals: usize,
    pub waiting: usize,
    pub waited: usize,
    pub deferred: usize,
    pub refused: usize,
    pub host_cap_refused: usize,
}

pub fn create_spawn_admission_state(limits: &SpawnAdmissionLimits, now: f64) -> SpawnAdmissionState {
    SpawnAdmissionState {
        in_flight: InFlightCounts::default(),
        live_automatic: 0,
        automatic_bucket: TokenBucket {
            tokens: limits.automatic_burst,
            updated_at: now,
        },
        user_resume_buckets: HashMap::new(),
    }
}

fn refill(bucket: TokenBucket, capacity: f64, tokens_per_ms: f64, now: f64) -> TokenBucket {
    let elapsed = (now - bucket.updated_at).max(0.0);
    TokenBucket {
        tokens: capacity.min(bucket.tokens + elapsed * tokens_per_ms),
        updated_at: now,
    }
}

fn automatic_tokens_per_ms(limits: &SpawnAdmissionLimits) -> f64 {
    limits.automatic_tokens_per_second / 1000.0
}

fn user_resume_tokens_per_ms(limits: &SpawnAdmissionLimits) -> f64 {
    if limits.user_resume_bucket_window_ms <= 0.0 {
        return 0.0;
    }
    limits.user_resume_bucket_capacity / limits.user_resume_bucket_window_ms
}

pub fn resolve_spawn_charge(
    state: &SpawnAdmissionState,
    facts: &SpawnRequestFacts,
    limits: &SpawnAdmissionLimits,
    now: f64,
) -> SpawnCharge {
    let inferred = if facts.has_agent_session_claim {
        SpawnIntent::AutomaticRestore
    } else {
        SpawnIntent::Interactive
    };
    let intent = match facts.declared_intent {
        Some(SpawnIntent::Interactive) | None => inferred,
        Some(other) => other,
    };
    match intent {
        SpawnIntent::Interactive => SpawnCharge::Interactive,
        SpawnIntent::UserResume => {
            let existing = state
                .user_resume_buckets
                .get(&facts.client_id)
                .copied()
                .unwrap_or(TokenBucket {
                    tokens: limits.user_resume_bucket_capacity,
                    updated_at: now,
                });
            let bucket = refill(
                existing,
                limits.user_resume_bucket_capacity,
                user_resume_tokens_per_ms(limits),
                now,
            );
            if bucket.tokens >= 1.0 {
                SpawnCharge::User
            } else {
                SpawnCharge::Automatic
            }
        }
        SpawnIntent::AutomaticRestore | SpawnIntent::Automation => SpawnCharge::Automatic,
    }
}

pub fn decide_spawn_admission(
    state: &SpawnAdmissionState,
    facts: &SpawnRequestFacts,
    charge: SpawnCharge,
    pressure: HostPressureLevel,
    mode: AutomaticWorkMode,
    limits: &SpawnAdmissionLimits,
    now: f64,
) -> SpawnAdmissionDecision {
    if charge == SpawnCharge::Interactive {
        return SpawnAdmissionDecision::Admit { charge };
    }
    if charge == SpawnCharge::User {
        if state.in_flight.user < limits.user_resume_concurrency || now >= facts.deadline_at {
            return SpawnAdmissionDecision::Admit { charge };
        }
        return SpawnAdmissionDecision::Wait {
            charge,
            retry_at: None,
        };
    }

    let negotiated = facts.declared_intent.is_some();
    if pressure == HostPressureLevel::Critical {
        if negotiated {
            return SpawnAdmissionDecision::Defer {
                reason: SpawnDeferralReason::Pressure,
            };
        }
        return if now >= facts.deadline_at {
            SpawnAdmissionDecision::RefuseRetryable
        } else {
            SpawnAdmissionDecision::Wait {
                charge,
                retry_at: None,
            }
        };
    }

    let may_defer = negotiated && facts.declared_intent != Some(SpawnIntent::UserResume);
    if may_defer && matches!(mode, AutomaticWorkMode::Paused { .. }) {
        return SpawnAdmissionDecision::Defer {
            reason: SpawnDeferralReason::Paused,
        };
    }
    if may_defer && state.live_automatic + state.in_flight.automatic >= limits.max_live_automatic {
        return SpawnAdmissionDecision::Defer {
            reason: SpawnDeferralReason::LiveCap,
        };
    }

    let per_ms = automatic_tokens_per_ms(limits);
    let bucket = refill(state.automatic_bucket, limits.automatic_burst, per_ms, now);
    let concurrency_full = state.in_flight.automatic >= limits.automatic_concurrency;
    if !concurrency_full && bucket.tokens >= 1.0 {
        return SpawnAdmissionDecision::Admit { charge };
    }

    let retry_at = if concurrency_full || per_ms <= 0.0 {
        None
    } else {
        Some(now + ((1.0 - bucket.tokens) / per_ms).ceil())
    };
    let past_deadline = match retry_at {
        Some(at) => at > facts.deadline_at,
        None => now >= facts.deadline_at,
    };
    if past_deadline {
        if may_defer {
            SpawnAdmissionDecision::Defer {
                reason: SpawnDeferralReason::Deadline,
            }
        } else {
            SpawnAdmissionDecision::Admit { charge }
        }
    } else {
        SpawnAdmissionDecision::Wait { charge, retry_at }
    }
}

pub fn apply_spawn_admission(
    state: &mut SpawnAdmissionState,
    facts: &SpawnRequestFacts,
    charge: SpawnCharge,
    limits: &SpawnAdmissionLimits,
    now: f64,
) {
    state.in_flight.inc(charge);
    if charge == SpawnCharge::Automatic {
        let bucket = refill(
            state.automatic_bucket,
            limits.automatic_burst,
            automatic_tokens_per_ms(limits),
            now,
        );
        state.automatic_bucket = TokenBucket {
            tokens: (bucket.tokens - 1.0).max(0.0),
            updated_at: now,
        };
    } else if charge == SpawnCharge::User {
        let existing = state
            .user_resume_buckets
            .get(&facts.client_id)
            .copied()
            .unwrap_or(TokenBucket {
                tokens: limits.user_resume_bucket_capacity,
                updated_at: now,
            });
        let bucket = refill(
            existing,
            limits.user_resume_bucket_capacity,
            user_resume_tokens_per_ms(limits),
            now,
        );
        if !state.user_resume_buckets.contains_key(&facts.client_id)
            && state.user_resume_buckets.len() >= MAX_USER_RESUME_BUCKETS
            && let Some(oldest_key) = state
                .user_resume_buckets
                .iter()
                .min_by(|a, b| a.1.updated_at.total_cmp(&b.1.updated_at))
                .map(|(k, _)| k.clone())
        {
            state.user_resume_buckets.remove(&oldest_key);
        }
        state.user_resume_buckets.insert(
            facts.client_id.clone(),
            TokenBucket {
                tokens: (bucket.tokens - 1.0).max(0.0),
                updated_at: now,
            },
        );
    }
}

pub fn settle_spawn_admission(state: &mut SpawnAdmissionState, charge: SpawnCharge, became_live: bool) {
    state.in_flight.dec(charge);
    if charge == SpawnCharge::Automatic && became_live {
        state.live_automatic += 1;
    }
}

pub fn release_live_automatic(state: &mut SpawnAdmissionState) {
    state.live_automatic = state.live_automatic.saturating_sub(1);
}

pub fn prune_user_resume_buckets(
    state: &mut SpawnAdmissionState,
    limits: &SpawnAdmissionLimits,
    now: f64,
) {
    let per_ms = user_resume_tokens_per_ms(limits);
    state.user_resume_buckets.retain(|_, bucket| {
        refill(*bucket, limits.user_resume_bucket_capacity, per_ms, now).tokens
            < limits.user_resume_bucket_capacity
    });
}

pub fn recent_automatic_admits(admits: &[f64], now: f64) -> Vec<f64> {
    admits
        .iter()
        .copied()
        .filter(|&at| at.is_finite() && at <= now && now - at <= AUTOMATIC_ADMIT_HISTORY_MS as f64)
        .collect()
}

fn host_bucket_tokens(admits: &[f64], limits: &SpawnAdmissionLimits, now: f64) -> f64 {
    let per_ms = limits.automatic_tokens_per_second / 1000.0;
    let mut tokens = limits.automatic_burst;
    let mut at = now - AUTOMATIC_ADMIT_HISTORY_MS as f64;
    let mut sorted = recent_automatic_admits(admits, now);
    sorted.sort_by(|a, b| a.total_cmp(b));
    for admit in sorted {
        tokens = (limits
            .automatic_burst
            .min(tokens + (admit - at) * per_ms)
            - 1.0)
            .max(0.0);
        at = admit;
    }
    limits.automatic_burst.min(tokens + (now - at) * per_ms)
}

pub fn with_other_daemons_automatic_work(
    state: &SpawnAdmissionState,
    others: &OtherAutomaticWork,
    own_admits: &[f64],
    limits: &SpawnAdmissionLimits,
    now: f64,
) -> SpawnAdmissionState {
    if others.in_flight == 0 && others.live == 0 && others.admits.is_empty() {
        return state.clone();
    }
    let own_elapsed = (now - state.automatic_bucket.updated_at).max(0.0);
    let own_tokens = limits.automatic_burst.min(
        state.automatic_bucket.tokens + (own_elapsed * limits.automatic_tokens_per_second) / 1000.0,
    );
    let mut combined_admits = Vec::with_capacity(own_admits.len() + others.admits.len());
    combined_admits.extend_from_slice(own_admits);
    combined_admits.extend_from_slice(&others.admits);
    let mut next = state.clone();
    next.in_flight.automatic += others.in_flight;
    next.live_automatic += others.live;
    next.automatic_bucket = TokenBucket {
        tokens: own_tokens.min(host_bucket_tokens(&combined_admits, limits, now)),
        updated_at: now,
    };
    next
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum GateAttemptOutcome {
    #[serde(rename_all = "camelCase")]
    Lease {
        lease_id: String,
        charge: SpawnCharge,
        decision: SpawnAdmissionDecision,
        arm_automatic_work: bool,
        first_decision: bool,
    },
    #[serde(rename_all = "camelCase")]
    Wait {
        until_ms: Option<f64>,
        decision: SpawnAdmissionDecision,
        charge: SpawnCharge,
        first_decision: bool,
    },
    #[serde(rename_all = "camelCase")]
    Defer {
        reason: SpawnDeferralReason,
        charge: SpawnCharge,
        first_decision: bool,
    },
    #[serde(rename_all = "camelCase")]
    RefusePressure {
        charge: SpawnCharge,
        first_decision: bool,
    },
    #[serde(rename_all = "camelCase")]
    RefuseHostCap {
        charge: SpawnCharge,
        in_use: usize,
        limit: usize,
        defer_reason: Option<SpawnDeferralReason>,
    },
}

#[derive(Debug, Clone)]
struct ActiveLease {
    charge: SpawnCharge,
    settled: bool,
}

#[derive(Debug)]
pub struct TerminalSpawnGateState {
    mode: TerminalSpawnAdmissionMode,
    limits: SpawnAdmissionLimits,
    max_terminals: usize,
    state: SpawnAdmissionState,
    live_sessions: HashSet<String>,
    live_automatic_sessions: HashSet<String>,
    automatic_admits: Vec<f64>,
    other_terminals: usize,
    waited: usize,
    last_automatic_admit_at: Option<f64>,
    deferred: usize,
    refused: usize,
    host_cap_refused: usize,
    next_lease_seq: u64,
    leases: HashMap<String, ActiveLease>,
}

impl TerminalSpawnGateState {
    pub fn new(
        mode: TerminalSpawnAdmissionMode,
        limits: SpawnAdmissionLimits,
        max_terminals: usize,
        now: f64,
    ) -> Self {
        Self {
            mode,
            limits,
            max_terminals,
            state: create_spawn_admission_state(&limits, now),
            live_sessions: HashSet::new(),
            live_automatic_sessions: HashSet::new(),
            automatic_admits: Vec::new(),
            other_terminals: 0,
            waited: 0,
            last_automatic_admit_at: None,
            deferred: 0,
            refused: 0,
            host_cap_refused: 0,
            next_lease_seq: 0,
            leases: HashMap::new(),
        }
    }

    pub fn own_terminals(&self) -> usize {
        self.live_sessions.len() + self.state.in_flight.total()
    }

    pub fn host_terminal_usage(&self, max_override: Option<usize>) -> HostTerminalUsage {
        HostTerminalUsage {
            terminals_in_use: self.own_terminals() + self.other_terminals,
            max_terminals: max_override.unwrap_or(self.max_terminals),
        }
    }

    pub fn has_recent_automatic_work(&self, now: f64) -> bool {
        self.last_automatic_admit_at
            .is_some_and(|at| now - at < RECENT_AUTOMATIC_WORK_MS as f64)
    }

    #[allow(clippy::too_many_arguments)]
    pub fn attempt(
        &mut self,
        facts: &SpawnRequestFacts,
        pressure: HostPressureLevel,
        mode: AutomaticWorkMode,
        others_terminals: usize,
        others_automatic: &OtherAutomaticWork,
        already_waited: bool,
        max_override: Option<usize>,
        waiting_count: usize,
        now: f64,
    ) -> GateAttemptOutcome {
        let _ = waiting_count;
        prune_user_resume_buckets(&mut self.state, &self.limits, now);
        self.automatic_admits = recent_automatic_admits(&self.automatic_admits, now);
        self.other_terminals = others_terminals;

        let maximum = max_override.unwrap_or(self.max_terminals);
        let charge = resolve_spawn_charge(&self.state, facts, &self.limits, now);
        let effective_state = with_other_daemons_automatic_work(
            &self.state,
            others_automatic,
            &self.automatic_admits,
            &self.limits,
            now,
        );
        let decision = decide_spawn_admission(
            &effective_state,
            facts,
            charge,
            pressure,
            mode,
            &self.limits,
            now,
        );

        let first_decision = !already_waited;

        if self.mode == TerminalSpawnAdmissionMode::Observe
            || matches!(decision, SpawnAdmissionDecision::Admit { .. })
        {
            if self.own_terminals() + 1 + others_terminals > maximum {
                return self.refuse_at_host_cap(facts, charge, maximum);
            }
            self.record_decision(&decision, charge, first_decision);
            let arm_automatic_work = charge == SpawnCharge::Automatic;
            if arm_automatic_work {
                self.last_automatic_admit_at = Some(now);
                self.automatic_admits.push(now);
            }
            apply_spawn_admission(&mut self.state, facts, charge, &self.limits, now);
            self.next_lease_seq += 1;
            let lease_id = format!("lease-{}", self.next_lease_seq);
            self.leases.insert(
                lease_id.clone(),
                ActiveLease {
                    charge,
                    settled: false,
                },
            );
            return GateAttemptOutcome::Lease {
                lease_id,
                charge,
                decision,
                arm_automatic_work,
                first_decision,
            };
        }

        if matches!(decision, SpawnAdmissionDecision::Wait { .. })
            && self.own_terminals() + 1 + others_terminals > maximum
        {
            return self.refuse_at_host_cap(facts, charge, maximum);
        }

        self.record_decision(&decision, charge, first_decision);
        match decision {
            SpawnAdmissionDecision::Defer { reason } => GateAttemptOutcome::Defer {
                reason,
                charge,
                first_decision,
            },
            SpawnAdmissionDecision::RefuseRetryable => GateAttemptOutcome::RefusePressure {
                charge,
                first_decision,
            },
            SpawnAdmissionDecision::Wait { retry_at, .. } => {
                let other_holds = retry_at.is_none() && others_automatic.in_flight > 0;
                let base_until = retry_at.or(if other_holds {
                    Some(now + OTHER_DAEMON_POLL_MS as f64)
                } else {
                    None
                });
                let until_ms = match base_until {
                    Some(u) => Some(u.min(facts.deadline_at)),
                    None if facts.deadline_at.is_finite() => Some(facts.deadline_at),
                    None => None,
                };
                GateAttemptOutcome::Wait {
                    until_ms,
                    decision,
                    charge,
                    first_decision,
                }
            }
            SpawnAdmissionDecision::Admit { .. } => unreachable!(),
        }
    }

    pub fn commit(&mut self, lease_id: &str, session_id: &str, is_alive: bool) -> Result<(), String> {
        let lease = self
            .leases
            .get_mut(lease_id)
            .ok_or_else(|| format!("Unknown leaseId: {lease_id}"))?;
        if lease.settled {
            return Ok(());
        }
        lease.settled = true;
        let charge = lease.charge;
        let became_live = charge == SpawnCharge::Automatic && is_alive;
        settle_spawn_admission(&mut self.state, charge, became_live);
        if became_live {
            self.live_automatic_sessions.insert(session_id.to_string());
        }
        if is_alive {
            self.live_sessions.insert(session_id.to_string());
        }
        self.leases.remove(lease_id);
        Ok(())
    }

    pub fn abandon(&mut self, lease_id: &str) -> Result<(), String> {
        let lease = self
            .leases
            .get_mut(lease_id)
            .ok_or_else(|| format!("Unknown leaseId: {lease_id}"))?;
        if lease.settled {
            return Ok(());
        }
        lease.settled = true;
        let charge = lease.charge;
        settle_spawn_admission(&mut self.state, charge, false);
        self.leases.remove(lease_id);
        Ok(())
    }

    pub fn on_session_exit(&mut self, session_id: &str) -> bool {
        let was_live = self.live_sessions.remove(session_id);
        let was_live_automatic = self.live_automatic_sessions.remove(session_id);
        if was_live_automatic {
            release_live_automatic(&mut self.state);
        }
        was_live || was_live_automatic
    }

    pub fn snapshot(&self, waiting: usize) -> TerminalSpawnGateSnapshot {
        TerminalSpawnGateSnapshot {
            mode: self.mode,
            in_flight: self.state.in_flight,
            live_automatic: self.state.live_automatic,
            terminals: self.own_terminals(),
            waiting,
            waited: self.waited,
            deferred: self.deferred,
            refused: self.refused,
            host_cap_refused: self.host_cap_refused,
        }
    }

    pub fn state(&self) -> &SpawnAdmissionState {
        &self.state
    }

    pub fn automatic_admits(&self) -> &[f64] {
        &self.automatic_admits
    }

    fn refuse_at_host_cap(
        &mut self,
        facts: &SpawnRequestFacts,
        charge: SpawnCharge,
        maximum: usize,
    ) -> GateAttemptOutcome {
        self.host_cap_refused += 1;
        let defer_reason = if facts.declared_intent.is_some() && charge != SpawnCharge::Interactive {
            Some(SpawnDeferralReason::LiveCap)
        } else {
            None
        };
        GateAttemptOutcome::RefuseHostCap {
            charge,
            in_use: self.own_terminals() + self.other_terminals,
            limit: maximum,
            defer_reason,
        }
    }

    fn record_decision(
        &mut self,
        decision: &SpawnAdmissionDecision,
        charge: SpawnCharge,
        first_decision: bool,
    ) {
        if (matches!(decision, SpawnAdmissionDecision::Admit { .. })
            && charge == SpawnCharge::Interactive)
            || !first_decision
        {
            return;
        }
        match decision {
            SpawnAdmissionDecision::Wait { .. } => self.waited += 1,
            SpawnAdmissionDecision::Defer { .. } => self.deferred += 1,
            SpawnAdmissionDecision::RefuseRetryable => self.refused += 1,
            SpawnAdmissionDecision::Admit { .. } => {}
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn automatic_facts(deadline_at: f64) -> SpawnRequestFacts {
        SpawnRequestFacts {
            client_id: "client-1".to_string(),
            declared_intent: Some(SpawnIntent::AutomaticRestore),
            has_agent_session_claim: true,
            has_history_seed: true,
            deadline_at,
        }
    }

    #[test]
    fn interactive_always_admits_unless_host_cap() {
        let mut gate = TerminalSpawnGateState::new(
            TerminalSpawnAdmissionMode::Enforce,
            SpawnAdmissionLimits::default(),
            4,
            1_000.0,
        );
        let facts = SpawnRequestFacts {
            client_id: "c1".to_string(),
            declared_intent: Some(SpawnIntent::Interactive),
            has_agent_session_claim: false,
            has_history_seed: false,
            deadline_at: 2_000.0,
        };
        let out = gate.attempt(
            &facts,
            HostPressureLevel::Critical,
            AutomaticWorkMode::Paused {
                reason: AutomaticWorkPauseReason::Pressure,
                since: 500.0,
            },
            0,
            &OtherAutomaticWork::default(),
            false,
            None,
            0,
            1_000.0,
        );
        assert!(matches!(
            out,
            GateAttemptOutcome::Lease {
                charge: SpawnCharge::Interactive,
                ..
            }
        ));
    }

    #[test]
    fn automatic_defers_when_paused_or_critical() {
        let mut gate = TerminalSpawnGateState::new(
            TerminalSpawnAdmissionMode::Enforce,
            SpawnAdmissionLimits::default(),
            256,
            1_000.0,
        );
        let facts = automatic_facts(10_000.0);
        let paused = gate.attempt(
            &facts,
            HostPressureLevel::Ok,
            AutomaticWorkMode::Paused {
                reason: AutomaticWorkPauseReason::UncleanHostDeath,
                since: 900.0,
            },
            0,
            &OtherAutomaticWork::default(),
            false,
            None,
            0,
            1_000.0,
        );
        assert!(matches!(
            paused,
            GateAttemptOutcome::Defer {
                reason: SpawnDeferralReason::Paused,
                ..
            }
        ));
        let critical = gate.attempt(
            &facts,
            HostPressureLevel::Critical,
            AutomaticWorkMode::Normal,
            0,
            &OtherAutomaticWork::default(),
            false,
            None,
            0,
            1_000.0,
        );
        assert!(matches!(
            critical,
            GateAttemptOutcome::Defer {
                reason: SpawnDeferralReason::Pressure,
                ..
            }
        ));
    }

    #[test]
    fn host_cap_refuses_even_in_observe_mode() {
        let mut gate = TerminalSpawnGateState::new(
            TerminalSpawnAdmissionMode::Observe,
            SpawnAdmissionLimits::default(),
            2,
            1_000.0,
        );
        let facts = automatic_facts(10_000.0);
        let out = gate.attempt(
            &facts,
            HostPressureLevel::Ok,
            AutomaticWorkMode::Normal,
            2,
            &OtherAutomaticWork::default(),
            false,
            None,
            0,
            1_000.0,
        );
        assert!(matches!(
            out,
            GateAttemptOutcome::RefuseHostCap {
                in_use: 2,
                limit: 2,
                defer_reason: Some(SpawnDeferralReason::LiveCap),
                ..
            }
        ));
    }

    #[test]
    fn other_daemons_admits_drain_shared_token_bucket() {
        let limits = SpawnAdmissionLimits::default();
        let state = create_spawn_admission_state(&limits, 10_000.0);
        let others = OtherAutomaticWork {
            in_flight: 1,
            live: 2,
            admits: vec![9_900.0, 9_950.0, 9_980.0],
        };
        let combined = with_other_daemons_automatic_work(&state, &others, &[], &limits, 10_000.0);
        assert_eq!(combined.in_flight.automatic, 1);
        assert_eq!(combined.live_automatic, 2);
        assert!(combined.automatic_bucket.tokens < 1.0);
    }
}
