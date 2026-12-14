use crate::containment::{
    ArtifactKind, DeclaredArtifactSpec, resolve_path_from_real_root, validate_declared_artifacts,
};
use crate::plugin_policy::{PluginConsentLists, evaluate_live_plugin_activation};
use crate::relay_policy::match_relay_tool_path;
use crate::tool_hook::normalize_agent_tool_call;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::io::{self, BufRead, Write};
use std::path::Path;

#[derive(Debug, Deserialize)]
#[serde(tag = "op", rename_all = "snake_case")]
pub enum ToolsPolicyRequest {
    ResolveContainedArtifact {
        #[serde(rename = "rootDir")]
        root_dir: String,
        #[serde(rename = "rootReal")]
        root_real: Option<String>,
        #[serde(rename = "relativePath")]
        relative_path: String,
        kind: ArtifactKind,
        #[serde(rename = "maxBytes")]
        max_bytes: Option<u64>,
    },
    ValidateDeclaredArtifacts {
        #[serde(rename = "rootDir")]
        root_dir: String,
        artifacts: Vec<DeclaredArtifactSpec>,
        #[serde(rename = "allowCaseMismatch", default)]
        allow_case_mismatch: bool,
    },
    EvaluatePluginActivation {
        #[serde(rename = "systemEnabled")]
        system_enabled: bool,
        #[serde(rename = "killListBlocked", default)]
        kill_list_blocked: bool,
        #[serde(rename = "hasReleasePolicyError", default)]
        has_release_policy_error: bool,
        #[serde(rename = "qualifiedKey")]
        qualified_key: String,
        #[serde(rename = "currentConsentFingerprint")]
        current_consent_fingerprint: String,
        lists: PluginConsentLists,
        #[serde(rename = "isRequiredTeamInstall", default)]
        is_required_team_install: bool,
    },
    MatchRelayToolPath {
        path: String,
    },
    NormalizeAgentToolCall {
        source: String,
        #[serde(rename = "hookEventName")]
        hook_event_name: String,
        #[serde(rename = "hookPayload")]
        hook_payload: Value,
        #[serde(rename = "workspaceId")]
        workspace_id: Option<String>,
        #[serde(rename = "terminalId")]
        terminal_id: Option<String>,
    },
}

#[derive(Debug, Serialize)]
#[serde(untagged)]
enum ToolsPolicyResponse {
    ResolvedPath {
        ok: bool,
        #[serde(rename = "resolvedPath")]
        resolved_path: String,
    },
    Validation {
        ok: bool,
        #[serde(rename = "validationOk")]
        validation_ok: bool,
        #[serde(skip_serializing_if = "Option::is_none")]
        error: Option<String>,
    },
    PluginActivation {
        ok: bool,
        state: crate::plugin_policy::PluginActivationState,
        #[serde(rename = "needsReconsent")]
        needs_reconsent: bool,
    },
    RelayMatch {
        ok: bool,
        matched: Option<crate::relay_policy::RelayToolPath>,
    },
    NormalizedToolCall {
        ok: bool,
        call: Option<Box<crate::tool_hook::NormalizedAgentToolCall>>,
    },
    Error {
        ok: bool,
        error: String,
    },
}

pub fn serve_tools_policy_ops<R: BufRead, W: Write>(
    reader: R,
    mut writer: W,
) -> io::Result<()> {
    for line_result in reader.lines() {
        let line = line_result?;
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }
        let response = match serde_json::from_str::<ToolsPolicyRequest>(trimmed) {
            Ok(req) => handle_request(req),
            Err(err) => ToolsPolicyResponse::Error {
                ok: false,
                error: format!("invalid tools policy request: {err}"),
            },
        };
        serde_json::to_writer(&mut writer, &response)?;
        writer.write_all(b"\n")?;
        writer.flush()?;
    }
    Ok(())
}

fn handle_request(request: ToolsPolicyRequest) -> ToolsPolicyResponse {
    match request {
        ToolsPolicyRequest::ResolveContainedArtifact {
            root_dir,
            root_real,
            relative_path,
            kind,
            max_bytes,
        } => {
            let real_root = match root_real {
                Some(r) => std::path::PathBuf::from(r),
                None => match std::fs::canonicalize(&root_dir) {
                    Ok(p) => p,
                    Err(err) => {
                        return ToolsPolicyResponse::Error {
                            ok: false,
                            error: err.to_string(),
                        };
                    }
                },
            };
            match resolve_path_from_real_root(
                Path::new(&root_dir),
                &real_root,
                &relative_path,
                kind,
                max_bytes,
            ) {
                Ok(resolved) => ToolsPolicyResponse::ResolvedPath {
                    ok: true,
                    resolved_path: resolved.to_string_lossy().into_owned(),
                },
                Err(err) => ToolsPolicyResponse::Error {
                    ok: false,
                    error: err.to_string(),
                },
            }
        }
        ToolsPolicyRequest::ValidateDeclaredArtifacts {
            root_dir,
            artifacts,
            allow_case_mismatch,
        } => {
            let outcome =
                validate_declared_artifacts(Path::new(&root_dir), &artifacts, allow_case_mismatch);
            ToolsPolicyResponse::Validation {
                ok: true,
                validation_ok: outcome.ok,
                error: outcome.error,
            }
        }
        ToolsPolicyRequest::EvaluatePluginActivation {
            system_enabled,
            kill_list_blocked,
            has_release_policy_error,
            qualified_key,
            current_consent_fingerprint,
            lists,
            is_required_team_install,
        } => {
            let eval = evaluate_live_plugin_activation(
                system_enabled,
                kill_list_blocked,
                has_release_policy_error,
                &qualified_key,
                &current_consent_fingerprint,
                &lists,
                is_required_team_install,
            );
            ToolsPolicyResponse::PluginActivation {
                ok: true,
                state: eval.state,
                needs_reconsent: eval.needs_reconsent,
            }
        }
        ToolsPolicyRequest::MatchRelayToolPath { path } => ToolsPolicyResponse::RelayMatch {
            ok: true,
            matched: match_relay_tool_path(&path),
        },
        ToolsPolicyRequest::NormalizeAgentToolCall {
            source,
            hook_event_name,
            hook_payload,
            workspace_id,
            terminal_id,
        } => ToolsPolicyResponse::NormalizedToolCall {
            ok: true,
            call: normalize_agent_tool_call(
                &source,
                &hook_event_name,
                &hook_payload,
                workspace_id,
                terminal_id,
            )
            .map(Box::new),
        },
    }
}
