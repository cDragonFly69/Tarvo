use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};

pub const MAX_RECOVERABLE_RUNS: usize = 4096;
pub const MAX_RETENTION_RUNS: usize = 4096;
pub const MAX_REUSABLE_CANDIDATE_RUNS: usize = 4096;

pub const DEFAULT_SURFACE_SETTLE_MS: i64 = 2 * 60 * 1000;
pub const DEFAULT_RUN_TERMINAL_GRACE_MS: i64 = 10 * 60 * 1000;
pub const DEFAULT_RUN_TERMINALS_KEPT: usize = 3;

const STRANDED_PENDING_MESSAGE: &str = "Tavro stopped before this run could launch.";
const STRANDED_DISPATCHING_MESSAGE: &str =
    "Tavro stopped before this run reported that its agent started.";
const STRANDED_LOST_TERMINAL_MESSAGE: &str =
    "Tavro lost the terminal for this run before it reported completion.";

const CANCEL_STOPPED_MESSAGE: &str = "Tavro stopped before this automation could launch.";
const CANCEL_REMOVED_MESSAGE: &str = "The automation was removed before it could launch.";
const CANCEL_TAVROD_FENCED_MESSAGE: &str = "This automation now runs on its SSH host's Tavro server.";
const UNSUPPORTED_AGENT_MESSAGE: &str =
    "This automation's agent is no longer supported. Edit the automation to pick another agent.";

const COPY_NO_DISPATCH_HOST: &str = "No Tavro window was available to launch the automation.";
const COPY_AUTOMATION_CHANGED: &str = "The automation changed before this run could launch.";
const COPY_DESTINATION_CHANGED: &str =
    "The automation destination changed before this run could launch.";
const COPY_WSL_MOVE_IN_PROGRESS: &str = "This automation's project is moving to its WSL host, so Tavro skipped this run. Runs resume when the move finishes.";
const COPY_WSL_MOVE_OWNED_BY_HOST: &str = "This automation's project now runs on its WSL host, which runs this automation there. Tavro no longer runs this local copy.";

pub fn is_final_automation_run_status(status: &str) -> bool {
    matches!(
        status,
        "completed"
            | "dispatch_failed"
            | "skipped_precheck"
            | "skipped_missed"
            | "skipped_unavailable"
            | "skipped_needs_interactive_auth"
    )
}

pub fn is_deferred_bot_pending_run(status: &str, trigger: &str, error_code: Option<&str>) -> bool {
    status == "pending"
        && trigger != "manual"
        && matches!(
            error_code,
            Some("botOutsideWorkHours") | Some("botChatBusy")
        )
}

pub fn describe_stranded_run(status: &str) -> &'static str {
    match status {
        "pending" => STRANDED_PENDING_MESSAGE,
        "dispatching" => STRANDED_DISPATCHING_MESSAGE,
        _ => STRANDED_LOST_TERMINAL_MESSAGE,
    }
}

