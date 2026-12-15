use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, HashSet};

pub const PLUGIN_ID_MAX_LENGTH: usize = 64;
pub const PLUGIN_CONSENT_HASH_MAX_LENGTH: usize = 256;
pub const PLUGIN_ID_LIST_ENTRY_MAX_BYTES: usize = 32 * 1024;
pub const PLUGIN_CONSENT_MAX_ENTRIES: usize = 4096;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum PluginActivationState {
    Approved,
    Pending,
    Disabled,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PluginConsentLists {
    #[serde(default)]
    pub plugin_consents: BTreeMap<String, String>,
    #[serde(default)]
    pub disabled_plugins: Vec<String>,
    #[serde(default)]
    pub required_plugins: Option<Vec<String>>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PluginActivationEvaluation {
    pub state: PluginActivationState,
    pub needs_reconsent: bool,
}

pub fn is_reserved_plugin_name(id: &str) -> bool {
    matches!(id, "__proto__" | "prototype" | "constructor")
}

/// Mirrors `PLUGIN_ID_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/`.
pub fn is_plugin_manifest_id(value: &str) -> bool {
    if value.is_empty() {
        return false;
    }
    let bytes = value.as_bytes();
    let mut prev_hyphen = true;
    for &b in bytes {
        let is_alnum = b.is_ascii_lowercase() || b.is_ascii_digit();
        if is_alnum {
            prev_hyphen = false;
        } else if b == b'-' {
            if prev_hyphen {
                return false;
            }
            prev_hyphen = true;
        } else {
            return false;
        }
    }
    !prev_hyphen
}

pub fn is_safe_plugin_id(id: &str) -> bool {
    id.len() <= PLUGIN_ID_MAX_LENGTH && is_plugin_manifest_id(id) && !is_reserved_plugin_name(id)
}

pub fn is_qualified_plugin_key(value: &str) -> bool {
    let mut parts = value.split('.');
    match (parts.next(), parts.next(), parts.next()) {
        (Some(publisher), Some(id), None) => is_safe_plugin_id(publisher) && is_safe_plugin_id(id),
        _ => false,
    }
}

pub fn get_plugin_activation_state(
    qualified_key: &str,
    current_consent_fingerprint: &str,
    lists: &PluginConsentLists,
    honor_team_requirement: bool,
) -> PluginActivationState {
    let approved = lists
        .plugin_consents
        .get(qualified_key)
        .is_some_and(|recorded| recorded == current_consent_fingerprint);
    let is_disabled = lists.disabled_plugins.iter().any(|k| k == qualified_key);
    let is_required = lists
        .required_plugins
        .as_ref()
        .is_some_and(|req| req.iter().any(|k| k == qualified_key));

    if is_disabled && (!approved || !honor_team_requirement || !is_required) {
        return PluginActivationState::Disabled;
    }
    if approved {
        PluginActivationState::Approved
    } else {
        PluginActivationState::Pending
    }
}

pub fn needs_reconsent(
    qualified_key: &str,
    current_consent_fingerprint: &str,
    lists: &PluginConsentLists,
) -> bool {
    lists
        .plugin_consents
        .get(qualified_key)
        .is_some_and(|recorded| recorded != current_consent_fingerprint)
}

pub fn evaluate_live_plugin_activation(
    system_enabled: bool,
    kill_list_blocked: bool,
    has_release_policy_error: bool,
    qualified_key: &str,
    current_consent_fingerprint: &str,
    lists: &PluginConsentLists,
    is_required_team_install: bool,
) -> PluginActivationEvaluation {
    let reconsent = needs_reconsent(qualified_key, current_consent_fingerprint, lists);
    if !system_enabled || kill_list_blocked || has_release_policy_error {
        return PluginActivationEvaluation {
            state: PluginActivationState::Disabled,
            needs_reconsent: reconsent,
        };
    }
    let state = get_plugin_activation_state(
        qualified_key,
        current_consent_fingerprint,
        lists,
        is_required_team_install,
    );
    PluginActivationEvaluation {
        state,
        needs_reconsent: reconsent,
    }
}

pub fn normalize_plugin_consents(value: &serde_json::Value) -> BTreeMap<String, String> {
    let Some(map) = value.as_object() else {
        return BTreeMap::new();
    };
    let mut out = BTreeMap::new();
    for (key, val) in map {
        if out.len() >= PLUGIN_CONSENT_MAX_ENTRIES {
            break;
        }
        if let Some(hash) = val.as_str()
            && !hash.is_empty()
            && hash.len() <= PLUGIN_CONSENT_HASH_MAX_LENGTH
            && is_qualified_plugin_key(key)
        {
            out.insert(key.clone(), hash.to_owned());
        }
    }
    out
}

pub fn normalize_plugin_id_list(value: &serde_json::Value) -> Vec<String> {
    let Some(arr) = value.as_array() else {
        return Vec::new();
    };
    let mut seen = HashSet::new();
    let mut out = Vec::new();
    for entry in arr {
        if out.len() >= PLUGIN_CONSENT_MAX_ENTRIES {
            break;
        }
        if let Some(s) = entry.as_str()
            && !s.is_empty()
            && s.len() <= PLUGIN_ID_LIST_ENTRY_MAX_BYTES
            && seen.insert(s.to_owned())
        {
            out.push(s.to_owned());
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validates_qualified_plugin_keys() {
        assert!(is_qualified_plugin_key("samples.demo-plugin"));
        assert!(is_qualified_plugin_key("org1.p2"));
        assert!(!is_qualified_plugin_key("samples"));
        assert!(!is_qualified_plugin_key("a.b.c"));
        assert!(!is_qualified_plugin_key("Samples.demo"));
        assert!(!is_qualified_plugin_key("samples.__proto__"));
        assert!(!is_qualified_plugin_key("samples.-bad"));
        assert!(!is_qualified_plugin_key("samples.bad-"));
    }

    #[test]
    fn evaluates_activation_and_team_requirement_override() {
        let mut consents = BTreeMap::new();
        consents.insert("acme.tool".to_string(), "fp-1".to_string());
        let lists = PluginConsentLists {
            plugin_consents: consents,
            disabled_plugins: vec!["acme.tool".to_string()],
            required_plugins: Some(vec!["acme.tool".to_string()]),
        };

        // Approved + disabled + required + honor_team_requirement=true => Approved
        assert_eq!(
            get_plugin_activation_state("acme.tool", "fp-1", &lists, true),
            PluginActivationState::Approved
        );
        // Changed fingerprint => Disabled (even if required, not approved for new fingerprint)
        assert_eq!(
            get_plugin_activation_state("acme.tool", "fp-2", &lists, true),
            PluginActivationState::Disabled
        );
        assert!(needs_reconsent("acme.tool", "fp-2", &lists));

        // Kill list or disabled system fails closed
        let eval = evaluate_live_plugin_activation(
            true,
            true,
            false,
            "acme.tool",
            "fp-1",
            &lists,
            true,
        );
        assert_eq!(eval.state, PluginActivationState::Disabled);
    }
}
