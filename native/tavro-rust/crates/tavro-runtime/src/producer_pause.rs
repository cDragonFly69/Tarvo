use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, BTreeSet};

/// Matches TS `PRODUCER_PAUSE_FAILSAFE_MS` (5 seconds).
pub const PRODUCER_PAUSE_FAILSAFE_MS: u64 = 5_000;
/// Matches TS `STREAM_BACKPRESSURE_STALL_WATCHDOG_MS` (60 seconds).
pub const STREAM_BACKPRESSURE_STALL_WATCHDOG_MS: u64 = 60_000;

/// Matches TS `DaemonStreamBackpressure` global & per-session watermarks.
pub const DEFAULT_GLOBAL_HIGH_WATER_BYTES: usize = 4 * 1024 * 1024;
pub const DEFAULT_GLOBAL_LOW_WATER_BYTES: usize = 1024 * 1024;
pub const DEFAULT_SESSION_HIGH_WATER_BYTES: usize = 64 * 1024;
pub const DEFAULT_SESSION_LOW_WATER_BYTES: usize = 32 * 1024;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ProducerAction {
    None,
    Pause,
    Resume,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum PauseSource {
    Client,
    Stream,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProducerPauseTransition {
    pub action: ProducerAction,
    pub shed_backlog: bool,
    pub effective_paused: bool,
    pub client_paused: bool,
    pub stream_backpressured: bool,
    pub next_deadline_ms: Option<u64>,
    pub pending_bytes: usize,
    pub watermark_pressured: bool,
}

/// Deterministic, clock-injected producer-pause state machine mirroring `SessionProducerPause`.
#[derive(Debug, Clone)]
pub struct SessionProducerPauseState {
    failsafe_ms: u64,
    stall_watchdog_ms: u64,
    high_water_bytes: usize,
    low_water_bytes: usize,
    pending_bytes: usize,
    watermark_pressured: bool,
    client_paused: bool,
    stream_backpressured: bool,
    failsafe_deadline_ms: Option<u64>,
    stream_stall_deadline_ms: Option<u64>,
}

impl SessionProducerPauseState {
    pub fn new(
        high_water_bytes: usize,
        low_water_bytes: usize,
        failsafe_ms: u64,
        stall_watchdog_ms: u64,
    ) -> Self {
        let clamped_low = low_water_bytes.min(high_water_bytes);
        Self {
            failsafe_ms,
            stall_watchdog_ms,
            high_water_bytes,
            low_water_bytes: clamped_low,
            pending_bytes: 0,
            watermark_pressured: false,
            client_paused: false,
            stream_backpressured: false,
            failsafe_deadline_ms: None,
            stream_stall_deadline_ms: None,
        }
    }

    pub fn effective_paused(&self) -> bool {
        self.client_paused || self.stream_backpressured
    }

    pub fn next_deadline_ms(&self) -> Option<u64> {
        match (self.failsafe_deadline_ms, self.stream_stall_deadline_ms) {
            (Some(a), Some(b)) => Some(a.min(b)),
            (Some(a), None) => Some(a),
            (None, Some(b)) => Some(b),
            (None, None) => None,
        }
    }

    pub fn snapshot(&self) -> ProducerPauseTransition {
        self.transition(ProducerAction::None, false)
    }

    /// Client pause refreshes the lost-resume failsafe timer.
    pub fn pause_client(&mut self, now_ms: u64) -> ProducerPauseTransition {
        let was_paused = self.effective_paused();
        self.client_paused = true;
        self.failsafe_deadline_ms = Some(now_ms.saturating_add(self.failsafe_ms));
        let action = if !was_paused {
            ProducerAction::Pause
        } else {
            ProducerAction::None
        };
        self.transition(action, false)
    }

    /// Stream backpressure pause arms the stall watchdog once (repeated pauses must not postpone it).
    pub fn set_stream_backpressured(
        &mut self,
        paused: bool,
        can_pause_stream: bool,
        has_stall_handler: bool,
        now_ms: u64,
    ) -> ProducerPauseTransition {
        if paused && !can_pause_stream {
            return self.transition(ProducerAction::None, false);
        }
        let was_paused = self.effective_paused();
        let was_stream_backpressured = self.stream_backpressured;
        self.stream_backpressured = paused;
        if paused {
            if !was_stream_backpressured && has_stall_handler {
                self.stream_stall_deadline_ms = Some(now_ms.saturating_add(self.stall_watchdog_ms));
            }
        } else {
            self.stream_stall_deadline_ms = None;
        }
        let now_paused = self.effective_paused();
        let action = if now_paused && !was_paused {
            ProducerAction::Pause
        } else if was_paused && !now_paused {
            ProducerAction::Resume
        } else {
            ProducerAction::None
        };
        self.transition(action, false)
    }

    pub fn resume(&mut self, source: PauseSource) -> ProducerPauseTransition {
        match source {
            PauseSource::Stream => self.set_stream_backpressured(false, true, false, 0),
            PauseSource::Client => {
                self.failsafe_deadline_ms = None;
                let was_client_paused = self.client_paused;
                self.client_paused = false;
                let action = if was_client_paused && !self.stream_backpressured {
                    ProducerAction::Resume
                } else {
                    ProducerAction::None
                };
                self.transition(action, false)
            }
        }
    }

    /// Records newly produced PTY bytes and triggers stream backpressure at/above high watermark.
    pub fn record_produced(
        &mut self,
        bytes: usize,
        can_pause_stream: bool,
        has_stall_handler: bool,
        now_ms: u64,
    ) -> ProducerPauseTransition {
        self.pending_bytes = self.pending_bytes.saturating_add(bytes);
        if self.high_water_bytes > 0 && self.pending_bytes >= self.high_water_bytes {
            self.watermark_pressured = true;
            return self.set_stream_backpressured(
                true,
                can_pause_stream,
                has_stall_handler,
                now_ms,
            );
        }
        self.transition(ProducerAction::None, false)
    }

    /// Records consumed/drained PTY bytes and resumes stream backpressure at/below low watermark.
    pub fn record_consumed(&mut self, bytes: usize) -> ProducerPauseTransition {
        self.pending_bytes = self.pending_bytes.saturating_sub(bytes);
        if self.watermark_pressured && self.pending_bytes <= self.low_water_bytes {
            self.watermark_pressured = false;
            return self.set_stream_backpressured(false, true, false, 0);
        }
        self.transition(ProducerAction::None, false)
    }

    /// Evaluates failsafe and stream-stall watchdog deadlines at `now_ms`.
    pub fn tick(&mut self, now_ms: u64) -> ProducerPauseTransition {
        let was_paused = self.effective_paused();
        let mut shed_backlog = false;

        if let Some(deadline) = self.failsafe_deadline_ms
            && now_ms >= deadline
        {
            self.failsafe_deadline_ms = None;
            self.client_paused = false;
        }

        if let Some(deadline) = self.stream_stall_deadline_ms
            && now_ms >= deadline
        {
            self.stream_stall_deadline_ms = None;
            self.stream_backpressured = false;
            self.watermark_pressured = false;
            self.pending_bytes = 0;
            shed_backlog = true;
        }

        let now_paused = self.effective_paused();
        let action = if was_paused && !now_paused {
            ProducerAction::Resume
        } else {
            ProducerAction::None
        };
        self.transition(action, shed_backlog)
    }

    /// Releases all pause latches (e.g. client detach or process exit).
    pub fn release(&mut self, resume: bool) -> ProducerPauseTransition {
        self.failsafe_deadline_ms = None;
        self.stream_stall_deadline_ms = None;
        let was_paused = self.effective_paused();
        self.client_paused = false;
        self.stream_backpressured = false;
        self.watermark_pressured = false;
        self.pending_bytes = 0;
        let action = if was_paused && resume {
            ProducerAction::Resume
        } else {
            ProducerAction::None
        };
        self.transition(action, false)
    }

    fn transition(&self, action: ProducerAction, shed_backlog: bool) -> ProducerPauseTransition {
        ProducerPauseTransition {
            action,
            shed_backlog,
            effective_paused: self.effective_paused(),
            client_paused: self.client_paused,
            stream_backpressured: self.stream_backpressured,
            next_deadline_ms: self.next_deadline_ms(),
            pending_bytes: self.pending_bytes,
            watermark_pressured: self.watermark_pressured,
        }
    }
}

#[derive(Debug, Clone, Default)]
struct ClientBacklog {
    queued_chars: BTreeMap<String, usize>,
    queued_metadata_bytes: BTreeMap<String, usize>,
    pending_write_bytes: BTreeMap<String, usize>,
}

impl ClientBacklog {
    fn is_empty(&self) -> bool {
        self.queued_chars.is_empty()
            && self.queued_metadata_bytes.is_empty()
            && self.pending_write_bytes.is_empty()
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ClientBacklogSnapshot {
    pub client_id: String,
    #[serde(default)]
    pub queued_chars: BTreeMap<String, usize>,
    #[serde(default)]
    pub queued_metadata_bytes: BTreeMap<String, usize>,
    #[serde(default)]
    pub pending_write_bytes: BTreeMap<String, usize>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BackpressureDecision {
    pub pressured: bool,
    pub total_bytes: usize,
    pub pause_sessions: Vec<String>,
    pub resume_sessions: Vec<String>,
    pub paused_sessions: Vec<String>,
    pub stall_released_sessions: Vec<String>,
}

/// Multi-client, multi-session stream backpressure controller mirroring `DaemonStreamBackpressure`.
#[derive(Debug, Clone)]
pub struct StreamBackpressureController {
    global_high_water_bytes: usize,
    global_low_water_bytes: usize,
    session_high_water_bytes: usize,
    session_low_water_bytes: usize,
    clients: BTreeMap<String, ClientBacklog>,
    paused_sessions: BTreeSet<String>,
    stall_released_sessions: BTreeSet<String>,
    pressured: bool,
}

impl Default for StreamBackpressureController {
    fn default() -> Self {
        Self::new(
            DEFAULT_GLOBAL_HIGH_WATER_BYTES,
            DEFAULT_GLOBAL_LOW_WATER_BYTES,
            DEFAULT_SESSION_HIGH_WATER_BYTES,
            DEFAULT_SESSION_LOW_WATER_BYTES,
        )
    }
}

impl StreamBackpressureController {
    pub fn new(
        global_high_water_bytes: usize,
        global_low_water_bytes: usize,
        session_high_water_bytes: usize,
        session_low_water_bytes: usize,
    ) -> Self {
        Self {
            global_high_water_bytes,
            global_low_water_bytes: global_low_water_bytes.min(global_high_water_bytes),
            session_high_water_bytes,
            session_low_water_bytes: session_low_water_bytes.min(session_high_water_bytes),
            clients: BTreeMap::new(),
            paused_sessions: BTreeSet::new(),
            stall_released_sessions: BTreeSet::new(),
            pressured: false,
        }
    }

    pub fn replace_clients(&mut self, snapshots: Vec<ClientBacklogSnapshot>) {
        self.clients.clear();
        for snap in snapshots {
            let backlog = ClientBacklog {
                queued_chars: snap.queued_chars,
                queued_metadata_bytes: snap.queued_metadata_bytes,
                pending_write_bytes: snap.pending_write_bytes,
            };
            if !backlog.is_empty() {
                self.clients.insert(snap.client_id, backlog);
            }
        }
    }

    pub fn release_stalled_session(&mut self, session_id: &str) -> bool {
        self.stall_released_sessions.insert(session_id.to_string());
        self.paused_sessions.remove(session_id)
    }

    pub fn is_stall_released(&self, session_id: &str) -> bool {
        self.stall_released_sessions.contains(session_id)
    }

    pub fn clear(&mut self, client_id: Option<&str>) {
        match client_id {
            None => {
                self.clients.clear();
                self.stall_released_sessions.clear();
            }
            Some(id) => {
                self.clients.remove(id);
            }
        }
    }

    /// Evaluates global and per-session watermarks with hysteresis, matching `DaemonStreamBackpressure.refresh`.
    pub fn evaluate(
        &mut self,
        droppable_sessions: &BTreeSet<String>,
        session_owners: &BTreeMap<String, String>,
    ) -> BackpressureDecision {
        let mut bytes_by_session: BTreeMap<String, usize> = BTreeMap::new();
        let mut accounted_sessions: BTreeSet<String> = BTreeSet::new();
        let mut total: usize = 0;

        for (client_id, client) in &self.clients {
            for (session_id, &chars) in &client.queued_chars {
                accounted_sessions.insert(session_id.clone());
                if droppable_sessions.contains(session_id)
                    || self.stall_released_sessions.contains(session_id)
                {
                    continue;
                }
                let bytes = chars.saturating_mul(2);
                total = total.saturating_add(bytes);
                if Self::owns_session(session_owners, client_id, session_id) {
                    *bytes_by_session.entry(session_id.clone()).or_insert(0) += bytes;
                }
            }

            for counts in [&client.queued_metadata_bytes, &client.pending_write_bytes] {
                for (session_id, &bytes) in counts {
                    accounted_sessions.insert(session_id.clone());
                    total = total.saturating_add(bytes);
                    if Self::owns_session(session_owners, client_id, session_id) {
                        *bytes_by_session.entry(session_id.clone()).or_insert(0) += bytes;
                    }
                }
            }
        }

        if total >= self.global_high_water_bytes {
            self.pressured = true;
        } else if total <= self.global_low_water_bytes {
            self.pressured = false;
        }

        let mut resume_sessions = Vec::new();
        let paused_snapshot: Vec<String> = self.paused_sessions.iter().cloned().collect();
        for session_id in paused_snapshot {
            let session_bytes = bytes_by_session.get(&session_id).copied().unwrap_or(0);
            if !self.pressured || session_bytes <= self.session_low_water_bytes {
                self.paused_sessions.remove(&session_id);
                resume_sessions.push(session_id);
            }
        }

        let mut pause_sessions = Vec::new();
        if self.pressured {
            for (session_id, bytes) in &bytes_by_session {
                if *bytes >= self.session_high_water_bytes
                    && !self.stall_released_sessions.contains(session_id)
                {
                    self.paused_sessions.insert(session_id.clone());
                    pause_sessions.push(session_id.clone());
                }
            }
        }

        self.stall_released_sessions
            .retain(|session_id| accounted_sessions.contains(session_id));

        BackpressureDecision {
            pressured: self.pressured,
            total_bytes: total,
            pause_sessions,
            resume_sessions,
            paused_sessions: self.paused_sessions.iter().cloned().collect(),
            stall_released_sessions: self.stall_released_sessions.iter().cloned().collect(),
        }
    }

    fn owns_session(
        session_owners: &BTreeMap<String, String>,
        client_id: &str,
        session_id: &str,
    ) -> bool {
        match session_owners.get(session_id) {
            None => true,
            Some(owner) => owner == client_id,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn high_and_low_watermarks_enforce_hysteresis() {
        let mut state = SessionProducerPauseState::new(
            1024,
            256,
            PRODUCER_PAUSE_FAILSAFE_MS,
            STREAM_BACKPRESSURE_STALL_WATCHDOG_MS,
        );

        // Below high watermark -> no pause
        let t1 = state.record_produced(900, true, true, 100);
        assert_eq!(t1.action, ProducerAction::None);
        assert!(!t1.effective_paused);

        // Crossing high watermark -> pause + stall watchdog armed
        let t2 = state.record_produced(200, true, true, 200);
        assert_eq!(t2.action, ProducerAction::Pause);
        assert!(t2.effective_paused);
        assert!(t2.stream_backpressured);
        assert_eq!(
            t2.next_deadline_ms,
            Some(200 + STREAM_BACKPRESSURE_STALL_WATCHDOG_MS)
        );

        // Repeated production does not postpone the stall watchdog
        let t3 = state.record_produced(500, true, true, 5_000);
        assert_eq!(t3.action, ProducerAction::None);
        assert_eq!(
            t3.next_deadline_ms,
            Some(200 + STREAM_BACKPRESSURE_STALL_WATCHDOG_MS)
        );

        // Draining into hysteresis band (still > 256) stays paused
        let t4 = state.record_consumed(1000); // pending = 600
        assert_eq!(t4.action, ProducerAction::None);
        assert!(t4.effective_paused);

        // Draining to <= low watermark resumes producer
        let t5 = state.record_consumed(400); // pending = 200 <= 256
        assert_eq!(t5.action, ProducerAction::Resume);
        assert!(!t5.effective_paused);
        assert_eq!(t5.next_deadline_ms, None);
    }

    #[test]
    fn client_failsafe_and_stream_stall_watchdogs_fire_independently() {
        let mut state = SessionProducerPauseState::new(1024, 256, 5_000, 60_000);

        let t1 = state.pause_client(1_000);
        assert_eq!(t1.action, ProducerAction::Pause);
        assert_eq!(t1.next_deadline_ms, Some(6_000));

        // Client pause failsafe fires at 6_000 -> resumes
        let t2 = state.tick(6_000);
        assert_eq!(t2.action, ProducerAction::Resume);
        assert!(!t2.shed_backlog);
        assert!(!t2.effective_paused);

        // Stream backpressure + client pause overlapping: client failsafe must not resume while stream is paused
        state.set_stream_backpressured(true, true, true, 10_000);
        state.pause_client(11_000);
        let t3 = state.tick(16_000);
        assert_eq!(t3.action, ProducerAction::None);
        assert!(!t3.client_paused);
        assert!(t3.stream_backpressured);

        // Stream stall watchdog fires at 70_000 -> sheds backlog and resumes
        let t4 = state.tick(70_000);
        assert_eq!(t4.action, ProducerAction::Resume);
        assert!(t4.shed_backlog);
        assert!(!t4.effective_paused);
    }

    #[test]
    fn release_clears_latches_and_respects_resume_flag() {
        let mut state = SessionProducerPauseState::new(1024, 256, 5_000, 60_000);
        state.pause_client(100);
        let t_no_resume = state.release(false);
        assert_eq!(t_no_resume.action, ProducerAction::None);
        assert!(!t_no_resume.effective_paused);

        state.set_stream_backpressured(true, true, true, 200);
        let t_resume = state.release(true);
        assert_eq!(t_resume.action, ProducerAction::Resume);
        assert!(!t_resume.effective_paused);
    }

    #[test]
    fn global_and_session_backpressure_watermarks_match_daemon_semantics() {
        let mut ctrl = StreamBackpressureController::new(1000, 300, 200, 100);
        let droppable = BTreeSet::new();
        let mut owners = BTreeMap::new();
        owners.insert("s1".to_string(), "c1".to_string());
        owners.insert("s2".to_string(), "c1".to_string());

        // Total = 2*500 (s1=1000) + 2*50 (s2=100) = 1100 >= 1000 -> pressured; only s1 >= 200 pauses
        let mut queued = BTreeMap::new();
        queued.insert("s1".to_string(), 500);
        queued.insert("s2".to_string(), 50);
        ctrl.replace_clients(vec![ClientBacklogSnapshot {
            client_id: "c1".to_string(),
            queued_chars: queued,
            queued_metadata_bytes: BTreeMap::new(),
            pending_write_bytes: BTreeMap::new(),
        }]);
        let d1 = ctrl.evaluate(&droppable, &owners);
        assert!(d1.pressured);
        assert_eq!(d1.pause_sessions, vec!["s1".to_string()]);
        assert!(d1.resume_sessions.is_empty());

        // Drop s1 to 40 chars (80 bytes <= 100), total = 180 <= 300 -> unpressured & s1 resumes
        let mut queued2 = BTreeMap::new();
        queued2.insert("s1".to_string(), 40);
        queued2.insert("s2".to_string(), 50);
        ctrl.replace_clients(vec![ClientBacklogSnapshot {
            client_id: "c1".to_string(),
            queued_chars: queued2,
            queued_metadata_bytes: BTreeMap::new(),
            pending_write_bytes: BTreeMap::new(),
        }]);
        let d2 = ctrl.evaluate(&droppable, &owners);
        assert!(!d2.pressured);
        assert_eq!(d2.resume_sessions, vec!["s1".to_string()]);
    }
}