#[derive(Debug, Clone, Deserialize)]
pub struct RecoverableRunInput {
    pub id: String,
    pub status: String,
    #[serde(default)]
    pub trigger: String,
    #[serde(rename = "errorCode", default)]
    pub error_code: Option<String>,
    #[serde(rename = "hasTerminalHandle", default)]
    pub has_terminal_handle: bool,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
pub struct StrandedRunDecision {
    #[serde(rename = "runId")]
    pub run_id: String,
    pub error: String,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
pub struct RetainedRunRecoveryPlan {
    #[serde(rename = "strandImmediately")]
    pub strand_immediately: Vec<StrandedRunDecision>,
    #[serde(rename = "attachImmediately")]
    pub attach_immediately: Vec<String>,
    #[serde(rename = "trackPendingReattach")]
    pub track_pending_reattach: Vec<String>,
    #[serde(rename = "keepDeferredPending")]
    pub keep_deferred_pending: Vec<String>,
}

pub fn plan_retained_run_recovery(
    runs: &[RecoverableRunInput],
) -> Result<RetainedRunRecoveryPlan, String> {
    if runs.len() > MAX_RECOVERABLE_RUNS {
        return Err(format!(
            "recoverable runs count {} exceeds limit {MAX_RECOVERABLE_RUNS}",
            runs.len()
        ));
    }
    let mut plan = RetainedRunRecoveryPlan {
        strand_immediately: Vec::new(),
        attach_immediately: Vec::new(),
        track_pending_reattach: Vec::new(),
        keep_deferred_pending: Vec::new(),
    };
    for run in runs {
        if is_final_automation_run_status(&run.status) {
            continue;
        }
        if run.status == "pending" {
            if is_deferred_bot_pending_run(&run.status, &run.trigger, run.error_code.as_deref()) {
                plan.keep_deferred_pending.push(run.id.clone());
            } else {
                plan.strand_immediately.push(StrandedRunDecision {
                    run_id: run.id.clone(),
                    error: describe_stranded_run(&run.status).to_string(),
                });
            }
            continue;
        }
        if run.status == "dispatching" || run.status == "dispatched" {
            if run.has_terminal_handle {
                plan.attach_immediately.push(run.id.clone());
            } else {
                plan.track_pending_reattach.push(run.id.clone());
            }
        }
    }
    Ok(plan)
}

#[derive(Debug, Clone, Deserialize)]
pub struct PendingRetainedRunInput {
    pub id: String,
    pub status: String,
    #[serde(rename = "stillRetained")]
    pub still_retained: bool,
    pub attached: bool,
}

#[derive(Debug, Clone, Deserialize)]
pub struct RetainedRunSweepInput {
    #[serde(rename = "pendingRuns")]
    pub pending_runs: Vec<PendingRetainedRunInput>,
    #[serde(rename = "surfaceReadyAt", default)]
    pub surface_ready_at: Option<i64>,
    pub now: i64,
    #[serde(rename = "surfaceSettleMs", default)]
    pub surface_settle_ms: Option<i64>,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(tag = "action", rename_all = "snake_case")]
pub enum RetainedRunSweepAction {
    DropSettled {
        #[serde(rename = "runId")]
        run_id: String,
    },
    DropAttached {
        #[serde(rename = "runId")]
        run_id: String,
    },
    Strand {
        #[serde(rename = "runId")]
        run_id: String,
        error: String,
    },
    KeepWaiting {
        #[serde(rename = "runId")]
        run_id: String,
    },
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
pub struct RetainedRunSweepDecision {
    pub actions: Vec<RetainedRunSweepAction>,
    #[serde(rename = "remainingRunIds")]
    pub remaining_run_ids: Vec<String>,
    #[serde(rename = "keepArmed")]
    pub keep_armed: bool,
    #[serde(rename = "strandAt")]
    pub strand_at: Option<i64>,
}

pub fn evaluate_retained_run_sweep(
    input: &RetainedRunSweepInput,
) -> Result<RetainedRunSweepDecision, String> {
    if input.pending_runs.len() > MAX_RECOVERABLE_RUNS {
        return Err(format!(
            "pending retained runs count {} exceeds limit {MAX_RECOVERABLE_RUNS}",
            input.pending_runs.len()
        ));
    }
    let settle_ms = input
        .surface_settle_ms
        .unwrap_or(DEFAULT_SURFACE_SETTLE_MS)
        .max(0);
    let strand_at = input
        .surface_ready_at
        .map(|ready| ready.saturating_add(settle_ms));

    let mut actions = Vec::with_capacity(input.pending_runs.len());
    let mut remaining_run_ids = Vec::new();

    for run in &input.pending_runs {
        if !run.still_retained {
            actions.push(RetainedRunSweepAction::DropSettled {
                run_id: run.id.clone(),
            });
            continue;
        }
        if run.attached {
            actions.push(RetainedRunSweepAction::DropAttached {
                run_id: run.id.clone(),
            });
            continue;
        }
        if strand_at.is_some_and(|deadline| input.now >= deadline) {
            actions.push(RetainedRunSweepAction::Strand {
                run_id: run.id.clone(),
                error: describe_stranded_run(&run.status).to_string(),
            });
            continue;
        }
        remaining_run_ids.push(run.id.clone());
        actions.push(RetainedRunSweepAction::KeepWaiting {
            run_id: run.id.clone(),
        });
    }

    let keep_armed = !remaining_run_ids.is_empty();
    Ok(RetainedRunSweepDecision {
        actions,
        remaining_run_ids,
        keep_armed,
        strand_at,
    })
}

#[derive(Debug, Clone, Deserialize)]
pub struct WakeGateEvalInput {
    #[serde(rename = "hasEnabledAutomations")]
    pub has_enabled_automations: bool,
    #[serde(rename = "systemSettled")]
    pub system_settled: bool,
    #[serde(rename = "heldSince", default)]
    pub held_since: Option<i64>,
    pub now: i64,
    #[serde(rename = "tickMs")]
    pub tick_ms: i64,
    #[serde(rename = "wakeSettleMs")]
    pub wake_settle_ms: i64,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
pub struct WakeGateEvalDecision {
    pub admitted: bool,
    #[serde(rename = "nextHeldSince")]
    pub next_held_since: Option<i64>,
    #[serde(rename = "creditedDelayMs")]
    pub credited_delay_ms: i64,
}

pub fn evaluate_automation_wake_gate(input: &WakeGateEvalInput) -> WakeGateEvalDecision {
    if !input.has_enabled_automations || input.system_settled {
        let cap = input.wake_settle_ms.saturating_add(input.tick_ms).max(0);
        let credited_delay_ms = match input.held_since {
            Some(held) => input.now.saturating_sub(held).clamp(0, cap),
            None => 0,
        };
        WakeGateEvalDecision {
            admitted: true,
            next_held_since: None,
            credited_delay_ms,
        }
    } else {
        WakeGateEvalDecision {
            admitted: false,
            next_held_since: Some(input.held_since.unwrap_or(input.now)),
            credited_delay_ms: 0,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct AutomationFailurePayload {
    pub error: String,
    #[serde(rename = "errorCode", skip_serializing_if = "Option::is_none", default)]
    pub error_code: Option<String>,
    #[serde(
        rename = "errorParams",
        skip_serializing_if = "Option::is_none",
        default
    )]
    pub error_params: Option<HashMap<String, String>>,
}

impl AutomationFailurePayload {
    fn simple(code: &str, error: &str) -> Self {
        Self {
            error: error.to_string(),
            error_code: Some(code.to_string()),
            error_params: None,
        }
    }

    fn wsl_distro_stopped(distro: &str) -> Self {
        let mut params = HashMap::new();
        params.insert("distro".to_string(), distro.to_string());
        Self {
            error: format!(
                "The WSL distro {distro} is stopped, so this scheduled run did not start it. Start the distro or use Run now; later runs go ahead while it runs."
            ),
            error_code: Some("wslDistroStopped".to_string()),
            error_params: Some(params),
        }
    }
}

#[derive(Debug, Clone, Deserialize)]
pub struct DispatchPreflightInput {
    #[serde(rename = "isActive")]
    pub is_active: bool,
    #[serde(rename = "runExists")]
    pub run_exists: bool,
    #[serde(rename = "automationExists")]
    pub automation_exists: bool,
    #[serde(rename = "isTavrodFenced", default)]
    pub is_tavrod_fenced: bool,
    #[serde(rename = "runStatus")]
    pub run_status: String,
    #[serde(rename = "expectedStatus")]
    pub expected_status: String,
    #[serde(rename = "definitionChanged", default)]
    pub definition_changed: bool,
    #[serde(rename = "destinationChanged", default)]
    pub destination_changed: bool,
    #[serde(rename = "targetOk")]
    pub target_ok: bool,
    #[serde(rename = "targetKind", default)]
    pub target_kind: Option<String>,
    #[serde(rename = "targetFailure", default)]
    pub target_failure: Option<AutomationFailurePayload>,
    #[serde(rename = "wslMoveBackoff", default)]
    pub wsl_move_backoff: Option<String>,
    #[serde(rename = "wslDistroStopped", default)]
    pub wsl_distro_stopped: Option<String>,
    #[serde(default)]
    pub surface: Option<String>,
    #[serde(rename = "hasRepoLauncher", default)]
    pub has_repo_launcher: bool,
    #[serde(rename = "hasBotLauncher", default)]
    pub has_bot_launcher: bool,
    #[serde(rename = "hasChatLauncher", default)]
    pub has_chat_launcher: bool,
    #[serde(rename = "agentSupported", default)]
    pub agent_supported: Option<bool>,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
pub struct DispatchPreflightDecision {
    pub outcome: String,
    #[serde(
        rename = "launcherKind",
        skip_serializing_if = "Option::is_none"
    )]
    pub launcher_kind: Option<String>,
    #[serde(
        rename = "cancelReason",
        skip_serializing_if = "Option::is_none"
    )]
    pub cancel_reason: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub failure: Option<AutomationFailurePayload>,
}

pub fn evaluate_dispatch_preflight(input: &DispatchPreflightInput) -> DispatchPreflightDecision {
    if !input.is_active {
        return DispatchPreflightDecision {
            outcome: "cancel".to_string(),
            launcher_kind: None,
            cancel_reason: Some(CANCEL_STOPPED_MESSAGE.to_string()),
            failure: None,
        };
    }
    if !input.run_exists || !input.automation_exists {
        return DispatchPreflightDecision {
            outcome: "cancel".to_string(),
            launcher_kind: None,
            cancel_reason: Some(CANCEL_REMOVED_MESSAGE.to_string()),
            failure: None,
        };
    }
    if input.is_tavrod_fenced {
        return DispatchPreflightDecision {
            outcome: "cancel".to_string(),
            launcher_kind: None,
            cancel_reason: Some(CANCEL_TAVROD_FENCED_MESSAGE.to_string()),
            failure: None,
        };
    }
    if input.run_status != input.expected_status {
        return DispatchPreflightDecision {
            outcome: "already_settled".to_string(),
            launcher_kind: None,
            cancel_reason: None,
            failure: None,
        };
    }
    if input.definition_changed {
        return DispatchPreflightDecision {
            outcome: "refuse".to_string(),
            launcher_kind: None,
            cancel_reason: None,
            failure: Some(AutomationFailurePayload::simple(
                "automationChanged",
                COPY_AUTOMATION_CHANGED,
            )),
        };
    }
    if input.destination_changed {
        return DispatchPreflightDecision {
            outcome: "refuse".to_string(),
            launcher_kind: None,
            cancel_reason: None,
            failure: Some(AutomationFailurePayload::simple(
                "destinationChanged",
                COPY_DESTINATION_CHANGED,
            )),
        };
    }
    if !input.target_ok {
        return DispatchPreflightDecision {
            outcome: "refuse".to_string(),
            launcher_kind: None,
            cancel_reason: None,
            failure: Some(input.target_failure.clone().unwrap_or_else(|| {
                AutomationFailurePayload::simple("noDispatchHost", COPY_NO_DISPATCH_HOST)
            })),
        };
    }
    if let Some(backoff) = input.wsl_move_backoff.as_deref() {
        let failure = if backoff == "moving" {
            AutomationFailurePayload::simple("wslMoveInProgress", COPY_WSL_MOVE_IN_PROGRESS)
        } else {
            AutomationFailurePayload::simple("wslMoveOwnedByHost", COPY_WSL_MOVE_OWNED_BY_HOST)
        };
        return DispatchPreflightDecision {
            outcome: "refuse".to_string(),
            launcher_kind: None,
            cancel_reason: None,
            failure: Some(failure),
        };
    }

    let is_bot = input.target_kind.as_deref() == Some("bot");
    let is_chat = !is_bot && input.surface.as_deref() == Some("chat");
    let can_dispatch = if is_bot {
        input.has_bot_launcher
    } else if is_chat {
        input.has_chat_launcher
    } else {
        input.has_repo_launcher
    };
    if !can_dispatch {
        return DispatchPreflightDecision {
            outcome: "refuse".to_string(),
            launcher_kind: None,
            cancel_reason: None,
            failure: Some(AutomationFailurePayload::simple(
                "noDispatchHost",
                COPY_NO_DISPATCH_HOST,
            )),
        };
    }

    if let Some(distro) = input.wsl_distro_stopped.as_deref()
        && !distro.is_empty()
    {
        return DispatchPreflightDecision {
            outcome: "refuse".to_string(),
            launcher_kind: None,
            cancel_reason: None,
            failure: Some(AutomationFailurePayload::wsl_distro_stopped(distro)),
        };
    }

    if input.agent_supported == Some(false) {
        return DispatchPreflightDecision {
            outcome: "fail_unsupported_agent".to_string(),
            launcher_kind: None,
            cancel_reason: None,
            failure: Some(AutomationFailurePayload {
                error: UNSUPPORTED_AGENT_MESSAGE.to_string(),
                error_code: None,
                error_params: None,
            }),
        };
    }

    let launcher_kind = if is_bot {
        "bot"
    } else if is_chat {
        "chat"
    } else {
        "terminal"
    };
    DispatchPreflightDecision {
        outcome: "proceed".to_string(),
        launcher_kind: Some(launcher_kind.to_string()),
        cancel_reason: None,
        failure: None,
    }
}

#[derive(Debug, Clone, Deserialize)]
pub struct RetentionRunInput {
    pub id: String,
    #[serde(rename = "automationId")]
    pub automation_id: String,
    pub status: String,
    #[serde(rename = "dispatchedAt", default)]
    pub dispatched_at: Option<i64>,
    #[serde(rename = "startedAt", default)]
    pub started_at: Option<i64>,
    #[serde(rename = "createdAt")]
    pub created_at: i64,
    #[serde(rename = "terminalPaneKey", default)]
    pub terminal_pane_key: Option<String>,
    #[serde(rename = "terminalPtyId", default)]
    pub terminal_pty_id: Option<String>,
    #[serde(rename = "firstSeenAt", default)]
    pub first_seen_at: Option<i64>,
    #[serde(rename = "terminalAlive")]
    pub terminal_alive: bool,
    #[serde(rename = "paneKept", default)]
    pub pane_kept: bool,
    #[serde(rename = "clientUse")]
    pub client_use: String,
    #[serde(rename = "ownsWorkspace", default)]
    pub owns_workspace: bool,
}

#[derive(Debug, Clone, Deserialize)]
pub struct RunTerminalRetentionPlanInput {
    #[serde(rename = "automationId")]
    pub automation_id: String,
    pub runs: Vec<RetentionRunInput>,
    pub now: i64,
    #[serde(default)]
    pub keep: Option<usize>,
    #[serde(rename = "graceMs", default)]
    pub grace_ms: Option<i64>,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
pub struct FirstSeenRecord {
    #[serde(rename = "runId")]
    pub run_id: String,
    #[serde(rename = "seenAt")]
    pub seen_at: i64,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(tag = "action", rename_all = "snake_case")]
pub enum RetentionAction {
    ForgetDead {
        #[serde(rename = "runId")]
        run_id: String,
        #[serde(rename = "keepPane")]
        keep_pane: bool,
    },
    SkipReusedPane {
        #[serde(rename = "runId")]
        run_id: String,
    },
    KeepWithinQuota {
        #[serde(rename = "runId")]
        run_id: String,
    },
    WaitGrace {
        #[serde(rename = "runId")]
        run_id: String,
    },
    SkipInUse {
        #[serde(rename = "runId")]
        run_id: String,
    },
    SleepWorkspace {
        #[serde(rename = "runId")]
        run_id: String,
    },
    CloseAndForget {
        #[serde(rename = "runId")]
        run_id: String,
    },
    ProbeShellThenClose {
        #[serde(rename = "runId")]
        run_id: String,
    },
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
pub struct RunTerminalRetentionPlan {
    pub actions: Vec<RetentionAction>,
    #[serde(rename = "recordFirstSeen")]
    pub record_first_seen: Vec<FirstSeenRecord>,
}

fn run_recency(dispatched_at: Option<i64>, started_at: Option<i64>, created_at: i64) -> i64 {
    dispatched_at.or(started_at).unwrap_or(created_at)
}

pub fn plan_run_terminal_retention(
    input: &RunTerminalRetentionPlanInput,
) -> Result<RunTerminalRetentionPlan, String> {
    if input.runs.len() > MAX_RETENTION_RUNS {
        return Err(format!(
            "retention runs count {} exceeds limit {MAX_RETENTION_RUNS}",
            input.runs.len()
        ));
    }
    let keep_limit = input.keep.unwrap_or(DEFAULT_RUN_TERMINALS_KEPT);
    let grace_ms = input
        .grace_ms
        .unwrap_or(DEFAULT_RUN_TERMINAL_GRACE_MS)
        .max(0);

    let mut eligible: Vec<&RetentionRunInput> = input
        .runs
        .iter()
        .filter(|run| {
            run.automation_id == input.automation_id
                && run
                    .terminal_pane_key
                    .as_deref()
                    .is_some_and(|key| !key.is_empty())
                && run
                    .terminal_pty_id
                    .as_deref()
                    .is_some_and(|pty| !pty.is_empty())
                && run.status != "pending"
                && run.status != "dispatching"
        })
        .collect();

    eligible.sort_by(|a, b| {
        run_recency(b.dispatched_at, b.started_at, b.created_at).cmp(&run_recency(
            a.dispatched_at,
            a.started_at,
            a.created_at,
        ))
    });

    let mut owned_pane_keys: HashSet<&str> = HashSet::new();
    let mut kept = 0usize;
    let mut actions = Vec::new();
    let mut record_first_seen = Vec::new();

    for run in eligible {
        let seen_at = match run.first_seen_at {
            Some(existing) => existing,
            None => {
                record_first_seen.push(FirstSeenRecord {
                    run_id: run.id.clone(),
                    seen_at: input.now,
                });
                input.now
            }
        };

        if !run.terminal_alive {
            if is_final_automation_run_status(&run.status) {
                actions.push(RetentionAction::ForgetDead {
                    run_id: run.id.clone(),
                    keep_pane: run.pane_kept,
                });
            }
            continue;
        }

        let pane_key = run.terminal_pane_key.as_deref().unwrap_or_default();
        if owned_pane_keys.contains(pane_key) {
            actions.push(RetentionAction::SkipReusedPane {
                run_id: run.id.clone(),
            });
            continue;
        }
        owned_pane_keys.insert(pane_key);

        if kept < keep_limit {
            kept += 1;
            actions.push(RetentionAction::KeepWithinQuota {
                run_id: run.id.clone(),
            });
            continue;
        }

        if input.now.saturating_sub(seen_at) < grace_ms {
            actions.push(RetentionAction::WaitGrace {
                run_id: run.id.clone(),
            });
            continue;
        }

        if run.client_use != "unused" {
            actions.push(RetentionAction::SkipInUse {
                run_id: run.id.clone(),
            });
            continue;
        }

        if run.status == "completed" {
            if run.owns_workspace {
                actions.push(RetentionAction::SleepWorkspace {
                    run_id: run.id.clone(),
                });
            } else {
                actions.push(RetentionAction::CloseAndForget {
                    run_id: run.id.clone(),
                });
            }
        } else {
            actions.push(RetentionAction::ProbeShellThenClose {
                run_id: run.id.clone(),
            });
        }
    }

    Ok(RunTerminalRetentionPlan {
        actions,
        record_first_seen,
    })
}

#[derive(Debug, Clone, Deserialize)]
pub struct ReusableRunTargetInput {
    #[serde(rename = "hostId")]
    pub host_id: String,
    #[serde(rename = "repoId")]
    pub repo_id: String,
    pub path: String,
}

#[derive(Debug, Clone, Deserialize)]
pub struct ReusableCandidateRunInput {
    pub id: String,
    #[serde(rename = "automationId")]
    pub automation_id: String,
    pub status: String,
    #[serde(rename = "workspaceId", default)]
    pub workspace_id: Option<String>,
    #[serde(rename = "dispatchedAt", default)]
    pub dispatched_at: Option<i64>,
    #[serde(rename = "startedAt", default)]
    pub started_at: Option<i64>,
    #[serde(rename = "createdAt")]
    pub created_at: i64,
    #[serde(rename = "terminalPaneKey", default)]
    pub terminal_pane_key: Option<String>,
    #[serde(rename = "terminalPtyId", default)]
    pub terminal_pty_id: Option<String>,
    #[serde(rename = "runContext", default)]
    pub run_context: Option<ReusableRunTargetInput>,
    #[serde(rename = "paneAgentState", default)]
    pub pane_agent_state: Option<String>,
    #[serde(rename = "paneAgentType", default)]
    pub pane_agent_type: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct SelectReusableRunInput {
    #[serde(rename = "automationId")]
    pub automation_id: String,
    #[serde(rename = "agentId")]
    pub agent_id: String,
    #[serde(rename = "worktreeId")]
    pub worktree_id: String,
    pub target: ReusableRunTargetInput,
    #[serde(rename = "currentRunId")]
    pub current_run_id: String,
    pub runs: Vec<ReusableCandidateRunInput>,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
pub struct ReusableRunSelection {
    #[serde(rename = "candidateRunIds")]
    pub candidate_run_ids: Vec<String>,
}

fn is_windows_absolute_path_like(value: &str) -> bool {
    let bytes = value.as_bytes();
    let has_drive = bytes.len() >= 3
        && bytes[0].is_ascii_alphabetic()
        && bytes[1] == b':'
        && (bytes[2] == b'\\' || bytes[2] == b'/');
    has_drive || value.starts_with("\\\\") || value.starts_with("//")
}

fn collapse_slashes(value: &str) -> String {
    let mut out = String::with_capacity(value.len());
    let mut prev_slash = false;
    for ch in value.chars() {
        if ch == '/' {
            if !prev_slash {
                out.push('/');
            }
            prev_slash = true;
        } else {
            out.push(ch);
            prev_slash = false;
        }
    }
    out
}

fn trim_trailing_slash(value: &str) -> &str {
    if value.len() <= 1 || value == "//" {
        return value;
    }
    // Preserve Windows drive root like "C:/"
    let bytes = value.as_bytes();
    if bytes.len() == 3 && bytes[0].is_ascii_alphabetic() && bytes[1] == b':' && bytes[2] == b'/' {
        return value;
    }
    let trimmed = value.trim_end_matches('/');
    if trimmed.is_empty() { "/" } else { trimmed }
}

fn normalize_path_for_comparison(raw: &str) -> String {
    let is_windows = is_windows_absolute_path_like(raw);
    let sep_normalized = if is_windows {
        let replaced = raw.replace('\\', "/");
        let collapsed = collapse_slashes(&replaced);
        if raw.starts_with("\\\\") || raw.starts_with("//") {
            format!("//{}", collapsed.trim_start_matches('/'))
        } else {
            collapsed
        }
    } else {
        collapse_slashes(raw)
    };
    let trimmed = trim_trailing_slash(&sep_normalized);

    // Handle WSL UNC aliases: //wsl.localhost/<distro>/... or //wsl$/<distro>/...
    if let Some(rest) = trimmed.strip_prefix("//")
        && let Some((host, after_host)) = rest.split_once('/')
        && (host.eq_ignore_ascii_case("wsl.localhost") || host.eq_ignore_ascii_case("wsl$"))
    {
        if let Some((distro, tail)) = after_host.split_once('/') {
            if !distro.is_empty() {
                return format!("//wsl/{}/{}", distro.to_ascii_lowercase(), tail);
            }
        } else if !after_host.is_empty() {
            return format!("//wsl/{}", after_host.to_ascii_lowercase());
        }
    }

    if is_windows {
        trimmed.to_ascii_lowercase()
    } else {
        trimmed.to_string()
    }
}

pub fn select_reusable_automation_run(
    input: &SelectReusableRunInput,
) -> Result<ReusableRunSelection, String> {
    if input.runs.len() > MAX_REUSABLE_CANDIDATE_RUNS {
        return Err(format!(
            "reusable candidate runs count {} exceeds limit {MAX_REUSABLE_CANDIDATE_RUNS}",
            input.runs.len()
        ));
    }

    let normalized_target_path = normalize_path_for_comparison(&input.target.path);

    let mut own_runs: Vec<&ReusableCandidateRunInput> = input
        .runs
        .iter()
        .filter(|run| run.id != input.current_run_id && run.automation_id == input.automation_id)
        .collect();

    own_runs.sort_by(|a, b| {
        run_recency(b.dispatched_at, b.started_at, b.created_at).cmp(&run_recency(
            a.dispatched_at,
            a.started_at,
            a.created_at,
        ))
    });

    let mut seen_pane_keys: HashSet<&str> = HashSet::new();
    let mut candidate_run_ids = Vec::new();

    for run in own_runs {
        let Some(pane_key) = run.terminal_pane_key.as_deref() else {
            continue;
        };
        if pane_key.is_empty() || seen_pane_keys.contains(pane_key) {
            continue;
        }
        seen_pane_keys.insert(pane_key);

        let reusable_basics = run.workspace_id.as_deref() == Some(input.worktree_id.as_str())
            && run.status == "completed"
            && run
                .terminal_pty_id
                .as_deref()
                .is_some_and(|pty| !pty.is_empty());
        if !reusable_basics {
            continue;
        }

        if let Some(ctx) = &run.run_context
            && (ctx.host_id != input.target.host_id
                || ctx.repo_id != input.target.repo_id
                || normalize_path_for_comparison(&ctx.path) != normalized_target_path)
        {
            continue;
        }

        if run.pane_agent_state.as_deref() != Some("done") {
            continue;
        }
        let agent_ok = match run.pane_agent_type.as_deref() {
            None | Some("") | Some("unknown") => true,
            Some(agent) => agent == input.agent_id,
        };
        if !agent_ok {
            continue;
        }

        candidate_run_ids.push(run.id.clone());
    }

    Ok(ReusableRunSelection { candidate_run_ids })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn startup_recovery_classifies_pending_deferred_and_dispatched_runs() {
        let runs = vec![
            RecoverableRunInput {
                id: "r-pending-normal".to_string(),
                status: "pending".to_string(),
                trigger: "scheduled".to_string(),
                error_code: None,
                has_terminal_handle: false,
            },
            RecoverableRunInput {
                id: "r-pending-deferred".to_string(),
                status: "pending".to_string(),
                trigger: "event".to_string(),
                error_code: Some("botOutsideWorkHours".to_string()),
                has_terminal_handle: false,
            },
            RecoverableRunInput {
                id: "r-pending-manual-deferred".to_string(),
                status: "pending".to_string(),
                trigger: "manual".to_string(),
                error_code: Some("botOutsideWorkHours".to_string()),
                has_terminal_handle: false,
            },
            RecoverableRunInput {
                id: "r-dispatched-ready".to_string(),
                status: "dispatched".to_string(),
                trigger: "scheduled".to_string(),
                error_code: None,
                has_terminal_handle: true,
            },
            RecoverableRunInput {
                id: "r-dispatching-unattached".to_string(),
                status: "dispatching".to_string(),
                trigger: "scheduled".to_string(),
                error_code: None,
                has_terminal_handle: false,
            },
            RecoverableRunInput {
                id: "r-completed".to_string(),
                status: "completed".to_string(),
                trigger: "scheduled".to_string(),
                error_code: None,
                has_terminal_handle: false,
            },
        ];

        let plan = plan_retained_run_recovery(&runs).expect("recovery plan");
        assert_eq!(
            plan.strand_immediately,
            vec![
                StrandedRunDecision {
                    run_id: "r-pending-normal".to_string(),
                    error: STRANDED_PENDING_MESSAGE.to_string(),
                },
                StrandedRunDecision {
                    run_id: "r-pending-manual-deferred".to_string(),
                    error: STRANDED_PENDING_MESSAGE.to_string(),
                },
            ]
        );
        assert_eq!(plan.keep_deferred_pending, vec!["r-pending-deferred"]);
        assert_eq!(plan.attach_immediately, vec!["r-dispatched-ready"]);
        assert_eq!(plan.track_pending_reattach, vec!["r-dispatching-unattached"]);
    }

    #[test]
    fn retained_run_sweep_respects_surface_settle_grace_and_strands_after_deadline() {
        let base_runs = vec![
            PendingRetainedRunInput {
                id: "r-settled".to_string(),
                status: "completed".to_string(),
                still_retained: false,
                attached: false,
            },
            PendingRetainedRunInput {
                id: "r-attached".to_string(),
                status: "dispatched".to_string(),
                still_retained: true,
                attached: true,
            },
            PendingRetainedRunInput {
                id: "r-dispatching".to_string(),
                status: "dispatching".to_string(),
                still_retained: true,
                attached: false,
            },
            PendingRetainedRunInput {
                id: "r-dispatched".to_string(),
                status: "dispatched".to_string(),
                still_retained: true,
                attached: false,
            },
        ];

        // Before surface ready: never strand
        let before_ready = evaluate_retained_run_sweep(&RetainedRunSweepInput {
            pending_runs: base_runs.clone(),
            surface_ready_at: None,
            now: 1_000_000,
            surface_settle_ms: None,
        })
        .expect("before ready");
        assert!(before_ready.keep_armed);
        assert_eq!(
            before_ready.remaining_run_ids,
            vec!["r-dispatching", "r-dispatched"]
        );

        // After surface ready + settle window: strand both with distinct messages
        let after_grace = evaluate_retained_run_sweep(&RetainedRunSweepInput {
            pending_runs: base_runs,
            surface_ready_at: Some(10_000),
            now: 10_000 + DEFAULT_SURFACE_SETTLE_MS,
            surface_settle_ms: None,
        })
        .expect("after grace");
        assert!(!after_grace.keep_armed);
        assert!(after_grace.remaining_run_ids.is_empty());
        assert_eq!(
            after_grace.actions,
            vec![
                RetainedRunSweepAction::DropSettled {
                    run_id: "r-settled".to_string()
                },
                RetainedRunSweepAction::DropAttached {
                    run_id: "r-attached".to_string()
                },
                RetainedRunSweepAction::Strand {
                    run_id: "r-dispatching".to_string(),
                    error: STRANDED_DISPATCHING_MESSAGE.to_string(),
                },
                RetainedRunSweepAction::Strand {
                    run_id: "r-dispatched".to_string(),
                    error: STRANDED_LOST_TERMINAL_MESSAGE.to_string(),
                },
            ]
        );
    }

    #[test]
    fn wake_gate_holds_until_settled_and_clamps_credited_delay() {
        let held = evaluate_automation_wake_gate(&WakeGateEvalInput {
            has_enabled_automations: true,
            system_settled: false,
            held_since: None,
            now: 100_000,
            tick_ms: 60_000,
            wake_settle_ms: 120_000,
        });
        assert!(!held.admitted);
        assert_eq!(held.next_held_since, Some(100_000));
        assert_eq!(held.credited_delay_ms, 0);

        // Settled far later -> clamped to wake_settle_ms + tick_ms
        let settled = evaluate_automation_wake_gate(&WakeGateEvalInput {
            has_enabled_automations: true,
            system_settled: true,
            held_since: held.next_held_since,
            now: 900_000,
            tick_ms: 60_000,
            wake_settle_ms: 120_000,
        });
        assert!(settled.admitted);
        assert_eq!(settled.next_held_since, None);
        assert_eq!(settled.credited_delay_ms, 180_000);

        // NTP step back -> clamped at 0
        let ntp_back = evaluate_automation_wake_gate(&WakeGateEvalInput {
            has_enabled_automations: true,
            system_settled: true,
            held_since: Some(500_000),
            now: 400_000,
            tick_ms: 60_000,
            wake_settle_ms: 120_000,
        });
        assert!(ntp_back.admitted);
        assert_eq!(ntp_back.credited_delay_ms, 0);
    }

    #[test]
    fn dispatch_preflight_enforces_precedence_and_exact_failure_copy() {
        let base = DispatchPreflightInput {
            is_active: true,
            run_exists: true,
            automation_exists: true,
            is_tavrod_fenced: false,
            run_status: "pending".to_string(),
            expected_status: "pending".to_string(),
            definition_changed: false,
            destination_changed: false,
            target_ok: true,
            target_kind: Some("repo".to_string()),
            target_failure: None,
            wsl_move_backoff: None,
            wsl_distro_stopped: None,
            surface: Some("terminal".to_string()),
            has_repo_launcher: true,
            has_bot_launcher: false,
            has_chat_launcher: false,
            agent_supported: Some(true),
        };

        let ok = evaluate_dispatch_preflight(&base);
        assert_eq!(ok.outcome, "proceed");
        assert_eq!(ok.launcher_kind.as_deref(), Some("terminal"));

        let fenced = evaluate_dispatch_preflight(&DispatchPreflightInput {
            is_tavrod_fenced: true,
            ..base.clone()
        });
        assert_eq!(fenced.outcome, "cancel");
        assert_eq!(
            fenced.cancel_reason.as_deref(),
            Some(CANCEL_TAVROD_FENCED_MESSAGE)
        );

        let wsl_stopped = evaluate_dispatch_preflight(&DispatchPreflightInput {
            wsl_distro_stopped: Some("Ubuntu".to_string()),
            ..base.clone()
        });
        assert_eq!(wsl_stopped.outcome, "refuse");
        assert_eq!(
            wsl_stopped
                .failure
                .as_ref()
                .and_then(|f| f.error_code.as_deref()),
            Some("wslDistroStopped")
        );
        assert!(
            wsl_stopped
                .failure
                .as_ref()
                .unwrap()
                .error
                .contains("The WSL distro Ubuntu is stopped")
        );

        let unsupported = evaluate_dispatch_preflight(&DispatchPreflightInput {
            agent_supported: Some(false),
            ..base
        });
        assert_eq!(unsupported.outcome, "fail_unsupported_agent");
    }

    #[test]
    fn retention_plan_deduplicates_panes_keeps_quota_and_sleeps_owned_workspace() {
        let now = 2_000_000;
        let plan = plan_run_terminal_retention(&RunTerminalRetentionPlanInput {
            automation_id: "auto-1".to_string(),
            now,
            keep: Some(1),
            grace_ms: Some(600_000),
            runs: vec![
                RetentionRunInput {
                    id: "newest".to_string(),
                    automation_id: "auto-1".to_string(),
                    status: "completed".to_string(),
                    dispatched_at: Some(1_000_000),
                    started_at: None,
                    created_at: 900_000,
                    terminal_pane_key: Some("pane-1".to_string()),
                    terminal_pty_id: Some("pty-1".to_string()),
                    first_seen_at: Some(1_000_000),
                    terminal_alive: true,
                    pane_kept: true,
                    client_use: "unused".to_string(),
                    owns_workspace: false,
                },
                RetentionRunInput {
                    id: "reused-older".to_string(),
                    automation_id: "auto-1".to_string(),
                    status: "completed".to_string(),
                    dispatched_at: Some(900_000),
                    started_at: None,
                    created_at: 800_000,
                    terminal_pane_key: Some("pane-1".to_string()),
                    terminal_pty_id: Some("pty-1".to_string()),
                    first_seen_at: Some(900_000),
                    terminal_alive: true,
                    pane_kept: true,
                    client_use: "unused".to_string(),
                    owns_workspace: false,
                },
                RetentionRunInput {
                    id: "owned-ws".to_string(),
                    automation_id: "auto-1".to_string(),
                    status: "completed".to_string(),
                    dispatched_at: Some(800_000),
                    started_at: None,
                    created_at: 700_000,
                    terminal_pane_key: Some("pane-2".to_string()),
                    terminal_pty_id: Some("pty-2".to_string()),
                    first_seen_at: Some(1_000_000),
                    terminal_alive: true,
                    pane_kept: true,
                    client_use: "unused".to_string(),
                    owns_workspace: true,
                },
                RetentionRunInput {
                    id: "dead-slept".to_string(),
                    automation_id: "auto-1".to_string(),
                    status: "completed".to_string(),
                    dispatched_at: Some(700_000),
                    started_at: None,
                    created_at: 600_000,
                    terminal_pane_key: Some("pane-3".to_string()),
                    terminal_pty_id: Some("pty-3".to_string()),
                    first_seen_at: None,
                    terminal_alive: false,
                    pane_kept: true,
                    client_use: "unused".to_string(),
                    owns_workspace: false,
                },
            ],
        })
        .expect("retention plan");

        assert_eq!(
            plan.actions,
            vec![
                RetentionAction::KeepWithinQuota {
                    run_id: "newest".to_string()
                },
                RetentionAction::SkipReusedPane {
                    run_id: "reused-older".to_string()
                },
                RetentionAction::SleepWorkspace {
                    run_id: "owned-ws".to_string()
                },
                RetentionAction::ForgetDead {
                    run_id: "dead-slept".to_string(),
                    keep_pane: true
                },
            ]
        );
        assert_eq!(
            plan.record_first_seen,
            vec![FirstSeenRecord {
                run_id: "dead-slept".to_string(),
                seen_at: now
            }]
        );
    }

    #[test]
    fn select_reusable_run_handles_wsl_unc_aliases_and_pane_recency() {
        let selection = select_reusable_automation_run(&SelectReusableRunInput {
            automation_id: "auto-1".to_string(),
            agent_id: "claude".to_string(),
            worktree_id: "r1::wt1".to_string(),
            target: ReusableRunTargetInput {
                host_id: "local".to_string(),
                repo_id: "r1".to_string(),
                path: r"\\wsl.localhost\Ubuntu\home\dev\Repo".to_string(),
            },
            current_run_id: "run-now".to_string(),
            runs: vec![
                ReusableCandidateRunInput {
                    id: "run-newer-same-pane-busy".to_string(),
                    automation_id: "auto-1".to_string(),
                    status: "dispatched".to_string(),
                    workspace_id: Some("r1::wt1".to_string()),
                    dispatched_at: Some(300),
                    started_at: None,
                    created_at: 300,
                    terminal_pane_key: Some("pane-a".to_string()),
                    terminal_pty_id: Some("pty-a".to_string()),
                    run_context: None,
                    pane_agent_state: Some("working".to_string()),
                    pane_agent_type: Some("claude".to_string()),
                },
                ReusableCandidateRunInput {
                    id: "run-older-same-pane-completed".to_string(),
                    automation_id: "auto-1".to_string(),
                    status: "completed".to_string(),
                    workspace_id: Some("r1::wt1".to_string()),
                    dispatched_at: Some(200),
                    started_at: None,
                    created_at: 200,
                    terminal_pane_key: Some("pane-a".to_string()),
                    terminal_pty_id: Some("pty-a".to_string()),
                    run_context: None,
                    pane_agent_state: Some("done".to_string()),
                    pane_agent_type: Some("claude".to_string()),
                },
                ReusableCandidateRunInput {
                    id: "run-wsl-match".to_string(),
                    automation_id: "auto-1".to_string(),
                    status: "completed".to_string(),
                    workspace_id: Some("r1::wt1".to_string()),
                    dispatched_at: Some(150),
                    started_at: None,
                    created_at: 150,
                    terminal_pane_key: Some("pane-b".to_string()),
                    terminal_pty_id: Some("pty-b".to_string()),
                    run_context: Some(ReusableRunTargetInput {
                        host_id: "local".to_string(),
                        repo_id: "r1".to_string(),
                        path: r"\\wsl$\ubuntu\home\dev\Repo\".to_string(),
                    }),
                    pane_agent_state: Some("done".to_string()),
                    pane_agent_type: Some("unknown".to_string()),
                },
            ],
        })
        .expect("selection");

        assert_eq!(selection.candidate_run_ids, vec!["run-wsl-match"]);
    }

    #[test]
    fn enforces_bug_001_bounded_limits() {
        let too_many: Vec<RecoverableRunInput> = (0..=MAX_RECOVERABLE_RUNS)
            .map(|i| RecoverableRunInput {
                id: format!("r-{i}"),
                status: "completed".to_string(),
                trigger: "scheduled".to_string(),
                error_code: None,
                has_terminal_handle: false,
            })
            .collect();
        let err = plan_retained_run_recovery(&too_many).expect_err("must reject oversized input");
        assert!(err.contains("exceeds limit"));
    }
}
