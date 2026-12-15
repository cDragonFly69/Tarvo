//! Execution-host identity parsing, canonicalization, and worktree ownership routing.
//!
//! Mirrors `src/shared/execution-host/execution-host.ts` and
//! `src/shared/execution-host/worktree-execution-host-resolution.ts`.

use crate::text::{decode_uri_component, encode_uri_component, js_trim};
use serde::{Deserialize, Serialize};

pub const LOCAL_EXECUTION_HOST_ID: &str = "local";
pub const ALL_EXECUTION_HOSTS_SCOPE: &str = "all";
pub const UNRESOLVED_OWNER_HOST_ID: &str = "runtime:unresolved-owner";
pub const RUNTIME_OWNED_SSH_TARGET_ID_PREFIX: &str = "runtime-ssh-";
pub const MACHINE_SSH_TARGET_ID_PREFIX: &str = "machine-";

/// Upper bound for repo rows accepted by a single routing request.
pub const MAX_ROUTING_REPOS: usize = 100_000;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum ParsedExecutionHost {
    Local {
        id: String,
    },
    Ssh {
        id: String,
        #[serde(rename = "targetId")]
        target_id: String,
    },
    Runtime {
        id: String,
        #[serde(rename = "environmentId")]
        environment_id: String,
    },
}

impl ParsedExecutionHost {
    pub fn id(&self) -> &str {
        match self {
            Self::Local { id } | Self::Ssh { id, .. } | Self::Runtime { id, .. } => id,
        }
    }

    pub fn is_local(&self) -> bool {
        matches!(self, Self::Local { .. })
    }
}

pub fn normalize_host_part(value: Option<&str>) -> Option<&str> {
    let trimmed = js_trim(value?);
    if trimmed.is_empty() {
        None
    } else {
        Some(trimmed)
    }
}

pub fn to_ssh_execution_host_id(target_id: &str) -> String {
    format!("ssh:{}", encode_uri_component(target_id))
}

pub fn to_runtime_execution_host_id(environment_id: &str) -> String {
    format!("runtime:{}", encode_uri_component(environment_id))
}

pub fn is_runtime_owned_ssh_target_id(target_id: Option<&str>) -> bool {
    target_id.is_some_and(|id| id.starts_with(RUNTIME_OWNED_SSH_TARGET_ID_PREFIX))
}

pub fn is_owned_ssh_target_id(target_id: Option<&str>) -> bool {
    is_runtime_owned_ssh_target_id(target_id)
        || target_id.is_some_and(|id| id.starts_with(MACHINE_SSH_TARGET_ID_PREFIX))
}

pub fn parse_execution_host_id(value: Option<&str>) -> Option<ParsedExecutionHost> {
    if value == Some(LOCAL_EXECUTION_HOST_ID) {
        return Some(ParsedExecutionHost::Local {
            id: LOCAL_EXECUTION_HOST_ID.to_string(),
        });
    }
    let normalized = normalize_host_part(value)?;
    if normalized == LOCAL_EXECUTION_HOST_ID {
        return Some(ParsedExecutionHost::Local {
            id: LOCAL_EXECUTION_HOST_ID.to_string(),
        });
    }
    if let Some(encoded) = normalized.strip_prefix("ssh:") {
        if encoded.is_empty() || encoded.contains('|') {
            return None;
        }
        let target_id = decode_uri_component(encoded)?;
        if target_id.is_empty() {
            return None;
        }
        return Some(ParsedExecutionHost::Ssh {
            id: format!("ssh:{encoded}"),
            target_id,
        });
    }
    if let Some(encoded) = normalized.strip_prefix("runtime:") {
        if encoded.is_empty() || encoded.contains('|') {
            return None;
        }
        let environment_id = decode_uri_component(encoded)?;
        if environment_id.is_empty() {
            return None;
        }
        return Some(ParsedExecutionHost::Runtime {
            id: format!("runtime:{encoded}"),
            environment_id,
        });
    }
    None
}

