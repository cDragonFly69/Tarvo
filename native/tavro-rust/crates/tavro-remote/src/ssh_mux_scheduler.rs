//! Deterministic SSH multiplexer writer lane fair scheduler with bounded backpressure queues.
//!
//! Pure scheduling and admission decisions only: callers own transport writes, Buffers, and drain events.

use serde::{Deserialize, Serialize};
use std::collections::VecDeque;

pub const CONTROL_WRITES_BEFORE_ORDINARY: usize = 4;
pub const MULTIPLEXER_ORDINARY_QUEUE_MAX_BYTES: usize = 2 * 1024 * 1024;
pub const MULTIPLEXER_CONTROL_RESERVE_BYTES: usize = 16 * 1024 * 1024 + 13;
pub const ORDINARY_QUEUE_MAX_FRAMES: usize = 2048;
pub const CONTROL_QUEUE_MAX_FRAMES: usize = 512;

/// Hard ceilings that prevent untrusted callers from requesting unbounded queues (BUG-001).
pub const HARD_MAX_TOTAL_FRAMES: usize = 8192;
pub const HARD_MAX_TOTAL_BYTES: usize = 64 * 1024 * 1024;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum MultiplexerWriterLane {
    Ordinary,
    Control,
    Liveness,
}

impl MultiplexerWriterLane {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Ordinary => "ordinary",
            Self::Control => "control",
            Self::Liveness => "liveness",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MuxQueueItem {
    pub id: u64,
    #[serde(default)]
    pub bytes: usize,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MuxLaneLimits {
    #[serde(default = "default_ordinary_max_bytes")]
    pub ordinary_max_bytes: usize,
    #[serde(default = "default_ordinary_max_frames")]
    pub ordinary_max_frames: usize,
    #[serde(default = "default_control_max_bytes")]
    pub control_max_bytes: usize,
    #[serde(default = "default_control_max_frames")]
    pub control_max_frames: usize,
    #[serde(default = "default_control_writes_before_ordinary")]
    pub control_writes_before_ordinary: usize,
}

fn default_ordinary_max_bytes() -> usize {
    MULTIPLEXER_ORDINARY_QUEUE_MAX_BYTES
}
fn default_ordinary_max_frames() -> usize {
    ORDINARY_QUEUE_MAX_FRAMES
}
fn default_control_max_bytes() -> usize {
    MULTIPLEXER_CONTROL_RESERVE_BYTES
}
fn default_control_max_frames() -> usize {
    CONTROL_QUEUE_MAX_FRAMES
}
fn default_control_writes_before_ordinary() -> usize {
    CONTROL_WRITES_BEFORE_ORDINARY
}

impl Default for MuxLaneLimits {
    fn default() -> Self {
        Self {
            ordinary_max_bytes: MULTIPLEXER_ORDINARY_QUEUE_MAX_BYTES,
            ordinary_max_frames: ORDINARY_QUEUE_MAX_FRAMES,
            control_max_bytes: MULTIPLEXER_CONTROL_RESERVE_BYTES,
            control_max_frames: CONTROL_QUEUE_MAX_FRAMES,
            control_writes_before_ordinary: CONTROL_WRITES_BEFORE_ORDINARY,
        }
    }
}

impl MuxLaneLimits {
    pub fn clamped(self) -> Self {
        Self {
            ordinary_max_bytes: self.ordinary_max_bytes.min(HARD_MAX_TOTAL_BYTES),
            ordinary_max_frames: self.ordinary_max_frames.min(HARD_MAX_TOTAL_FRAMES),
            control_max_bytes: self.control_max_bytes.min(HARD_MAX_TOTAL_BYTES),
            control_max_frames: self.control_max_frames.min(HARD_MAX_TOTAL_FRAMES),
            control_writes_before_ordinary: self.control_writes_before_ordinary.max(1),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct MuxSchedulerState {
    #[serde(default)]
    pub ordinary: VecDeque<MuxQueueItem>,
    #[serde(default)]
    pub control: VecDeque<MuxQueueItem>,
    #[serde(default)]
    pub liveness: VecDeque<MuxQueueItem>,
    #[serde(default)]
    pub control_writes_since_ordinary: usize,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MuxAdmissionResult {
    pub admitted: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub reason: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MuxSelectResult {
    pub selected_id: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub lane: Option<MultiplexerWriterLane>,
    pub state: MuxSchedulerState,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MuxClearResult {
    pub cleared_ids: Vec<u64>,
    pub state: MuxSchedulerState,
}

pub fn check_mux_admission(
    lane: MultiplexerWriterLane,
    bytes: usize,
    retained_ordinary_bytes: usize,
    retained_ordinary_frames: usize,
    retained_control_bytes: usize,
    retained_control_frames: usize,
    limits: MuxLaneLimits,
) -> MuxAdmissionResult {
    let limits = limits.clamped();
    let (byte_limit, retained_bytes, frame_limit, retained_frames) = match lane {
        MultiplexerWriterLane::Ordinary => (
            limits.ordinary_max_bytes,
            retained_ordinary_bytes,
            limits.ordinary_max_frames,
            retained_ordinary_frames,
        ),
        MultiplexerWriterLane::Control | MultiplexerWriterLane::Liveness => (
            limits.control_max_bytes,
            retained_control_bytes,
            limits.control_max_frames,
            retained_control_frames,
        ),
    };
    let next_bytes = retained_bytes.checked_add(bytes);
    if next_bytes.is_some_and(|total| total <= byte_limit) && retained_frames < frame_limit {
        MuxAdmissionResult {
            admitted: true,
            reason: None,
        }
    } else {
        MuxAdmissionResult {
            admitted: false,
            reason: Some(format!(
                "Multiplexer {} write queue exceeded its bounded capacity",
                lane.as_str()
            )),
        }
    }
}

impl MuxSchedulerState {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn validate_bounds(&self) -> Result<(), String> {
        let total_frames = self.ordinary.len() + self.control.len() + self.liveness.len();
        if total_frames > HARD_MAX_TOTAL_FRAMES {
            return Err(format!(
                "Multiplexer scheduler total frames {total_frames} exceeds hard limit {HARD_MAX_TOTAL_FRAMES}"
            ));
        }
        let total_bytes: usize = self
            .ordinary
            .iter()
            .chain(self.control.iter())
            .chain(self.liveness.iter())
            .try_fold(0usize, |acc, item| acc.checked_add(item.bytes))
            .ok_or_else(|| "Multiplexer scheduler byte total overflowed".to_string())?;
        if total_bytes > HARD_MAX_TOTAL_BYTES {
            return Err(format!(
                "Multiplexer scheduler total bytes {total_bytes} exceeds hard limit {HARD_MAX_TOTAL_BYTES}"
            ));
        }
        Ok(())
    }

    pub fn queued_ordinary_bytes(&self) -> usize {
        self.ordinary.iter().fold(0usize, |acc, item| acc.saturating_add(item.bytes))
    }

    pub fn queued_control_bytes(&self) -> usize {
        self.control
            .iter()
            .chain(self.liveness.iter())
            .fold(0usize, |acc, item| acc.saturating_add(item.bytes))
    }

    pub fn enqueue(
        &mut self,
        item: MuxQueueItem,
        lane: MultiplexerWriterLane,
        limits: MuxLaneLimits,
    ) -> MuxAdmissionResult {
        let admission = check_mux_admission(
            lane,
            item.bytes,
            self.queued_ordinary_bytes(),
            self.ordinary.len(),
            self.queued_control_bytes(),
            self.control.len().saturating_add(self.liveness.len()),
            limits,
        );
        if !admission.admitted {
            return admission;
        }
        match lane {
            MultiplexerWriterLane::Ordinary => self.ordinary.push_back(item),
            MultiplexerWriterLane::Control => self.control.push_back(item),
            MultiplexerWriterLane::Liveness => self.liveness.push_back(item),
        }
        admission
    }

    pub fn select(&mut self, limits: MuxLaneLimits) -> Option<(u64, MultiplexerWriterLane)> {
        let control_burst = limits.clamped().control_writes_before_ordinary;
        if let Some(item) = self.liveness.pop_front() {
            return Some((item.id, MultiplexerWriterLane::Liveness));
        }
        if !self.control.is_empty()
            && (self.ordinary.is_empty() || self.control_writes_since_ordinary < control_burst)
        {
            self.control_writes_since_ordinary =
                self.control_writes_since_ordinary.saturating_add(1);
            if let Some(item) = self.control.pop_front() {
                return Some((item.id, MultiplexerWriterLane::Control));
            }
        }
        if let Some(item) = self.ordinary.pop_front() {
            self.control_writes_since_ordinary = 0;
            return Some((item.id, MultiplexerWriterLane::Ordinary));
        }
        self.control
            .pop_front()
            .map(|item| (item.id, MultiplexerWriterLane::Control))
    }

    pub fn clear(&mut self) -> Vec<u64> {
        self.control_writes_since_ordinary = 0;
        let mut cleared =
            Vec::with_capacity(self.liveness.len() + self.control.len() + self.ordinary.len());
        cleared.extend(self.liveness.drain(..).map(|item| item.id));
        cleared.extend(self.control.drain(..).map(|item| item.id));
        cleared.extend(self.ordinary.drain(..).map(|item| item.id));
        cleared
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn fairness_schedule_prioritizes_liveness_and_prevents_ordinary_starvation() {
        let mut state = MuxSchedulerState::new();
        let limits = MuxLaneLimits::default();
        for id in 1..=6 {
            assert!(
                state
                    .enqueue(MuxQueueItem { id, bytes: 10 }, MultiplexerWriterLane::Control, limits)
                    .admitted
            );
        }
        for id in 101..=102 {
            assert!(
                state
                    .enqueue(MuxQueueItem { id, bytes: 10 }, MultiplexerWriterLane::Ordinary, limits)
                    .admitted
            );
        }
        assert!(
            state
                .enqueue(MuxQueueItem { id: 999, bytes: 8 }, MultiplexerWriterLane::Liveness, limits)
                .admitted
        );

        let mut order = Vec::new();
        while let Some((id, _lane)) = state.select(limits) {
            order.push(id);
        }
        // Liveness first, then 4 control, then 1 ordinary, then remaining 2 control, then 1 ordinary.
        assert_eq!(order, vec![999, 1, 2, 3, 4, 101, 5, 6, 102]);
    }

    #[test]
    fn enforces_strict_frame_and_byte_backpressure_bounds() {
        let mut state = MuxSchedulerState::new();
        let limits = MuxLaneLimits {
            ordinary_max_bytes: 100,
            ordinary_max_frames: 2,
            control_max_bytes: 50,
            control_max_frames: 1,
            control_writes_before_ordinary: 4,
        };
        assert!(
            state
                .enqueue(MuxQueueItem { id: 1, bytes: 60 }, MultiplexerWriterLane::Ordinary, limits)
                .admitted
        );
        // Exceeds byte limit (60 + 41 > 100)
        let over_bytes = state.enqueue(
            MuxQueueItem { id: 2, bytes: 41 },
            MultiplexerWriterLane::Ordinary,
            limits,
        );
        assert!(!over_bytes.admitted);
        assert!(over_bytes.reason.unwrap().contains("ordinary"));

        // Fits byte limit (60 + 40 == 100)
        assert!(
            state
                .enqueue(MuxQueueItem { id: 2, bytes: 40 }, MultiplexerWriterLane::Ordinary, limits)
                .admitted
        );
        // Exceeds frame limit (2 >= 2)
        let over_frames = state.enqueue(
            MuxQueueItem { id: 3, bytes: 0 },
            MultiplexerWriterLane::Ordinary,
            limits,
        );
        assert!(!over_frames.admitted);

        // Control lane is independent of ordinary lane capacity.
        assert!(
            state
                .enqueue(MuxQueueItem { id: 10, bytes: 50 }, MultiplexerWriterLane::Control, limits)
                .admitted
        );
        assert!(
            !state
                .enqueue(MuxQueueItem { id: 11, bytes: 1 }, MultiplexerWriterLane::Control, limits)
                .admitted
        );
    }

    #[test]
    fn clear_drains_liveness_then_control_then_ordinary_and_resets_counter() {
        let mut state = MuxSchedulerState::new();
        let limits = MuxLaneLimits::default();
        state.enqueue(MuxQueueItem { id: 1, bytes: 1 }, MultiplexerWriterLane::Ordinary, limits);
        state.enqueue(MuxQueueItem { id: 2, bytes: 1 }, MultiplexerWriterLane::Control, limits);
        state.enqueue(MuxQueueItem { id: 3, bytes: 1 }, MultiplexerWriterLane::Liveness, limits);
        state.control_writes_since_ordinary = 3;

        let cleared = state.clear();
        assert_eq!(cleared, vec![3, 2, 1]);
        assert_eq!(state.control_writes_since_ordinary, 0);
        assert!(state.select(limits).is_none());
    }
}
