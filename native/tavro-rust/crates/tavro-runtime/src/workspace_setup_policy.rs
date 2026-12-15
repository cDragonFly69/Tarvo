use serde::{Deserialize, Serialize};
use std::io::{self, BufRead, Read, Write};
use std::path::Path;

const MAX_WORKSPACE_SETUP_POLICY_REQUEST_BYTES: usize = 1024 * 1024;
pub const DEFAULT_POSIX_BASH_PATH: &str = "/bin/bash";
pub const DEFAULT_POSIX_SH_PATH: &str = "/bin/sh";
const DEFAULT_POSIX_SHELL_CANDIDATES: &[&str] = &["/bin/bash", "/usr/bin/bash", "/bin/sh"];

fn default_true() -> bool {
    true
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkspaceSetupPolicyInput {
    #[serde(default)]
    pub is_bot_worker: bool,
    #[serde(default)]
    pub requested_setup: Option<String>,
    #[serde(default)]
    pub repo_setup_run_policy: Option<String>,
    #[serde(default)]
    pub bot_worker_auto_setup_enabled: Option<bool>,
    #[serde(default = "default_true")]
    pub has_setup_script: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkspaceSetupPolicyDecision {
    pub setup_decision: String,
    pub run_setup: bool,
    pub create_setup_terminal: bool,
    pub activate_setup_terminal: bool,
    pub prefer_agent_chat_focus: bool,
    pub reason: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PosixSetupShellInput {
    #[serde(default)]
    pub preferred_shell: Option<String>,
    #[serde(default)]
    pub candidate_paths: Option<Vec<String>>,
    #[serde(default = "default_true")]
    pub verify_on_disk: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PosixSetupShellResolution {
    pub executable: String,
    pub shell_name: String,
    pub login_flag: String,
    pub fallback_used: bool,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PosixSetupCommandInput {
    pub runner_script_path: String,
    #[serde(default)]
    pub completion_marker_prefix: Option<String>,
    #[serde(default)]
    pub preferred_shell: Option<String>,
    #[serde(default)]
    pub candidate_paths: Option<Vec<String>>,
    #[serde(default = "default_true")]
    pub verify_on_disk: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PosixSetupCommandResult {
    pub shell: PosixSetupShellResolution,
    pub runner_command: String,
    pub command: String,
}

pub fn evaluate_workspace_setup_policy(
    input: &WorkspaceSetupPolicyInput,
) -> WorkspaceSetupPolicyDecision {
    let requested = input
        .requested_setup
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty());
    let repo_policy = input
        .repo_setup_run_policy
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty());

    if requested == Some("skip") {
        return WorkspaceSetupPolicyDecision {
            setup_decision: "skip".to_string(),
            run_setup: false,
            create_setup_terminal: false,
            activate_setup_terminal: false,
            prefer_agent_chat_focus: true,
            reason: "explicit_skip".to_string(),
        };
    }

    if requested == Some("run") {
        return WorkspaceSetupPolicyDecision {
            setup_decision: "run".to_string(),
            run_setup: true,
            create_setup_terminal: input.has_setup_script,
            activate_setup_terminal: !input.is_bot_worker,
            prefer_agent_chat_focus: input.is_bot_worker,
            reason: if input.is_bot_worker {
                "bot_worker_explicit_run_background".to_string()
            } else {
                "explicit_run".to_string()
            },
        };
    }

    if input.is_bot_worker {
        let auto_enabled = input.bot_worker_auto_setup_enabled.unwrap_or(false);
        if !auto_enabled {
            return WorkspaceSetupPolicyDecision {
                setup_decision: "skip".to_string(),
                run_setup: false,
                create_setup_terminal: false,
                activate_setup_terminal: false,
                prefer_agent_chat_focus: true,
                reason: "bot_worker_skip_setup_by_default".to_string(),
            };
        }
        if repo_policy == Some("skip-by-default") {
            return WorkspaceSetupPolicyDecision {
                setup_decision: "skip".to_string(),
                run_setup: false,
                create_setup_terminal: false,
                activate_setup_terminal: false,
                prefer_agent_chat_focus: true,
                reason: "repo_skip_by_default".to_string(),
            };
        }
        return WorkspaceSetupPolicyDecision {
            setup_decision: "run".to_string(),
            run_setup: true,
            create_setup_terminal: input.has_setup_script,
            activate_setup_terminal: false,
            prefer_agent_chat_focus: true,
            reason: "bot_worker_opt_in_background".to_string(),
        };
    }

    if repo_policy == Some("skip-by-default") {
        return WorkspaceSetupPolicyDecision {
            setup_decision: "skip".to_string(),
            run_setup: false,
            create_setup_terminal: false,
            activate_setup_terminal: false,
            prefer_agent_chat_focus: false,
            reason: "repo_skip_by_default".to_string(),
        };
    }

    WorkspaceSetupPolicyDecision {
        setup_decision: "run".to_string(),
        run_setup: true,
        create_setup_terminal: input.has_setup_script,
        activate_setup_terminal: false,
        prefer_agent_chat_focus: false,
        reason: "repo_default_run".to_string(),
    }
}

fn is_valid_posix_abs_shell(candidate: &str) -> bool {
    candidate.starts_with('/')
        && !candidate.contains('\0')
        && !candidate.chars().any(char::is_whitespace)
}

fn shell_exists_on_disk(path: &str) -> bool {
    Path::new(path).is_file()
}

fn classify_shell(executable: &str, fallback_used: bool) -> PosixSetupShellResolution {
    let base = executable.rsplit('/').next().unwrap_or("sh");
    let is_bash = base == "bash";
    PosixSetupShellResolution {
        executable: executable.to_string(),
        shell_name: if is_bash {
            "bash".to_string()
        } else {
            "sh".to_string()
        },
        login_flag: if is_bash {
            "-lc".to_string()
        } else {
            "-c".to_string()
        },
        fallback_used,
    }
}

pub fn resolve_posix_setup_shell(input: &PosixSetupShellInput) -> PosixSetupShellResolution {
    if let Some(preferred) = input
        .preferred_shell
        .as_deref()
        .map(str::trim)
        .filter(|s| is_valid_posix_abs_shell(s))
        && (!input.verify_on_disk || shell_exists_on_disk(preferred))
    {
        return classify_shell(preferred, false);
    }

    let candidates: Vec<&str> = match &input.candidate_paths {
        Some(paths) if !paths.is_empty() => paths.iter().map(String::as_str).collect(),
        _ => DEFAULT_POSIX_SHELL_CANDIDATES.to_vec(),
    };

    for (idx, candidate) in candidates.iter().enumerate() {
        let trimmed = candidate.trim();
        if !is_valid_posix_abs_shell(trimmed) {
            continue;
        }
        if !input.verify_on_disk || shell_exists_on_disk(trimmed) {
            return classify_shell(trimmed, idx > 0);
        }
    }

    classify_shell(DEFAULT_POSIX_SH_PATH, true)
}

pub fn quote_posix_single(value: &str) -> String {
    format!("'{}'", value.replace('\'', "'\\''"))
}

pub fn build_posix_setup_command(input: &PosixSetupCommandInput) -> PosixSetupCommandResult {
    let shell = resolve_posix_setup_shell(&PosixSetupShellInput {
        preferred_shell: input.preferred_shell.clone(),
        candidate_paths: input.candidate_paths.clone(),
        verify_on_disk: input.verify_on_disk,
    });
    let quoted_runner = quote_posix_single(&input.runner_script_path);
    let runner_command = format!("{} {}", shell.executable, quoted_runner);
    let command = match input
        .completion_marker_prefix
        .as_deref()
        .filter(|prefix| !prefix.is_empty())
    {
        Some(prefix) => {
            let script = format!(
                "{runner_command}; status=$?; printf '\\n{prefix}%s\\n' \"$status\"; exit \"$status\""
            );
            format!(
                "{} {} {}",
                shell.executable,
                shell.login_flag,
                quote_posix_single(&script)
            )
        }
        None => runner_command.clone(),
    };
    PosixSetupCommandResult {
        shell,
        runner_command,
        command,
    }
}

#[derive(Debug, Deserialize)]
#[serde(tag = "op", rename_all = "snake_case")]
pub enum WorkspaceSetupPolicyRequest {
    #[serde(rename_all = "camelCase")]
    EvaluatePolicy {
        #[serde(flatten)]
        input: WorkspaceSetupPolicyInput,
    },
    #[serde(rename_all = "camelCase")]
    ResolvePosixShell {
        #[serde(flatten)]
        input: PosixSetupShellInput,
    },
    #[serde(rename_all = "camelCase")]
    BuildPosixSetupCommand {
        #[serde(flatten)]
        input: PosixSetupCommandInput,
    },
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkspaceSetupPolicyResponse {
    pub ok: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub decision: Option<WorkspaceSetupPolicyDecision>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub shell: Option<PosixSetupShellResolution>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub setup_command: Option<PosixSetupCommandResult>,
}

impl WorkspaceSetupPolicyResponse {
    fn err(message: impl Into<String>) -> Self {
        Self {
            ok: false,
            error: Some(message.into()),
            decision: None,
            shell: None,
            setup_command: None,
        }
    }
}

pub fn handle_workspace_setup_policy_request(
    request: WorkspaceSetupPolicyRequest,
) -> WorkspaceSetupPolicyResponse {
    match request {
        WorkspaceSetupPolicyRequest::EvaluatePolicy { input } => WorkspaceSetupPolicyResponse {
            ok: true,
            error: None,
            decision: Some(evaluate_workspace_setup_policy(&input)),
            shell: None,
            setup_command: None,
        },
        WorkspaceSetupPolicyRequest::ResolvePosixShell { input } => WorkspaceSetupPolicyResponse {
            ok: true,
            error: None,
            decision: None,
            shell: Some(resolve_posix_setup_shell(&input)),
            setup_command: None,
        },
        WorkspaceSetupPolicyRequest::BuildPosixSetupCommand { input } => {
            WorkspaceSetupPolicyResponse {
                ok: true,
                error: None,
                decision: None,
                shell: None,
                setup_command: Some(build_posix_setup_command(&input)),
            }
        }
    }
}

pub fn serve_runtime_workspace_setup_policy() -> Result<(), String> {
    let stdin = io::stdin();
    let stdout = io::stdout();
    let mut reader = io::BufReader::new(stdin.lock());
    let mut writer = io::BufWriter::new(stdout.lock());
    let mut line = Vec::new();

    loop {
        line.clear();
        let bytes = (&mut reader)
            .take((MAX_WORKSPACE_SETUP_POLICY_REQUEST_BYTES + 1) as u64)
            .read_until(b'\n', &mut line)
            .map_err(|err| format!("failed to read workspace setup policy request: {err}"))?;
        if bytes == 0 {
            break;
        }
        if line.len() > MAX_WORKSPACE_SETUP_POLICY_REQUEST_BYTES {
            let response = WorkspaceSetupPolicyResponse::err(format!(
                "workspace setup policy request exceeded {MAX_WORKSPACE_SETUP_POLICY_REQUEST_BYTES} bytes"
            ));
            serde_json::to_writer(&mut writer, &response)
                .map_err(|err| format!("failed to serialize error response: {err}"))?;
            writeln!(&mut writer).map_err(|err| format!("failed to flush newline: {err}"))?;
            writer
                .flush()
                .map_err(|err| format!("failed to flush stdout: {err}"))?;
            return Err("workspace setup policy request exceeded byte limit".to_string());
        }
        let trimmed = match std::str::from_utf8(&line) {
            Ok(text) => text.trim(),
            Err(err) => {
                let response =
                    WorkspaceSetupPolicyResponse::err(format!("request is not valid UTF-8: {err}"));
                serde_json::to_writer(&mut writer, &response)
                    .map_err(|e| format!("failed to serialize response: {e}"))?;
                writeln!(&mut writer).map_err(|e| format!("failed to write newline: {e}"))?;
                writer
                    .flush()
                    .map_err(|e| format!("failed to flush stdout: {e}"))?;
                continue;
            }
        };
        if trimmed.is_empty() {
            continue;
        }
        let response = match serde_json::from_str::<WorkspaceSetupPolicyRequest>(trimmed) {
            Ok(req) => handle_workspace_setup_policy_request(req),
            Err(err) => WorkspaceSetupPolicyResponse::err(format!(
                "invalid workspace setup policy request: {err}"
            )),
        };
        serde_json::to_writer(&mut writer, &response)
            .map_err(|err| format!("failed to serialize response: {err}"))?;
        writeln!(&mut writer).map_err(|err| format!("failed to write newline: {err}"))?;
        writer
            .flush()
            .map_err(|err| format!("failed to flush stdout: {err}"))?;
    }

    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn bot_worker_skips_setup_terminal_by_default() {
        let decision = evaluate_workspace_setup_policy(&WorkspaceSetupPolicyInput {
            is_bot_worker: true,
            requested_setup: None,
            repo_setup_run_policy: Some("run-by-default".to_string()),
            bot_worker_auto_setup_enabled: None,
            has_setup_script: true,
        });
        assert_eq!(decision.setup_decision, "skip");
        assert!(!decision.run_setup);
        assert!(!decision.create_setup_terminal);
        assert!(!decision.activate_setup_terminal);
        assert!(decision.prefer_agent_chat_focus);
        assert_eq!(decision.reason, "bot_worker_skip_setup_by_default");
    }

    #[test]
    fn bot_worker_opt_in_runs_setup_without_stealing_focus() {
        let decision = evaluate_workspace_setup_policy(&WorkspaceSetupPolicyInput {
            is_bot_worker: true,
            requested_setup: Some("inherit".to_string()),
            repo_setup_run_policy: Some("run-by-default".to_string()),
            bot_worker_auto_setup_enabled: Some(true),
            has_setup_script: true,
        });
        assert_eq!(decision.setup_decision, "run");
        assert!(decision.run_setup);
        assert!(decision.create_setup_terminal);
        assert!(!decision.activate_setup_terminal);
        assert!(decision.prefer_agent_chat_focus);
    }

    #[test]
    fn bot_worker_explicit_run_never_steals_agent_focus() {
        let decision = evaluate_workspace_setup_policy(&WorkspaceSetupPolicyInput {
            is_bot_worker: true,
            requested_setup: Some("run".to_string()),
            repo_setup_run_policy: Some("skip-by-default".to_string()),
            bot_worker_auto_setup_enabled: Some(false),
            has_setup_script: true,
        });
        assert_eq!(decision.setup_decision, "run");
        assert!(decision.run_setup);
        assert!(!decision.activate_setup_terminal);
        assert!(decision.prefer_agent_chat_focus);
    }

    #[test]
    fn posix_shell_resolves_absolute_bash_or_falls_back_to_sh() {
        let resolved = resolve_posix_setup_shell(&PosixSetupShellInput {
            preferred_shell: None,
            candidate_paths: Some(vec!["/nonexistent/bash".to_string(), "/bin/sh".to_string()]),
            verify_on_disk: true,
        });
        assert_eq!(resolved.executable, "/bin/sh");
        assert_eq!(resolved.shell_name, "sh");
        assert_eq!(resolved.login_flag, "-c");
        assert!(resolved.fallback_used);

        let virtual_bash = resolve_posix_setup_shell(&PosixSetupShellInput {
            preferred_shell: None,
            candidate_paths: None,
            verify_on_disk: false,
        });
        assert_eq!(virtual_bash.executable, "/bin/bash");
        assert_eq!(virtual_bash.shell_name, "bash");
        assert_eq!(virtual_bash.login_flag, "-lc");
        assert!(!virtual_bash.fallback_used);
    }

    #[test]
    fn observed_setup_command_never_uses_bare_bash() {
        let built = build_posix_setup_command(&PosixSetupCommandInput {
            runner_script_path: "/tmp/repo/.git/worktrees/w1/tavro/setup-runner.sh".to_string(),
            completion_marker_prefix: Some("__TAVRO_SETUP_DONE_tok123__:".to_string()),
            preferred_shell: None,
            candidate_paths: None,
            verify_on_disk: false,
        });
        assert!(built.runner_command.starts_with("/bin/bash "));
        assert!(built.command.starts_with("/bin/bash -lc "));
        assert!(!built.command.starts_with("bash "));
        assert!(!built.command.contains("'bash "));
        assert!(built.command.contains("__TAVRO_SETUP_DONE_tok123__:"));
    }
}