pub fn canonical_execution_host_id(value: Option<&str>) -> Option<String> {
    match parse_execution_host_id(value)? {
        ParsedExecutionHost::Local { id } => Some(id),
        ParsedExecutionHost::Ssh { target_id, .. } => Some(to_ssh_execution_host_id(&target_id)),
        ParsedExecutionHost::Runtime { environment_id, .. } => {
            Some(to_runtime_execution_host_id(&environment_id))
        }
    }
}

pub fn normalize_execution_host_id(value: Option<&str>) -> Option<String> {
    parse_execution_host_id(value).map(|parsed| parsed.id().to_string())
}

pub fn is_unresolved_owner_host_id(value: Option<&str>) -> bool {
    parse_execution_host_id(value)
        .is_some_and(|parsed| parsed.id() == UNRESOLVED_OWNER_HOST_ID)
}

pub fn parse_routable_execution_host_id(value: Option<&str>) -> Option<ParsedExecutionHost> {
    let parsed = parse_execution_host_id(value)?;
    if parsed.id() == UNRESOLVED_OWNER_HOST_ID {
        None
    } else {
        Some(parsed)
    }
}

pub fn get_ssh_target_id_for_execution_host(value: Option<&str>) -> Option<String> {
    match parse_execution_host_id(value)? {
        ParsedExecutionHost::Ssh { target_id, .. } => Some(target_id),
        _ => None,
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExecutionHostOwnerRow {
    pub id: String,
    #[serde(default)]
    pub connection_id: Option<String>,
    #[serde(default)]
    pub execution_host_id: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum UnresolvedHostReason {
    Ambiguous,
    Unknown,
    Malformed,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum WorktreeExecutionHostResolution {
    Resolved {
        #[serde(rename = "hostId")]
        host_id: String,
        #[serde(rename = "connectionId")]
        connection_id: Option<String>,
        #[serde(rename = "ownerIndex")]
        owner_index: Option<usize>,
    },
    Unresolved {
        reason: UnresolvedHostReason,
    },
}

fn get_repo_ssh_connection_id(row: &ExecutionHostOwnerRow) -> Option<String> {
    if let Some(conn) = normalize_host_part(row.connection_id.as_deref()) {
        return Some(conn.to_string());
    }
    get_ssh_target_id_for_execution_host(row.execution_host_id.as_deref())
}

fn get_repo_execution_host_id(row: &ExecutionHostOwnerRow) -> String {
    if let Some(host_id) = normalize_execution_host_id(row.execution_host_id.as_deref()) {
        return host_id;
    }
    if let Some(conn) = normalize_host_part(row.connection_id.as_deref()) {
        return to_ssh_execution_host_id(conn);
    }
    LOCAL_EXECUTION_HOST_ID.to_string()
}

/// Routing rejects malformed declared hosts rather than falling back to local.
fn resolve_owner_row_host_id(row: &ExecutionHostOwnerRow) -> Option<String> {
    if normalize_host_part(row.execution_host_id.as_deref()).is_some() {
        normalize_execution_host_id(row.execution_host_id.as_deref())
    } else {
        Some(get_repo_execution_host_id(row))
    }
}

pub fn resolve_worktree_execution_host(
    repos: &[ExecutionHostOwnerRow],
    worktree_repo_id: &str,
    worktree_host_id: Option<&str>,
) -> WorktreeExecutionHostResolution {
    if let Some(explicit_host_id) = normalize_execution_host_id(worktree_host_id) {
        let owner_match = repos.iter().enumerate().find(|(_, row)| {
            row.id == worktree_repo_id
                && resolve_owner_row_host_id(row).as_deref() == Some(explicit_host_id.as_str())
        });
        let connection_id = get_ssh_target_id_for_execution_host(Some(&explicit_host_id))
            .or_else(|| owner_match.and_then(|(_, row)| get_repo_ssh_connection_id(row)));
        return WorktreeExecutionHostResolution::Resolved {
            host_id: explicit_host_id,
            connection_id,
            owner_index: owner_match.map(|(index, _)| index),
        };
    }

    let mut matching_rows = repos
        .iter()
        .enumerate()
        .filter(|(_, row)| row.id == worktree_repo_id);

    let Some((first_index, first_row)) = matching_rows.next() else {
        return WorktreeExecutionHostResolution::Unresolved {
            reason: UnresolvedHostReason::Unknown,
        };
    };

    let first_host_id = resolve_owner_row_host_id(first_row);
    for (_, other_row) in matching_rows {
        if resolve_owner_row_host_id(other_row) != first_host_id {
            return WorktreeExecutionHostResolution::Unresolved {
                reason: UnresolvedHostReason::Ambiguous,
            };
        }
    }

    let Some(host_id) = first_host_id else {
        return WorktreeExecutionHostResolution::Unresolved {
            reason: UnresolvedHostReason::Malformed,
        };
    };

    WorktreeExecutionHostResolution::Resolved {
        host_id,
        connection_id: get_repo_ssh_connection_id(first_row),
        owner_index: Some(first_index),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_and_canonicalizes_execution_host_ids() {
        assert_eq!(
            parse_execution_host_id(Some("local")),
            Some(ParsedExecutionHost::Local {
                id: "local".into()
            })
        );
        assert_eq!(
            parse_execution_host_id(Some("  ssh:prod%20box  ")),
            Some(ParsedExecutionHost::Ssh {
                id: "ssh:prod%20box".into(),
                target_id: "prod box".into()
            })
        );
        assert_eq!(
            canonical_execution_host_id(Some("runtime:wsl:Ubuntu")),
            Some("runtime:wsl%3AUbuntu".into())
        );
        // Unencoded pipe must be rejected to prevent worktree identity rebinding.
        assert_eq!(parse_execution_host_id(Some("ssh:a|b")), None);
        assert_eq!(parse_execution_host_id(Some("runtime:a|b")), None);
        // Unresolved owner sentinel is parsed but not routable.
        assert!(is_unresolved_owner_host_id(Some(UNRESOLVED_OWNER_HOST_ID)));
        assert_eq!(
            parse_routable_execution_host_id(Some(UNRESOLVED_OWNER_HOST_ID)),
            None
        );
    }

    #[test]
    fn resolves_worktree_execution_host_fail_closed() {
        let repos = vec![
            ExecutionHostOwnerRow {
                id: "repo-1".into(),
                connection_id: None,
                execution_host_id: Some("local".into()),
            },
            ExecutionHostOwnerRow {
                id: "repo-1".into(),
                connection_id: Some("prod".into()),
                execution_host_id: Some("ssh:prod".into()),
            },
            ExecutionHostOwnerRow {
                id: "repo-bad".into(),
                connection_id: None,
                execution_host_id: Some("bogus:host".into()),
            },
        ];

        assert_eq!(
            resolve_worktree_execution_host(&repos, "repo-1", None),
            WorktreeExecutionHostResolution::Unresolved {
                reason: UnresolvedHostReason::Ambiguous
            }
        );
        assert_eq!(
            resolve_worktree_execution_host(&repos, "repo-1", Some("ssh:prod")),
            WorktreeExecutionHostResolution::Resolved {
                host_id: "ssh:prod".into(),
                connection_id: Some("prod".into()),
                owner_index: Some(1)
            }
        );
        assert_eq!(
            resolve_worktree_execution_host(&repos, "repo-bad", None),
            WorktreeExecutionHostResolution::Unresolved {
                reason: UnresolvedHostReason::Malformed
            }
        );
        assert_eq!(
            resolve_worktree_execution_host(&repos, "missing", None),
            WorktreeExecutionHostResolution::Unresolved {
                reason: UnresolvedHostReason::Unknown
            }
        );
    }
}
