use crate::automation_execution::{
    DispatchPreflightDecision, DispatchPreflightInput, RecoverableRunInput,
    RetainedRunRecoveryPlan, RetainedRunSweepDecision, RetainedRunSweepInput,
    ReusableRunSelection, RunTerminalRetentionPlan, RunTerminalRetentionPlanInput,
    SelectReusableRunInput, WakeGateEvalDecision, WakeGateEvalInput,
    evaluate_automation_wake_gate, evaluate_dispatch_preflight, evaluate_retained_run_sweep,
    plan_retained_run_recovery, plan_run_terminal_retention, select_reusable_automation_run,
};
use crate::automation_rules::{
    BotWorkHoursEvaluation, BotWorkHoursInput, DueRunWindowDecision, DueRunWindowInput,
    EventTriggerEvalInput, EventTriggerEvaluation, evaluate_bot_work_hours,
    evaluate_due_run_window, evaluate_event_trigger, latest_automation_occurrence_at_or_before,
    next_automation_occurrence_after,
};
use crate::bot_projection::{
    ActiveWorkProjectionInput, AgentPhaseChangeInput, BotActiveWorkSection, BotChangeScope,
    ClassifiedPhaseChange, NormalizedBotWorkRow, ReducedBotChangeNotice,
    classify_agent_phase_change, normalize_bot_work_rows, project_bot_active_work,
    reduce_bot_change_notices,
};
use crate::containment::{
    ArtifactKind, DeclaredArtifactSpec, resolve_path_from_real_root, validate_declared_artifacts,
};
use crate::manifest::{
    HostApiCatalog, HostCallScanEntry, read_plugin_manifest_bytes, read_plugin_manifest_text,
    validate_manifest_json_boundaries, validate_plugin_host_calls,
};
use crate::mcp_registry::{
    HostEntry, McpAgentFiles, PluginMcpServer, RawBotToolEntry, SelectedCredentialRef,
    SortedPluginServer, find_plugin_mcp_servers_needing_sort, normalize_mcp_host_list,
    plan_plugin_mcp_sync,
};
use crate::plugin_policy::{PluginConsentLists, evaluate_live_plugin_activation};
use crate::relay_policy::match_relay_tool_path;
use crate::tool_hook::normalize_agent_tool_call;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::HashMap;
use std::io::{self, BufRead, Write};
use std::path::Path;

