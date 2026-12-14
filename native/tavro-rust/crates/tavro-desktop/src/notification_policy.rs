use serde::{Deserialize, Serialize};
use std::io::{BufRead, Write};

pub const DEFAULT_NOTIFICATION_COOLDOWN_MS: i64 = 5_000;
pub const MAX_RECENT_NOTIFICATION_KEYS: usize = 50;
pub const MAX_QUIET_MINUTES_PER_DAY: u16 = 1_440;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NotificationCooldownEntry {
    pub key: String,
    pub timestamp_ms: i64,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct QuietHoursWindow {
    #[serde(default)]
    pub enabled: bool,
    /// Minutes since local midnight [0, 1439].
    #[serde(default)]
    pub start_minutes: u16,
    /// Minutes since local midnight [0, 1439].
    #[serde(default)]
    pub end_minutes: u16,
    /// Current local minutes since midnight [0, 1439].
    #[serde(default)]
    pub now_minutes: u16,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NotificationPolicySettings {
    pub enabled: bool,
    pub agent_task_complete: bool,
    pub agent_needs_input: bool,
    pub terminal_bell: bool,
    pub suppress_when_focused: bool,
    #[serde(default)]
    pub muted_notification_source_ids: Vec<String>,
    #[serde(default)]
    pub quiet_hours: Option<QuietHoursWindow>,
    #[serde(default)]
    pub respect_os_focus_mode: bool,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NotificationDeliveryEvalInput {
    pub source: String,
    #[serde(default)]
    pub agent_state: Option<String>,
    #[serde(default)]
    pub priority: Option<String>,
    #[serde(default)]
    pub attention_kind: Option<String>,
    #[serde(default)]
    pub execution_host: Option<String>,
    #[serde(default)]
    pub attention_key: Option<String>,
    #[serde(default)]
    pub worktree_id: Option<String>,
    #[serde(default)]
    pub worktree_label: Option<String>,
    #[serde(default)]
    pub notification_source_id: Option<String>,
    #[serde(default)]
    pub is_active_worktree: bool,
    #[serde(default)]
    pub window_visible: bool,
    #[serde(default)]
    pub window_focused: bool,
    #[serde(default)]
    pub os_focus_active: bool,
    #[serde(default)]
    pub was_read: bool,
    #[serde(default)]
    pub mobile_delivered_by_host: bool,
    #[serde(default)]
    pub has_mobile_dispatcher: bool,
    #[serde(default)]
    pub notification_supported: bool,
    pub now_ms: i64,
    #[serde(default)]
    pub cooldown_ms: Option<i64>,
    #[serde(default)]
    pub max_cooldown_keys: Option<usize>,
    pub settings: NotificationPolicySettings,
    #[serde(default)]
    pub recent_desktop_cooldowns: Vec<NotificationCooldownEntry>,
    #[serde(default)]
    pub recent_mobile_cooldowns: Vec<NotificationCooldownEntry>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NotificationDeliveryDecision {
    pub should_deliver_desktop: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub suppress_reason: Option<String>,
    pub desktop_allowed: bool,
    pub host_muted: bool,
    pub should_set_tray_attention: bool,
    pub should_dispatch_mobile: bool,
    pub urgent_needs_you: bool,
    pub bypass_cooldown: bool,
    pub bypass_quiet_hours: bool,
    pub bypass_read_interval: bool,
    pub flush_immediately: bool,
    pub desktop_dedupe_key: String,
    pub mobile_dedupe_key: String,
    pub updated_desktop_cooldowns: Vec<NotificationCooldownEntry>,
    pub updated_mobile_cooldowns: Vec<NotificationCooldownEntry>,
}

/// High-priority human intervention alerts (`needs_you`, `permission-required`, `access`)
/// must bypass cooldown, quiet hours, and read-interval throttling per BUG-004 / BUG-017.
pub fn is_urgent_needs_you(
    source: &str,
    agent_state: Option<&str>,
    priority: Option<&str>,
    attention_kind: Option<&str>,
) -> bool {
    if matches!(
        priority,
        Some("urgent" | "needs_you" | "needs-you" | "high")
    ) {
        return true;
    }
    if matches!(
        attention_kind,
        Some("needs_you" | "needs-you" | "permission-required" | "access")
    ) {
        return true;
    }
    if matches!(
        agent_state,
        Some("needs_you" | "needs-you" | "permission-required")
    ) {
        return true;
    }
    source == "agent-task-complete" && matches!(agent_state, Some("needs_you" | "needs-you"))
}

pub fn is_agent_needs_input_alert(source: &str, agent_state: Option<&str>) -> bool {
    source == "agent-task-complete"
        && matches!(
            agent_state,
            Some("blocked" | "waiting" | "needs-input" | "needs_you" | "needs-you" | "permission-required")
        )
}

pub fn is_notification_source_enabled(
    settings: &NotificationPolicySettings,
    source: &str,
    agent_state: Option<&str>,
) -> bool {
    if !settings.enabled {
        return false;
    }
    if source == "terminal-bell" {
        return settings.terminal_bell;
    }
    if source != "agent-task-complete" {
        return true;
    }
    if is_agent_needs_input_alert(source, agent_state) {
        settings.agent_needs_input
    } else {
        settings.agent_task_complete
    }
}

pub fn is_within_quiet_hours(window: &QuietHoursWindow) -> bool {
    if !window.enabled {
        return false;
    }
    let start = window.start_minutes % MAX_QUIET_MINUTES_PER_DAY;
    let end = window.end_minutes % MAX_QUIET_MINUTES_PER_DAY;
    let now = window.now_minutes % MAX_QUIET_MINUTES_PER_DAY;
    if start == end {
        return false;
    }
    if start < end {
        now >= start && now < end
    } else {
        now >= start || now < end
    }
}

pub fn reserve_notification_cooldown(
    entries: &[NotificationCooldownEntry],
    dedupe_key: &str,
    now_ms: i64,
    cooldown_ms: i64,
    max_keys: usize,
) -> (bool, Vec<NotificationCooldownEntry>) {
    let cap = max_keys.clamp(1, MAX_RECENT_NOTIFICATION_KEYS);
    let effective_cooldown = cooldown_ms.max(0);

    let last_sent_at = entries
        .iter()
        .rev()
        .find(|entry| entry.key == dedupe_key)
        .map(|entry| entry.timestamp_ms)
        .unwrap_or(0);

    if now_ms.saturating_sub(last_sent_at) < effective_cooldown {
        let mut kept = entries.to_vec();
        if kept.len() > cap {
            let drop_count = kept.len() - cap;
            kept.drain(0..drop_count);
        }
        return (false, kept);
    }

    let mut next: Vec<NotificationCooldownEntry> = entries
        .iter()
        .filter(|entry| entry.key != dedupe_key)
        .cloned()
        .collect();
    next.push(NotificationCooldownEntry {
        key: dedupe_key.to_string(),
        timestamp_ms: now_ms,
    });

    if next.len() > cap {
        next.retain(|entry| now_ms.saturating_sub(entry.timestamp_ms) < effective_cooldown);
    }
    if next.len() > cap {
        let drop_count = next.len() - cap;
        next.drain(0..drop_count);
    }

    (true, next)
}

fn build_desktop_dedupe_key(input: &NotificationDeliveryEvalInput) -> String {
    let target = input
        .attention_key
        .as_deref()
        .or(input.worktree_id.as_deref())
        .or(input.worktree_label.as_deref())
        .unwrap_or("global");
    serde_json::to_string(&(input.execution_host.as_deref(), target))
        .unwrap_or_else(|_| format!("global:{target}"))
}

fn build_mobile_dedupe_key(
    desktop_allowed: bool,
    source: &str,
    agent_state: Option<&str>,
    desktop_dedupe_key: &str,
) -> String {
    serde_json::to_string(&(desktop_allowed, source, agent_state, desktop_dedupe_key))
        .unwrap_or_else(|_| format!("{desktop_allowed}:{source}:{desktop_dedupe_key}"))
}

pub fn evaluate_notification_delivery(
    input: &NotificationDeliveryEvalInput,
) -> NotificationDeliveryDecision {
    let cooldown_ms = input
        .cooldown_ms
        .unwrap_or(DEFAULT_NOTIFICATION_COOLDOWN_MS);
    let max_keys = input
        .max_cooldown_keys
        .unwrap_or(MAX_RECENT_NOTIFICATION_KEYS)
        .clamp(1, MAX_RECENT_NOTIFICATION_KEYS);

    let urgent = is_urgent_needs_you(
        &input.source,
        input.agent_state.as_deref(),
        input.priority.as_deref(),
        input.attention_kind.as_deref(),
    );
    let desktop_dedupe_key = build_desktop_dedupe_key(input);
    let desktop_allowed = is_notification_source_enabled(
        &input.settings,
        &input.source,
        input.agent_state.as_deref(),
    );
    let host_muted = input.notification_source_id.as_deref().is_some_and(|id| {
        input
            .settings
            .muted_notification_source_ids
            .iter()
            .any(|muted| muted == id)
    });
    let mobile_dedupe_key = build_mobile_dedupe_key(
        desktop_allowed,
        &input.source,
        input.agent_state.as_deref(),
        &desktop_dedupe_key,
    );

    if input.was_read {
        return NotificationDeliveryDecision {
            should_deliver_desktop: false,
            suppress_reason: Some("already-read".to_string()),
            desktop_allowed,
            host_muted,
            should_set_tray_attention: false,
            should_dispatch_mobile: false,
            urgent_needs_you: urgent,
            bypass_cooldown: urgent,
            bypass_quiet_hours: urgent,
            bypass_read_interval: urgent,
            flush_immediately: urgent,
            desktop_dedupe_key,
            mobile_dedupe_key,
            updated_desktop_cooldowns: input.recent_desktop_cooldowns.clone(),
            updated_mobile_cooldowns: input.recent_mobile_cooldowns.clone(),
        };
    }

    let should_set_tray_attention = (input.source == "agent-task-complete"
        || input.source == "terminal-bell"
        || urgent)
        && !input.window_visible;

    let mut updated_mobile_cooldowns = input.recent_mobile_cooldowns.clone();
    let should_dispatch_mobile = if !input.mobile_delivered_by_host
        && input.has_mobile_dispatcher
        && input.source != "test"
    {
        if urgent {
            let (_, next) = reserve_notification_cooldown(
                &input.recent_mobile_cooldowns,
                &mobile_dedupe_key,
                input.now_ms,
                0,
                max_keys,
            );
            updated_mobile_cooldowns = next;
            true
        } else {
            let (allowed, next) = reserve_notification_cooldown(
                &input.recent_mobile_cooldowns,
                &mobile_dedupe_key,
                input.now_ms,
                cooldown_ms,
                max_keys,
            );
            updated_mobile_cooldowns = next;
            allowed
        }
    } else {
        false
    };

    let mut updated_desktop_cooldowns = input.recent_desktop_cooldowns.clone();

    if !desktop_allowed || host_muted {
        let reason = if !input.settings.enabled {
            "disabled"
        } else if host_muted {
            "host-muted"
        } else {
            "source-disabled"
        };
        return NotificationDeliveryDecision {
            should_deliver_desktop: false,
            suppress_reason: Some(reason.to_string()),
            desktop_allowed,
            host_muted,
            should_set_tray_attention,
            should_dispatch_mobile,
            urgent_needs_you: urgent,
            bypass_cooldown: urgent,
            bypass_quiet_hours: urgent,
            bypass_read_interval: urgent,
            flush_immediately: urgent,
            desktop_dedupe_key,
            mobile_dedupe_key,
            updated_desktop_cooldowns,
            updated_mobile_cooldowns,
        };
    }

    if !urgent
        && input.settings.suppress_when_focused
        && input.is_active_worktree
        && input.window_focused
    {
        return NotificationDeliveryDecision {
            should_deliver_desktop: false,
            suppress_reason: Some("suppressed-focus".to_string()),
            desktop_allowed,
            host_muted,
            should_set_tray_attention,
            should_dispatch_mobile,
            urgent_needs_you: false,
            bypass_cooldown: false,
            bypass_quiet_hours: false,
            bypass_read_interval: false,
            flush_immediately: false,
            desktop_dedupe_key,
            mobile_dedupe_key,
            updated_desktop_cooldowns,
            updated_mobile_cooldowns,
        };
    }

    if !urgent
        && input.source != "test"
        && input
            .settings
            .quiet_hours
            .as_ref()
            .is_some_and(is_within_quiet_hours)
    {
        return NotificationDeliveryDecision {
            should_deliver_desktop: false,
            suppress_reason: Some("suppressed-quiet-hours".to_string()),
            desktop_allowed,
            host_muted,
            should_set_tray_attention,
            should_dispatch_mobile,
            urgent_needs_you: false,
            bypass_cooldown: false,
            bypass_quiet_hours: false,
            bypass_read_interval: false,
            flush_immediately: false,
            desktop_dedupe_key,
            mobile_dedupe_key,
            updated_desktop_cooldowns,
            updated_mobile_cooldowns,
        };
    }

    if !urgent
        && input.source != "test"
        && input.settings.respect_os_focus_mode
        && input.os_focus_active
    {
        return NotificationDeliveryDecision {
            should_deliver_desktop: false,
            suppress_reason: Some("suppressed-os-focus".to_string()),
            desktop_allowed,
            host_muted,
            should_set_tray_attention,
            should_dispatch_mobile,
            urgent_needs_you: false,
            bypass_cooldown: false,
            bypass_quiet_hours: false,
            bypass_read_interval: false,
            flush_immediately: false,
            desktop_dedupe_key,
            mobile_dedupe_key,
            updated_desktop_cooldowns,
            updated_mobile_cooldowns,
        };
    }

    if input.source != "test" {
        if urgent {
            let (_, next) = reserve_notification_cooldown(
                &input.recent_desktop_cooldowns,
                &desktop_dedupe_key,
                input.now_ms,
                0,
                max_keys,
            );
            updated_desktop_cooldowns = next;
        } else {
            let (allowed, next) = reserve_notification_cooldown(
                &input.recent_desktop_cooldowns,
                &desktop_dedupe_key,
                input.now_ms,
                cooldown_ms,
                max_keys,
            );
            updated_desktop_cooldowns = next;
            if !allowed {
                return NotificationDeliveryDecision {
                    should_deliver_desktop: false,
                    suppress_reason: Some("cooldown".to_string()),
                    desktop_allowed,
                    host_muted,
                    should_set_tray_attention,
                    should_dispatch_mobile,
                    urgent_needs_you: false,
                    bypass_cooldown: false,
                    bypass_quiet_hours: false,
                    bypass_read_interval: false,
                    flush_immediately: false,
                    desktop_dedupe_key,
                    mobile_dedupe_key,
                    updated_desktop_cooldowns,
                    updated_mobile_cooldowns,
                };
            }
        }
    }

    if !input.notification_supported {
        return NotificationDeliveryDecision {
            should_deliver_desktop: false,
            suppress_reason: Some("not-supported".to_string()),
            desktop_allowed,
            host_muted,
            should_set_tray_attention,
            should_dispatch_mobile,
            urgent_needs_you: urgent,
            bypass_cooldown: urgent,
            bypass_quiet_hours: urgent,
            bypass_read_interval: urgent,
            flush_immediately: urgent,
            desktop_dedupe_key,
            mobile_dedupe_key,
            updated_desktop_cooldowns,
            updated_mobile_cooldowns,
        };
    }

    NotificationDeliveryDecision {
        should_deliver_desktop: true,
        suppress_reason: None,
        desktop_allowed,
        host_muted,
        should_set_tray_attention,
        should_dispatch_mobile,
        urgent_needs_you: urgent,
        bypass_cooldown: urgent,
        bypass_quiet_hours: urgent,
        bypass_read_interval: urgent,
        flush_immediately: urgent,
        desktop_dedupe_key,
        mobile_dedupe_key,
        updated_desktop_cooldowns,
        updated_mobile_cooldowns,
    }
}

/// Parses macOS `~/Library/DoNotDisturb/DB/Assertions.json`. Fails open (false) on malformed JSON.
pub fn parse_macos_focus_assertions(raw_json: &str) -> bool {
    let Ok(root) = serde_json::from_str::<serde_json::Value>(raw_json) else {
        return false;
    };
    let Some(entries) = root.get("data").and_then(serde_json::Value::as_array) else {
        return false;
    };
    entries.iter().any(|entry| {
        entry
            .get("storeAssertionRecords")
            .and_then(serde_json::Value::as_array)
            .is_some_and(|records| !records.is_empty())
    })
}

/// Windows Focus Assist profiles: 0 = Off, 1 = PriorityOnly, 2 = AlarmsOnly.
pub fn is_windows_focus_assist_profile_active(profile: i32) -> bool {
    matches!(profile, 1 | 2)
}

pub fn compute_desktop_away(
    idle_state: Option<&str>,
    idle_seconds: Option<f64>,
    threshold_seconds: f64,
) -> Option<bool> {
    if matches!(idle_state, Some("locked" | "idle")) {
        return Some(true);
    }
    let seconds = idle_seconds?;
    if seconds.is_finite() && seconds >= 0.0 && threshold_seconds.is_finite() {
        Some(seconds >= threshold_seconds)
    } else {
        None
    }
}

#[derive(Debug, Deserialize)]
#[serde(tag = "op", rename_all = "snake_case", rename_all_fields = "camelCase")]
pub enum NotificationPolicyRequest {
    EvaluateDelivery {
        input: Box<NotificationDeliveryEvalInput>,
    },
    ReserveCooldown {
        entries: Vec<NotificationCooldownEntry>,
        dedupe_key: String,
        now_ms: i64,
        #[serde(default)]
        cooldown_ms: Option<i64>,
        #[serde(default)]
        max_keys: Option<usize>,
    },
    ParseMacosFocus {
        raw_json: String,
    },
    ClassifyWindowsFocus {
        profile: i32,
    },
    ComputeDesktopAway {
        #[serde(default)]
        idle_state: Option<String>,
        #[serde(default)]
        idle_seconds: Option<f64>,
        threshold_seconds: f64,
    },
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NotificationPolicyResponse {
    pub ok: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub decision: Option<NotificationDeliveryDecision>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub allowed: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub updated_cooldowns: Option<Vec<NotificationCooldownEntry>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub focus_active: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub away: Option<Option<bool>>,
}

impl NotificationPolicyResponse {
    fn err(message: impl Into<String>) -> Self {
        Self {
            ok: false,
            error: Some(message.into()),
            decision: None,
            allowed: None,
            updated_cooldowns: None,
            focus_active: None,
            away: None,
        }
    }
}

pub fn handle_notification_policy_request(
    request: NotificationPolicyRequest,
) -> NotificationPolicyResponse {
    match request {
        NotificationPolicyRequest::EvaluateDelivery { input } => NotificationPolicyResponse {
            ok: true,
            error: None,
            decision: Some(evaluate_notification_delivery(&input)),
            allowed: None,
            updated_cooldowns: None,
            focus_active: None,
            away: None,
        },
        NotificationPolicyRequest::ReserveCooldown {
            entries,
            dedupe_key,
            now_ms,
            cooldown_ms,
            max_keys,
        } => {
            let (allowed, updated) = reserve_notification_cooldown(
                &entries,
                &dedupe_key,
                now_ms,
                cooldown_ms.unwrap_or(DEFAULT_NOTIFICATION_COOLDOWN_MS),
                max_keys.unwrap_or(MAX_RECENT_NOTIFICATION_KEYS),
            );
            NotificationPolicyResponse {
                ok: true,
                error: None,
                decision: None,
                allowed: Some(allowed),
                updated_cooldowns: Some(updated),
                focus_active: None,
                away: None,
            }
        }
        NotificationPolicyRequest::ParseMacosFocus { raw_json } => NotificationPolicyResponse {
            ok: true,
            error: None,
            decision: None,
            allowed: None,
            updated_cooldowns: None,
            focus_active: Some(parse_macos_focus_assertions(&raw_json)),
            away: None,
        },
        NotificationPolicyRequest::ClassifyWindowsFocus { profile } => NotificationPolicyResponse {
            ok: true,
            error: None,
            decision: None,
            allowed: None,
            updated_cooldowns: None,
            focus_active: Some(is_windows_focus_assist_profile_active(profile)),
            away: None,
        },
        NotificationPolicyRequest::ComputeDesktopAway {
            idle_state,
            idle_seconds,
            threshold_seconds,
        } => NotificationPolicyResponse {
            ok: true,
            error: None,
            decision: None,
            allowed: None,
            updated_cooldowns: None,
            focus_active: None,
            away: Some(compute_desktop_away(
                idle_state.as_deref(),
                idle_seconds,
                threshold_seconds,
            )),
        },
    }
}

pub fn serve_notification_policy<R: BufRead, W: Write>(
    reader: R,
    mut writer: W,
) -> std::io::Result<()> {
    for line in reader.lines() {
        let line = line?;
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }
        let response = match serde_json::from_str::<NotificationPolicyRequest>(trimmed) {
            Ok(req) => handle_notification_policy_request(req),
            Err(error) => {
                NotificationPolicyResponse::err(format!("invalid notification-policy request: {error}"))
            }
        };
        serde_json::to_writer(&mut writer, &response)?;
        writer.write_all(b"\n")?;
        writer.flush()?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn default_settings() -> NotificationPolicySettings {
        NotificationPolicySettings {
            enabled: true,
            agent_task_complete: true,
            agent_needs_input: true,
            terminal_bell: true,
            suppress_when_focused: true,
            muted_notification_source_ids: vec![],
            quiet_hours: Some(QuietHoursWindow {
                enabled: true,
                start_minutes: 22 * 60,
                end_minutes: 8 * 60,
                now_minutes: 23 * 60,
            }),
            respect_os_focus_mode: true,
        }
    }

    #[test]
    fn normal_notification_respects_quiet_hours_focus_and_cooldown() {
        let decision = evaluate_notification_delivery(&NotificationDeliveryEvalInput {
            source: "agent-task-complete".to_string(),
            agent_state: Some("finished".to_string()),
            is_active_worktree: false,
            window_visible: false,
            window_focused: false,
            os_focus_active: false,
            notification_supported: true,
            now_ms: 10_000,
            settings: default_settings(),
            ..Default::default()
        });
        assert!(!decision.should_deliver_desktop);
        assert_eq!(
            decision.suppress_reason.as_deref(),
            Some("suppressed-quiet-hours")
        );
        assert!(decision.should_set_tray_attention);
        assert!(!decision.urgent_needs_you);
    }

    #[test]
    fn urgent_needs_you_bypasses_cooldown_quiet_hours_and_focus() {
        let dedupe_key = build_desktop_dedupe_key(&NotificationDeliveryEvalInput {
            worktree_id: Some("wt-1".to_string()),
            ..Default::default()
        });
        let decision = evaluate_notification_delivery(&NotificationDeliveryEvalInput {
            source: "agent-task-complete".to_string(),
            agent_state: Some("needs_you".to_string()),
            priority: Some("needs_you".to_string()),
            worktree_id: Some("wt-1".to_string()),
            is_active_worktree: true,
            window_visible: true,
            window_focused: true,
            os_focus_active: true,
            notification_supported: true,
            has_mobile_dispatcher: true,
            now_ms: 10_500,
            settings: default_settings(),
            recent_desktop_cooldowns: vec![NotificationCooldownEntry {
                key: dedupe_key,
                timestamp_ms: 10_000,
            }],
            ..Default::default()
        });
        assert!(decision.should_deliver_desktop);
        assert_eq!(decision.suppress_reason, None);
        assert!(decision.urgent_needs_you);
        assert!(decision.bypass_cooldown);
        assert!(decision.bypass_quiet_hours);
        assert!(decision.bypass_read_interval);
        assert!(decision.flush_immediately);
        assert!(decision.should_dispatch_mobile);
    }

    #[test]
    fn cooldown_map_enforces_bounded_capacity() {
        let mut entries = Vec::new();
        for idx in 0..80 {
            let (allowed, next) = reserve_notification_cooldown(
                &entries,
                &format!("key-{idx}"),
                10_000 + idx as i64,
                5_000,
                MAX_RECENT_NOTIFICATION_KEYS,
            );
            assert!(allowed);
            entries = next;
        }
        assert!(entries.len() <= MAX_RECENT_NOTIFICATION_KEYS);
    }

    #[test]
    fn macos_and_windows_focus_helpers_parse_correctly() {
        assert!(parse_macos_focus_assertions(
            r#"{"data":[{"storeAssertionRecords":[{"assertionDetails":{}}]}]}"#
        ));
        assert!(!parse_macos_focus_assertions(
            r#"{"data":[{"storeAssertionRecords":[]}]}"#
        ));
        assert!(!parse_macos_focus_assertions("not json"));
        assert!(!is_windows_focus_assist_profile_active(0));
        assert!(is_windows_focus_assist_profile_active(1));
        assert!(is_windows_focus_assist_profile_active(2));
        assert_eq!(compute_desktop_away(Some("locked"), Some(0.0), 300.0), Some(true));
        assert_eq!(compute_desktop_away(Some("active"), Some(120.0), 300.0), Some(false));
    }
}
