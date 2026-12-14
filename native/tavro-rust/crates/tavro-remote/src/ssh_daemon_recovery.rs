//! Remote daemon / managed-server bridge serving gate, setup failure classification,
//! host server status predicates, and remote runtime connection recovery classification.

use serde::{Deserialize, Serialize};

pub const MANAGED_TAVROD_FENCED_DETAIL: &str =
    "An update, rollback or recovery holds this host; it was not started.";
pub const MANAGED_TAVROD_NOT_ACTIVATED_DETAIL: &str =
    "This host has no activated Tavro server to start.";
pub const MAX_FAILURE_DETAIL_CHARS: usize = 16_000;
pub const MAX_SETUP_FAILURE_CHAIN_DEPTH: usize = 4;

pub const RUNTIME_RPC_QUEUE_OVERLOAD_CODE: &str = "runtime_rpc_queue_overloaded";
pub const RUNTIME_RPC_QUEUE_OVERLOAD_MESSAGE_FRAGMENT: &str = "remote runtime call queue is full";

const RECOVERABLE_CODES: &[&str] = &[
    "remote_runtime_unavailable",
    "remote_runtime_busy",
    RUNTIME_RPC_QUEUE_OVERLOAD_CODE,
    "runtime_timeout",
    "runtime_unavailable",
    "reconnecting",
    "timeout",
];

