use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::io::{BufRead, Write};

pub const MAX_ACCELERATOR_ENTRIES: usize = 256;
pub const MAX_TRAY_BADGE_COUNT: u32 = 9_999;

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CheckForUpdatesModifiers {
    #[serde(default)]
    pub triggered_by_accelerator: bool,
    #[serde(default)]
    pub alt_key: bool,
    #[serde(default)]
    pub meta_key: bool,
    #[serde(default)]
    pub ctrl_key: bool,
    #[serde(default)]
    pub shift_key: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CheckForUpdatesAction {
    pub include_prerelease: bool,
    pub include_perf_prerelease: bool,
    pub local_build: bool,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MenuRuleInput {
    pub platform: String,
    #[serde(default)]
    pub app_updates_enabled: bool,
    #[serde(default)]
    pub publisher_services_enabled: bool,
    #[serde(default)]
    pub has_quit_handler: bool,
    #[serde(default)]
    pub has_quit_and_stop_all_sessions: bool,
    #[serde(default)]
    pub current_appearance_default_on: Option<bool>,
    #[serde(default)]
    pub check_for_updates_modifiers: Option<CheckForUpdatesModifiers>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MenuRuleResult {
    pub is_mac: bool,
    pub check_for_updates_visible: bool,
    pub feature_tour_visible: bool,
    pub setup_guide_visible: bool,
    pub crash_report_visible: bool,
    pub quit_and_stop_all_sessions_visible: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub quit_accelerator: Option<String>,
    pub register_undo_redo_accelerators: bool,
    pub register_minimize_accelerator: bool,
    pub next_default_on_appearance_value: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub check_for_updates_action: Option<CheckForUpdatesAction>,
}

pub fn next_default_on_appearance_value(current: Option<bool>) -> bool {
    current == Some(false)
}

pub fn evaluate_check_for_updates_modifiers(
    platform: &str,
    modifiers: &CheckForUpdatesModifiers,
) -> CheckForUpdatesAction {
    let is_mac = platform == "darwin";
    let modifier_click = !modifiers.triggered_by_accelerator;
    let local_build = is_mac && modifier_click && modifiers.alt_key;
    let include_perf_prerelease = !local_build
        && modifier_click
        && if is_mac {
            modifiers.meta_key
        } else {
            modifiers.ctrl_key
        };
    let include_prerelease = !local_build && modifier_click && modifiers.shift_key;
    CheckForUpdatesAction {
        include_prerelease,
        include_perf_prerelease,
        local_build,
    }
}

pub fn evaluate_menu_state(input: &MenuRuleInput) -> MenuRuleResult {
    let is_mac = input.platform == "darwin";
    let is_win = input.platform == "win32";
    let quit_accelerator = if input.has_quit_handler && !is_win {
        Some("CmdOrCtrl+Q".to_string())
    } else {
        None
    };
    let check_for_updates_action = input
        .check_for_updates_modifiers
        .as_ref()
        .map(|mods| evaluate_check_for_updates_modifiers(&input.platform, mods));

    MenuRuleResult {
        is_mac,
        check_for_updates_visible: input.app_updates_enabled,
        feature_tour_visible: input.publisher_services_enabled,
        setup_guide_visible: input.publisher_services_enabled,
        crash_report_visible: input.publisher_services_enabled,
        quit_and_stop_all_sessions_visible: input.has_quit_and_stop_all_sessions,
        quit_accelerator,
        register_undo_redo_accelerators: is_mac,
        register_minimize_accelerator: is_mac,
        next_default_on_appearance_value: next_default_on_appearance_value(
            input.current_appearance_default_on,
        ),
        check_for_updates_action,
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MenuAcceleratorEntry {
    pub action_id: String,
    pub accelerator: String,
    #[serde(default = "default_true")]
    pub enabled: bool,
    #[serde(default = "default_true")]
    pub register_accelerator: bool,
}

fn default_true() -> bool {
    true
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AcceleratorConflict {
    pub normalized_accelerator: String,
    pub action_ids: Vec<String>,
    pub kind: String,
    pub reason: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AcceleratorConflictResult {
    pub conflicts: Vec<AcceleratorConflict>,
    pub evaluated_count: usize,
    pub truncated: bool,
}

pub fn normalize_accelerator(platform: &str, raw: &str) -> Option<String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return None;
    }
    let is_mac = platform == "darwin";
    let mut has_alt = false;
    let mut has_ctrl = false;
    let mut has_cmd = false;
    let mut has_shift = false;
    let mut key: Option<String> = None;

    for part in trimmed.split('+') {
        let token = part.trim();
        if token.is_empty() {
            continue;
        }
        match token.to_ascii_lowercase().as_str() {
            "cmdorctrl" | "commandorcontrol" => {
                if is_mac {
                    has_cmd = true;
                } else {
                    has_ctrl = true;
                }
            }
            "cmd" | "command" | "meta" | "super" => has_cmd = true,
            "ctrl" | "control" => has_ctrl = true,
            "alt" | "option" | "opt" => has_alt = true,
            "shift" => has_shift = true,
            other => {
                key = Some(other.to_ascii_uppercase());
            }
        }
    }

    let key = key?;
    let mut parts: Vec<&str> = Vec::with_capacity(5);
    if has_alt {
        parts.push("Alt");
    }
    if has_ctrl {
        parts.push("Ctrl");
    }
    if has_cmd {
        parts.push("Cmd");
    }
    if has_shift {
        parts.push("Shift");
    }
    let mut out = parts.join("+");
    if !out.is_empty() {
        out.push('+');
    }
    out.push_str(&key);
    Some(out)
}

pub fn detect_accelerator_conflicts(
    platform: &str,
    entries: &[MenuAcceleratorEntry],
) -> AcceleratorConflictResult {
    let is_mac = platform == "darwin";
    let truncated = entries.len() > MAX_ACCELERATOR_ENTRIES;
    let bounded = &entries[..entries.len().min(MAX_ACCELERATOR_ENTRIES)];

    let mut by_accel: BTreeMap<String, Vec<String>> = BTreeMap::new();
    let mut conflicts: Vec<AcceleratorConflict> = Vec::new();

    for entry in bounded {
        if !entry.enabled || !entry.register_accelerator {
            continue;
        }
        let Some(normalized) = normalize_accelerator(platform, &entry.accelerator) else {
            continue;
        };

        // Check platform/host-reserved accelerators that steal OS or terminal shortcuts.
        if is_mac && normalized == "Alt+Cmd+Q" {
            conflicts.push(AcceleratorConflict {
                normalized_accelerator: normalized.clone(),
                action_ids: vec![entry.action_id.clone()],
                kind: "reserved-os-shortcut".to_string(),
                reason: "macOS reserves Option+Cmd+Q for Quit and Keep Windows".to_string(),
            });
        } else if !is_mac && matches!(normalized.as_str(), "Ctrl+M" | "Ctrl+Z" | "Ctrl+Y") {
            conflicts.push(AcceleratorConflict {
                normalized_accelerator: normalized.clone(),
                action_ids: vec![entry.action_id.clone()],
                kind: "terminal-shortcut-collision".to_string(),
                reason: format!(
                    "{normalized} conflicts with terminal/DOM control shortcuts on non-macOS"
                ),
            });
        }

        let list = by_accel.entry(normalized).or_default();
        if !list.iter().any(|existing| existing == &entry.action_id) {
            list.push(entry.action_id.clone());
        }
    }

    for (normalized, action_ids) in by_accel {
        if action_ids.len() > 1 {
            conflicts.push(AcceleratorConflict {
                normalized_accelerator: normalized.clone(),
                action_ids,
                kind: "duplicate-binding".to_string(),
                reason: format!("multiple menu actions claim accelerator {normalized}"),
            });
        }
    }

    AcceleratorConflictResult {
        conflicts,
        evaluated_count: bounded.len(),
        truncated,
    }
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TrayStateInput {
    pub platform: String,
    #[serde(default)]
    pub is_dev_instance: bool,
    #[serde(default)]
    pub dev_instance_label: Option<String>,
    #[serde(default)]
    pub publisher_services_enabled: bool,
    #[serde(default)]
    pub has_quit_and_stop_all_sessions: bool,
    #[serde(default)]
    pub attention_active: bool,
    #[serde(default)]
    pub needs_you_count: u32,
    #[serde(default)]
    pub waiting_input_count: u32,
    #[serde(default)]
    pub unread_count: u32,
    #[serde(default)]
    pub bell_active: bool,
    #[serde(default)]
    pub activity_waiting_label: Option<String>,
    #[serde(default)]
    pub activity_waiting_suffix: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TrayStateReduction {
    pub tray_supported: bool,
    pub base_tooltip: String,
    pub tooltip: String,
    pub attention_active: bool,
    pub priority: String,
    pub badge_count: u32,
    pub badge_label: String,
    pub show_context_menu_settings: bool,
    pub show_context_menu_updates: bool,
    pub show_quit_and_stop_all_sessions: bool,
}

pub fn reduce_tray_state(input: &TrayStateInput) -> TrayStateReduction {
    let is_mac = input.platform == "darwin";
    let is_win = input.platform == "win32";
    let tray_supported = is_mac || is_win;

    let base_tooltip = if !input.is_dev_instance {
        "Tavro".to_string()
    } else if let Some(label) = input
        .dev_instance_label
        .as_deref()
        .map(str::trim)
        .filter(|value| !value.is_empty())
    {
        format!("Tavro DEV ({label})")
    } else {
        "Tavro DEV".to_string()
    };

    let raw_badge = input
        .needs_you_count
        .saturating_add(input.waiting_input_count)
        .saturating_add(input.unread_count);
    let badge_count = raw_badge.min(MAX_TRAY_BADGE_COUNT);
    let badge_label = if badge_count == 0 {
        String::new()
    } else if badge_count > 99 {
        "99+".to_string()
    } else {
        badge_count.to_string()
    };

    let priority = if input.needs_you_count > 0 {
        "needs_you"
    } else if input.waiting_input_count > 0 {
        "waiting_input"
    } else if input.bell_active {
        "bell"
    } else if input.unread_count > 0 || input.attention_active {
        "unread"
    } else {
        "idle"
    };

    let attention_active = input.attention_active
        || input.needs_you_count > 0
        || input.waiting_input_count > 0
        || input.bell_active;

    let tooltip = if attention_active {
        if input.is_dev_instance {
            let suffix = input
                .activity_waiting_suffix
                .as_deref()
                .filter(|value| !value.is_empty())
                .unwrap_or("activity waiting");
            format!("{base_tooltip} - {suffix}")
        } else {
            input
                .activity_waiting_label
                .as_deref()
                .filter(|value| !value.is_empty())
                .unwrap_or("Tavro - activity waiting")
                .to_string()
        }
    } else {
        base_tooltip.clone()
    };

    TrayStateReduction {
        tray_supported,
        base_tooltip,
        tooltip,
        attention_active,
        priority: priority.to_string(),
        badge_count,
        badge_label,
        show_context_menu_settings: is_mac,
        show_context_menu_updates: is_mac && input.publisher_services_enabled,
        show_quit_and_stop_all_sessions: input.has_quit_and_stop_all_sessions,
    }
}

#[derive(Debug, Deserialize)]
#[serde(tag = "op", rename_all = "snake_case", rename_all_fields = "camelCase")]
pub enum MenuTrayRequest {
    EvaluateMenuState {
        input: MenuRuleInput,
    },
    DetectAcceleratorConflicts {
        platform: String,
        entries: Vec<MenuAcceleratorEntry>,
    },
    ReduceTrayState {
        input: TrayStateInput,
    },
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MenuTrayResponse {
    pub ok: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub menu_state: Option<MenuRuleResult>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub accelerator_conflicts: Option<AcceleratorConflictResult>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub tray_state: Option<TrayStateReduction>,
}

impl MenuTrayResponse {
    fn err(message: impl Into<String>) -> Self {
        Self {
            ok: false,
            error: Some(message.into()),
            menu_state: None,
            accelerator_conflicts: None,
            tray_state: None,
        }
    }
}

pub fn handle_menu_tray_request(request: MenuTrayRequest) -> MenuTrayResponse {
    match request {
        MenuTrayRequest::EvaluateMenuState { input } => MenuTrayResponse {
            ok: true,
            error: None,
            menu_state: Some(evaluate_menu_state(&input)),
            accelerator_conflicts: None,
            tray_state: None,
        },
        MenuTrayRequest::DetectAcceleratorConflicts { platform, entries } => MenuTrayResponse {
            ok: true,
            error: None,
            menu_state: None,
            accelerator_conflicts: Some(detect_accelerator_conflicts(&platform, &entries)),
            tray_state: None,
        },
        MenuTrayRequest::ReduceTrayState { input } => MenuTrayResponse {
            ok: true,
            error: None,
            menu_state: None,
            accelerator_conflicts: None,
            tray_state: Some(reduce_tray_state(&input)),
        },
    }
}

pub fn serve_menu_tray<R: BufRead, W: Write>(reader: R, mut writer: W) -> std::io::Result<()> {
    for line in reader.lines() {
        let line = line?;
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }
        let response = match serde_json::from_str::<MenuTrayRequest>(trimmed) {
            Ok(req) => handle_menu_tray_request(req),
            Err(error) => MenuTrayResponse::err(format!("invalid menu-tray request: {error}")),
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

    #[test]
    fn menu_rules_match_platform_and_modifier_clicks() {
        let mac = evaluate_menu_state(&MenuRuleInput {
            platform: "darwin".to_string(),
            app_updates_enabled: true,
            publisher_services_enabled: false,
            has_quit_handler: true,
            has_quit_and_stop_all_sessions: true,
            current_appearance_default_on: None,
            check_for_updates_modifiers: Some(CheckForUpdatesModifiers {
                triggered_by_accelerator: false,
                alt_key: true,
                meta_key: true,
                ctrl_key: false,
                shift_key: true,
            }),
        });
        assert!(mac.is_mac);
        assert_eq!(mac.quit_accelerator.as_deref(), Some("CmdOrCtrl+Q"));
        assert!(mac.register_undo_redo_accelerators);
        assert!(mac.register_minimize_accelerator);
        assert!(!mac.next_default_on_appearance_value);
        let action = mac.check_for_updates_action.expect("action");
        assert!(action.local_build);
        assert!(!action.include_prerelease);
        assert!(!action.include_perf_prerelease);

        let win = evaluate_menu_state(&MenuRuleInput {
            platform: "win32".to_string(),
            app_updates_enabled: true,
            publisher_services_enabled: true,
            has_quit_handler: true,
            has_quit_and_stop_all_sessions: false,
            current_appearance_default_on: Some(false),
            check_for_updates_modifiers: Some(CheckForUpdatesModifiers {
                triggered_by_accelerator: false,
                alt_key: true,
                meta_key: false,
                ctrl_key: true,
                shift_key: true,
            }),
        });
        assert!(!win.is_mac);
        assert_eq!(win.quit_accelerator, None);
        assert!(!win.register_undo_redo_accelerators);
        assert!(!win.register_minimize_accelerator);
        assert!(win.next_default_on_appearance_value);
        let win_action = win.check_for_updates_action.expect("win action");
        assert!(!win_action.local_build);
        assert!(win_action.include_perf_prerelease);
        assert!(win_action.include_prerelease);
    }

    #[test]
    fn accelerator_conflicts_detect_duplicates_and_reserved_shortcuts() {
        let result = detect_accelerator_conflicts(
            "darwin",
            &[
                MenuAcceleratorEntry {
                    action_id: "app.settings".to_string(),
                    accelerator: "CmdOrCtrl+,".to_string(),
                    enabled: true,
                    register_accelerator: true,
                },
                MenuAcceleratorEntry {
                    action_id: "custom.prefs".to_string(),
                    accelerator: "Command+,".to_string(),
                    enabled: true,
                    register_accelerator: true,
                },
                MenuAcceleratorEntry {
                    action_id: "app.quitCompletely".to_string(),
                    accelerator: "Option+Cmd+Q".to_string(),
                    enabled: true,
                    register_accelerator: true,
                },
            ],
        );
        assert!(!result.truncated);
        assert_eq!(result.evaluated_count, 3);
        assert!(result.conflicts.iter().any(|c| c.kind == "duplicate-binding"));
        assert!(
            result
                .conflicts
                .iter()
                .any(|c| c.kind == "reserved-os-shortcut")
        );
    }

    #[test]
    fn tray_state_reduces_priority_and_bounded_badge() {
        let reduced = reduce_tray_state(&TrayStateInput {
            platform: "darwin".to_string(),
            is_dev_instance: true,
            dev_instance_label: Some("rust-102".to_string()),
            publisher_services_enabled: true,
            has_quit_and_stop_all_sessions: true,
            attention_active: false,
            needs_you_count: 2,
            waiting_input_count: 5,
            unread_count: 20_000,
            bell_active: false,
            activity_waiting_label: None,
            activity_waiting_suffix: Some("activity waiting".to_string()),
        });
        assert!(reduced.tray_supported);
        assert!(reduced.attention_active);
        assert_eq!(reduced.priority, "needs_you");
        assert_eq!(reduced.badge_count, MAX_TRAY_BADGE_COUNT);
        assert_eq!(reduced.badge_label, "99+");
        assert_eq!(reduced.base_tooltip, "Tavro DEV (rust-102)");
        assert_eq!(reduced.tooltip, "Tavro DEV (rust-102) - activity waiting");
    }
}