const MAX_REQUEST_LINE_BYTES: usize = 8 * 1024 * 1024;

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
    ReadPluginManifestBytes {
        #[serde(rename = "rootDir")]
        root_dir: String,
        name: String,
    },
    ReadPluginManifestText {
        #[serde(rename = "rootDir")]
        root_dir: String,
    },
    ValidateManifestJsonBoundaries {
        #[serde(rename = "rawJson")]
        raw_json: String,
    },
    ValidatePluginHostCalls {
        #[serde(rename = "rootDir")]
        root_dir: String,
        entries: Vec<HostCallScanEntry>,
        #[serde(rename = "declaredEngine")]
        declared_engine: String,
        #[serde(rename = "hostApi")]
        host_api: HostApiCatalog,
    },
    NormalizeMcpHostList {
        entries: Vec<RawBotToolEntry>,
        file: Value,
    },
    FindPluginMcpServersNeedingSort {
        #[serde(rename = "currentEntries")]
        current_entries: Vec<HostEntry>,
        declared: Vec<PluginMcpServer>,
    },
    PlanPluginMcpSync {
        #[serde(rename = "currentEntries")]
        current_entries: Vec<HostEntry>,
        declared: Vec<PluginMcpServer>,
        held: Vec<String>,
        sorted: HashMap<String, SortedPluginServer>,
    },
    ReduceBotChangeNotices {
        scopes: Vec<BotChangeScope>,
    },
    ClassifyBotPhaseChange {
        #[serde(flatten)]
        input: AgentPhaseChangeInput,
    },
    NormalizeBotWorkRows {
        rows: Vec<Value>,
    },
    ProjectBotActiveWork {
        #[serde(flatten)]
        input: ActiveWorkProjectionInput,
    },
    EvaluateAutomationDueWindow {
        #[serde(flatten)]
        input: DueRunWindowInput,
    },
    EvaluateBotWorkHours {
        #[serde(flatten)]
        input: BotWorkHoursInput,
    },
    EvaluateAutomationEventTrigger {
        #[serde(flatten)]
        input: EventTriggerEvalInput,
    },
    ComputeNextAutomationOccurrence {
        rrule: String,
        dtstart: i64,
        after: i64,
        #[serde(default)]
        timezone: Option<String>,
    },
    ComputeLatestAutomationOccurrence {
        rrule: String,
        dtstart: i64,
        now: i64,
        #[serde(default)]
        timezone: Option<String>,
    },
    PlanRetainedRunRecovery {
        runs: Vec<RecoverableRunInput>,
    },
    EvaluateRetainedRunSweep {
        #[serde(flatten)]
        input: RetainedRunSweepInput,
    },
    EvaluateAutomationWakeGate {
        #[serde(flatten)]
        input: WakeGateEvalInput,
    },
    EvaluateDispatchPreflight {
        #[serde(flatten)]
        input: DispatchPreflightInput,
    },
    PlanRunTerminalRetention {
        #[serde(flatten)]
        input: RunTerminalRetentionPlanInput,
    },
    SelectReusableAutomationRun {
        #[serde(flatten)]
        input: SelectReusableRunInput,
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
    ManifestBytes {
        ok: bool,
        base64: String,
    },
    ManifestText {
        ok: bool,
        filename: String,
        text: String,
    },
    ManifestJsonValid {
        ok: bool,
        valid: bool,
    },
    HostCallFindings {
        ok: bool,
        errors: Vec<String>,
        warnings: Vec<String>,
    },
    NormalizedMcpHostList {
        ok: bool,
        entries: Vec<HostEntry>,
        assigned: bool,
        #[serde(rename = "agentFiles")]
        agent_files: McpAgentFiles,
    },
    ServersNeedingSort {
        ok: bool,
        keys: Vec<String>,
    },
    PluginMcpSyncPlan {
        ok: bool,
        #[serde(rename = "nextEntries")]
        next_entries: Vec<HostEntry>,
        changed: bool,
        settled: bool,
        #[serde(rename = "selectedCredentials")]
        selected_credentials: Vec<SelectedCredentialRef>,
    },
    ReducedBotChangeNotice {
        ok: bool,
        #[serde(flatten)]
        result: ReducedBotChangeNotice,
    },
    ClassifiedBotPhaseChange {
        ok: bool,
        #[serde(flatten)]
        result: ClassifiedPhaseChange,
    },
    NormalizedBotWorkRows {
        ok: bool,
        rows: Vec<NormalizedBotWorkRow>,
    },
    ProjectedBotActiveWork {
        ok: bool,
        section: BotActiveWorkSection,
    },
    AutomationDueWindow {
        ok: bool,
        decision: DueRunWindowDecision,
    },
    BotWorkHours {
        ok: bool,
        evaluation: BotWorkHoursEvaluation,
    },
    AutomationEventTrigger {
        ok: bool,
        evaluation: EventTriggerEvaluation,
    },
    AutomationOccurrence {
        ok: bool,
        occurrence: Option<i64>,
    },
    RetainedRunRecovery {
        ok: bool,
        plan: RetainedRunRecoveryPlan,
    },
    RetainedRunSweep {
        ok: bool,
        decision: RetainedRunSweepDecision,
    },
    AutomationWakeGate {
        ok: bool,
        decision: WakeGateEvalDecision,
    },
    DispatchPreflight {
        ok: bool,
        decision: DispatchPreflightDecision,
    },
    RunTerminalRetention {
        ok: bool,
        plan: RunTerminalRetentionPlan,
    },
    ReusableAutomationRun {
        ok: bool,
        selection: ReusableRunSelection,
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
        if line.len() > MAX_REQUEST_LINE_BYTES {
            let response = ToolsPolicyResponse::Error {
                ok: false,
                error: format!(
                    "tools policy request exceeds {MAX_REQUEST_LINE_BYTES}-byte limit"
                ),
            };
            serde_json::to_writer(&mut writer, &response)?;
            writer.write_all(b"\n")?;
            writer.flush()?;
            continue;
        }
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
        ToolsPolicyRequest::ReadPluginManifestBytes { root_dir, name } => {
            match read_plugin_manifest_bytes(Path::new(&root_dir), &name) {
                Ok(bytes) => ToolsPolicyResponse::ManifestBytes {
                    ok: true,
                    base64: encode_base64(&bytes),
                },
                Err(err) => ToolsPolicyResponse::Error {
                    ok: false,
                    error: err.to_string(),
                },
            }
        }
        ToolsPolicyRequest::ReadPluginManifestText { root_dir } => {
            match read_plugin_manifest_text(Path::new(&root_dir)) {
                Ok((filename, text)) => ToolsPolicyResponse::ManifestText {
                    ok: true,
                    filename,
                    text,
                },
                Err(err) => ToolsPolicyResponse::Error {
                    ok: false,
                    error: err.to_string(),
                },
            }
        }
        ToolsPolicyRequest::ValidateManifestJsonBoundaries { raw_json } => {
            match validate_manifest_json_boundaries(&raw_json) {
                Ok(_) => ToolsPolicyResponse::ManifestJsonValid {
                    ok: true,
                    valid: true,
                },
                Err(err) => ToolsPolicyResponse::Error {
                    ok: false,
                    error: err.to_string(),
                },
            }
        }
        ToolsPolicyRequest::ValidatePluginHostCalls {
            root_dir,
            entries,
            declared_engine,
            host_api,
        } => match validate_plugin_host_calls(
            Path::new(&root_dir),
            &entries,
            &declared_engine,
            &host_api,
        ) {
            Ok(findings) => ToolsPolicyResponse::HostCallFindings {
                ok: true,
                errors: findings.errors,
                warnings: findings.warnings,
            },
            Err(err) => ToolsPolicyResponse::Error {
                ok: false,
                error: err.to_string(),
            },
        },
        ToolsPolicyRequest::NormalizeMcpHostList { entries, file } => {
            match normalize_mcp_host_list(&entries, &file) {
                Ok(result) => ToolsPolicyResponse::NormalizedMcpHostList {
                    ok: true,
                    entries: result.entries,
                    assigned: result.assigned,
                    agent_files: result.agent_files,
                },
                Err(err) => ToolsPolicyResponse::Error {
                    ok: false,
                    error: err.to_string(),
                },
            }
        }
        ToolsPolicyRequest::FindPluginMcpServersNeedingSort {
            current_entries,
            declared,
        } => ToolsPolicyResponse::ServersNeedingSort {
            ok: true,
            keys: find_plugin_mcp_servers_needing_sort(&current_entries, &declared),
        },
        ToolsPolicyRequest::PlanPluginMcpSync {
            current_entries,
            declared,
            held,
            sorted,
        } => match plan_plugin_mcp_sync(&current_entries, &declared, &held, &sorted) {
            Ok(plan) => ToolsPolicyResponse::PluginMcpSyncPlan {
                ok: true,
                next_entries: plan.next_entries,
                changed: plan.changed,
                settled: plan.settled,
                selected_credentials: plan.selected_credentials,
            },
            Err(err) => ToolsPolicyResponse::Error {
                ok: false,
                error: err.to_string(),
            },
        },
        ToolsPolicyRequest::ReduceBotChangeNotices { scopes } => {
            match reduce_bot_change_notices(&scopes) {
                Ok(result) => ToolsPolicyResponse::ReducedBotChangeNotice { ok: true, result },
                Err(error) => ToolsPolicyResponse::Error { ok: false, error },
            }
        }
        ToolsPolicyRequest::ClassifyBotPhaseChange { input } => {
            ToolsPolicyResponse::ClassifiedBotPhaseChange {
                ok: true,
                result: classify_agent_phase_change(&input),
            }
        }
        ToolsPolicyRequest::NormalizeBotWorkRows { rows } => match normalize_bot_work_rows(&rows) {
            Ok(rows) => ToolsPolicyResponse::NormalizedBotWorkRows { ok: true, rows },
            Err(error) => ToolsPolicyResponse::Error { ok: false, error },
        },
        ToolsPolicyRequest::ProjectBotActiveWork { input } => match project_bot_active_work(&input) {
            Ok(section) => ToolsPolicyResponse::ProjectedBotActiveWork { ok: true, section },
            Err(error) => ToolsPolicyResponse::Error { ok: false, error },
        },
        ToolsPolicyRequest::EvaluateAutomationDueWindow { input } => {
            match evaluate_due_run_window(&input) {
                Ok(decision) => ToolsPolicyResponse::AutomationDueWindow { ok: true, decision },
                Err(error) => ToolsPolicyResponse::Error { ok: false, error },
            }
        }
        ToolsPolicyRequest::EvaluateBotWorkHours { input } => match evaluate_bot_work_hours(&input)
        {
            Ok(evaluation) => ToolsPolicyResponse::BotWorkHours { ok: true, evaluation },
            Err(error) => ToolsPolicyResponse::Error { ok: false, error },
        },
        ToolsPolicyRequest::EvaluateAutomationEventTrigger { input } => {
            match evaluate_event_trigger(&input) {
                Ok(evaluation) => {
                    ToolsPolicyResponse::AutomationEventTrigger { ok: true, evaluation }
                }
                Err(error) => ToolsPolicyResponse::Error { ok: false, error },
            }
        }
        ToolsPolicyRequest::ComputeNextAutomationOccurrence {
            rrule,
            dtstart,
            after,
            timezone,
        } => match next_automation_occurrence_after(&rrule, dtstart, after, timezone.as_deref()) {
            Ok(ts) => ToolsPolicyResponse::AutomationOccurrence {
                ok: true,
                occurrence: Some(ts),
            },
            Err(error) => ToolsPolicyResponse::Error { ok: false, error },
        },
        ToolsPolicyRequest::ComputeLatestAutomationOccurrence {
            rrule,
            dtstart,
            now,
            timezone,
        } => match latest_automation_occurrence_at_or_before(
            &rrule,
            dtstart,
            now,
            timezone.as_deref(),
        ) {
            Ok(occurrence) => ToolsPolicyResponse::AutomationOccurrence {
                ok: true,
                occurrence,
            },
            Err(error) => ToolsPolicyResponse::Error { ok: false, error },
        },
        ToolsPolicyRequest::PlanRetainedRunRecovery { runs } => {
            match plan_retained_run_recovery(&runs) {
                Ok(plan) => ToolsPolicyResponse::RetainedRunRecovery { ok: true, plan },
                Err(error) => ToolsPolicyResponse::Error { ok: false, error },
            }
        }
        ToolsPolicyRequest::EvaluateRetainedRunSweep { input } => {
            match evaluate_retained_run_sweep(&input) {
                Ok(decision) => ToolsPolicyResponse::RetainedRunSweep { ok: true, decision },
                Err(error) => ToolsPolicyResponse::Error { ok: false, error },
            }
        }
        ToolsPolicyRequest::EvaluateAutomationWakeGate { input } => {
            ToolsPolicyResponse::AutomationWakeGate {
                ok: true,
                decision: evaluate_automation_wake_gate(&input),
            }
        }
        ToolsPolicyRequest::EvaluateDispatchPreflight { input } => {
            ToolsPolicyResponse::DispatchPreflight {
                ok: true,
                decision: evaluate_dispatch_preflight(&input),
            }
        }
        ToolsPolicyRequest::PlanRunTerminalRetention { input } => {
            match plan_run_terminal_retention(&input) {
                Ok(plan) => ToolsPolicyResponse::RunTerminalRetention { ok: true, plan },
                Err(error) => ToolsPolicyResponse::Error { ok: false, error },
            }
        }
        ToolsPolicyRequest::SelectReusableAutomationRun { input } => {
            match select_reusable_automation_run(&input) {
                Ok(selection) => ToolsPolicyResponse::ReusableAutomationRun {
                    ok: true,
                    selection,
                },
                Err(error) => ToolsPolicyResponse::Error { ok: false, error },
            }
        }
    }
}

fn encode_base64(input: &[u8]) -> String {
    const TABLE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity(input.len().div_ceil(3) * 4);
    for chunk in input.chunks(3) {
        let b0 = chunk[0] as u32;
        let b1 = if chunk.len() > 1 { chunk[1] as u32 } else { 0 };
        let b2 = if chunk.len() > 2 { chunk[2] as u32 } else { 0 };
        let triple = (b0 << 16) | (b1 << 8) | b2;
        out.push(TABLE[((triple >> 18) & 0x3f) as usize] as char);
        out.push(TABLE[((triple >> 12) & 0x3f) as usize] as char);
        if chunk.len() > 1 {
            out.push(TABLE[((triple >> 6) & 0x3f) as usize] as char);
        } else {
            out.push('=');
        }
        if chunk.len() > 2 {
            out.push(TABLE[(triple & 0x3f) as usize] as char);
        } else {
            out.push('=');
        }
    }
    out
}