const RECOVERABLE_MESSAGE_FRAGMENTS: &[&str] = &[
    "could not connect to the remote tavro runtime",
    "remote tavro runtime closed the connection",
    "remote tavro runtime connection closed",
    "remote tavro runtime is not connected",
    RUNTIME_RPC_QUEUE_OVERLOAD_MESSAGE_FRAGMENT,
    "remote runtime connection closed",
    "remote runtime connection wait limit reached",
    "remote runtime request limit reached",
    "remote runtime subscription limit reached",
    "remote runtime subscription memory limit reached",
    "remote runtime subscription closed before it started",
    "remote terminal stream is not connected",
    "timed out waiting for the remote tavro runtime",
];

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "state", rename_all = "snake_case")]
pub enum TavrodManagedServing {
    Serving,
    Started {
        #[serde(rename = "boundPort")]
        bound_port: Option<u16>,
    },
    Unverifiable {
        detail: String,
    },
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HostServerUpdateOnConnectInput {
    #[serde(default)]
    pub note: Option<serde_json::Value>,
    #[serde(default)]
    pub reason: Option<String>,
    #[serde(default)]
    pub fence_busy: Option<bool>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ManagedRouteDecision {
    pub route: String,
    pub environment_id: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub update: Option<serde_json::Value>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub serving: Option<TavrodManagedServing>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub fence_held: Option<bool>,
}

pub fn evaluate_unserved_managed_result(
    environment_id: &str,
    serving: &TavrodManagedServing,
) -> Option<ManagedRouteDecision> {
    let TavrodManagedServing::Unverifiable { detail } = serving else {
        return None;
    };
    if detail == MANAGED_TAVROD_NOT_ACTIVATED_DETAIL {
        return None;
    }
    Some(ManagedRouteDecision {
        route: "managed".to_string(),
        environment_id: environment_id.to_string(),
        update: None,
        serving: Some(serving.clone()),
        fence_held: if detail == MANAGED_TAVROD_FENCED_DETAIL {
            Some(true)
        } else {
            None
        },
    })
}

pub fn evaluate_managed_result_after_update(
    environment_id: &str,
    serving: &TavrodManagedServing,
    update: &HostServerUpdateOnConnectInput,
) -> ManagedRouteDecision {
    let is_unverifiable = matches!(serving, TavrodManagedServing::Unverifiable { .. });
    let keep_serving = is_unverifiable && update.reason.as_deref() != Some("updated");
    ManagedRouteDecision {
        route: "managed".to_string(),
        environment_id: environment_id.to_string(),
        update: update.note.clone().filter(|v| !v.is_null()),
        serving: if keep_serving {
            Some(serving.clone())
        } else {
            None
        },
        fence_held: if update.fence_busy == Some(true) {
            Some(true)
        } else {
            None
        },
    }
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SetupFailureCauseNode {
    #[serde(default)]
    pub name: Option<String>,
    #[serde(default)]
    pub message: Option<String>,
    #[serde(default)]
    pub mirror: Option<String>,
    #[serde(default)]
    pub is_error: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NodeDownloadBlocked {
    pub mirror: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SetupFailureClassification {
    pub detail: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub contact_lost: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub node_download_blocked: Option<NodeDownloadBlocked>,
}

fn is_node_dist_mirror_attempt(value: Option<&str>) -> bool {
    matches!(value, Some("unset" | "tried" | "unsupported"))
}

/// Bounds a failure detail to `MAX_FAILURE_DETAIL_CHARS` UTF-16 code units (matching JS `string.slice(-N)`).
pub fn bounded_detail(text: &str) -> String {
    let utf16_len = text.encode_utf16().count();
    if utf16_len <= MAX_FAILURE_DETAIL_CHARS {
        return text.to_string();
    }
    let skip_units = utf16_len - MAX_FAILURE_DETAIL_CHARS;
    let mut seen_units = 0usize;
    let mut start_byte = text.len();
    for (byte_idx, ch) in text.char_indices() {
        if seen_units >= skip_units {
            start_byte = byte_idx;
            break;
        }
        seen_units += ch.len_utf16();
    }
    format!("…{}", &text[start_byte..])
}

pub fn classify_setup_failure(
    chain: &[SetupFailureCauseNode],
    fallback_detail: &str,
) -> SetupFailureClassification {
    let detail = chain
        .first()
        .and_then(|n| if n.is_error { n.message.as_deref() } else { None })
        .unwrap_or(fallback_detail)
        .to_string();

    let mut contact_lost = false;
    let mut node_download_blocked = None;

    for node in chain.iter().take(MAX_SETUP_FAILURE_CHAIN_DEPTH + 1) {
        if !node.is_error {
            break;
        }
        let name = node.name.as_deref().unwrap_or("");
        if !contact_lost
            && (name == "SftpSessionClosedError" || name == "SshChannelOpenTimeoutError")
        {
            contact_lost = true;
        }
        if node_download_blocked.is_none() && name == "NodeRuntimeUnreachableError" {
            let mirror = if is_node_dist_mirror_attempt(node.mirror.as_deref()) {
                node.mirror.clone().unwrap_or_else(|| "tried".to_string())
            } else {
                "tried".to_string()
            };
            node_download_blocked = Some(NodeDownloadBlocked { mirror });
        }
    }

    SetupFailureClassification {
        detail,
        contact_lost: if contact_lost { Some(true) } else { None },
        node_download_blocked,
    }
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HostServerStatusInput {
    #[serde(default)]
    pub kind: Option<String>,
    #[serde(default)]
    pub bridged: Option<bool>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HostServerStatusEvaluation {
    pub is_served: bool,
    pub is_kept_for_bridged_terminals: bool,
}

pub fn evaluate_host_server_status(
    status: Option<&HostServerStatusInput>,
) -> HostServerStatusEvaluation {
    let Some(s) = status else {
        return HostServerStatusEvaluation {
            is_served: false,
            is_kept_for_bridged_terminals: false,
        };
    };
    let is_kept = s.kind.as_deref() == Some("relay") && s.bridged == Some(true);
    let is_served = s.kind.as_deref() == Some("managed") || is_kept;
    HostServerStatusEvaluation {
        is_served,
        is_kept_for_bridged_terminals: is_kept,
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RemoteRuntimeErrorClassification {
    pub is_recoverable: bool,
    pub is_queue_overload: bool,
    pub suggested_action: String,
}

pub fn classify_remote_runtime_recovery_error(
    code: Option<&str>,
    message: &str,
) -> RemoteRuntimeErrorClassification {
    let lower = message.to_ascii_lowercase();
    let is_queue_overload = match code.filter(|c| !c.is_empty()) {
        Some(c) => c == RUNTIME_RPC_QUEUE_OVERLOAD_CODE,
        None => lower.contains(RUNTIME_RPC_QUEUE_OVERLOAD_MESSAGE_FRAGMENT),
    };
    let is_recoverable = match code.filter(|c| !c.is_empty()) {
        Some(c) => RECOVERABLE_CODES.contains(&c),
        None => RECOVERABLE_MESSAGE_FRAGMENTS
            .iter()
            .any(|frag| lower.contains(frag)),
    };
    let suggested_action = if is_queue_overload {
        "retry_after_drain"
    } else if is_recoverable {
        "retry_backoff"
    } else {
        "fatal"
    };

    RemoteRuntimeErrorClassification {
        is_recoverable,
        is_queue_overload,
        suggested_action: suggested_action.to_string(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn managed_serving_gate_distinguishes_not_activated_and_fenced() {
        let not_activated = TavrodManagedServing::Unverifiable {
            detail: MANAGED_TAVROD_NOT_ACTIVATED_DETAIL.to_string(),
        };
        assert!(evaluate_unserved_managed_result("env-1", &not_activated).is_none());

        let fenced = TavrodManagedServing::Unverifiable {
            detail: MANAGED_TAVROD_FENCED_DETAIL.to_string(),
        };
        let decision = evaluate_unserved_managed_result("env-1", &fenced).unwrap();
        assert_eq!(decision.route, "managed");
        assert_eq!(decision.fence_held, Some(true));

        let after_update = evaluate_managed_result_after_update(
            "env-1",
            &not_activated,
            &HostServerUpdateOnConnectInput {
                note: Some(serde_json::json!({ "state": "deferred", "detail": "busy" })),
                reason: Some("deferred".to_string()),
                fence_busy: Some(true),
            },
        );
        assert_eq!(after_update.fence_held, Some(true));
        assert!(after_update.serving.is_some());
    }

    #[test]
    fn setup_failure_classification_and_bounded_detail() {
        let chain = vec![
            SetupFailureCauseNode {
                name: Some("Error".to_string()),
                message: Some("outer install failed".to_string()),
                mirror: None,
                is_error: true,
            },
            SetupFailureCauseNode {
                name: Some("SftpSessionClosedError".to_string()),
                message: Some("closed".to_string()),
                mirror: None,
                is_error: true,
            },
            SetupFailureCauseNode {
                name: Some("NodeRuntimeUnreachableError".to_string()),
                message: Some("offline".to_string()),
                mirror: Some("unset".to_string()),
                is_error: true,
            },
        ];
        let res = classify_setup_failure(&chain, "fallback");
        assert_eq!(res.detail, "outer install failed");
        assert_eq!(res.contact_lost, Some(true));
        assert_eq!(
            res.node_download_blocked,
            Some(NodeDownloadBlocked {
                mirror: "unset".to_string()
            })
        );

        let long_text = "x".repeat(MAX_FAILURE_DETAIL_CHARS + 50);
        let bounded = bounded_detail(&long_text);
        assert!(bounded.starts_with('…'));
        assert_eq!(bounded.chars().count(), MAX_FAILURE_DETAIL_CHARS + 1);
    }

    #[test]
    fn host_server_status_and_runtime_error_recovery() {
        assert!(
            evaluate_host_server_status(Some(&HostServerStatusInput {
                kind: Some("managed".to_string()),
                bridged: None,
            }))
            .is_served
        );
        let bridged = evaluate_host_server_status(Some(&HostServerStatusInput {
            kind: Some("relay".to_string()),
            bridged: Some(true),
        }));
        assert!(bridged.is_served);
        assert!(bridged.is_kept_for_bridged_terminals);

        let overload = classify_remote_runtime_recovery_error(
            Some(RUNTIME_RPC_QUEUE_OVERLOAD_CODE),
            "overload",
        );
        assert!(overload.is_recoverable);
        assert!(overload.is_queue_overload);
        assert_eq!(overload.suggested_action, "retry_after_drain");

        let fatal = classify_remote_runtime_recovery_error(Some("permission_denied"), "denied");
        assert!(!fatal.is_recoverable);
        assert_eq!(fatal.suggested_action, "fatal");
    }
}
