use clap::{Parser, Subcommand, ValueEnum};
use std::{
    fs::File,
    io::{self, BufReader, Write},
    path::PathBuf,
};
use tavro_usage::{Projection, Provider};
mod base64;
mod github_cli_login;
mod mcp;
mod memory_sources;
mod multiplex;
mod quota_and_catalog;
mod rpc;
mod session_inspector;

#[derive(Parser)]
#[command(
    version,
    about = "Tavro Rust migration runtime (not yet a complete desktop replacement)"
)]
struct Arguments {
    #[command(subcommand)]
    command: Command,
}

#[derive(Subcommand)]
enum Command {
    /// Start GitHub CLI device authorization. Closing stdin cancels the attempt.
    GithubCliLogin {
        #[arg(long)]
        gh_executable: PathBuf,
    },
    /// Read and merge Antigravity SQLite/protobuf usage databases or journal turns.
    AntigravityUsage,
    /// Parse provider quota responses and normalize/merge model catalogs over NDJSON stdio.
    QuotaAndCatalog,
    /// Parse a single Antigravity quota stdout payload.
    AntigravityQuota,
    /// Read one session transcript and return the context breakdown plus per-request rows.
    #[command(name = "usage-session-inspector")]
    UsageSessionInspector,
    /// Select the active Pi transcript branch through a bounded private stream.
    PiHistory,
    /// Validate and stream Codex rollout history segments through a bounded private stream.
    CodexHistory,
    /// Read Hermes SQLite conversation history or check session existence over bounded JSON stdio.
    HermesHistory,
    /// Read and decode OpenCode/ZCode v1 and v2 SQLite transcript signals and pages.
    OpencodeHistory,
    /// Stream and decode Claude JSONL transcript records through a bounded private stream.
    ClaudeHistory,
    /// Stream and decode OMP JSONL transcript records through a bounded private stream.
    OmpHistory,
    /// Stream and decode Grok JSONL transcript records through a bounded private stream.
    GrokHistory,
    /// Stream and decode Antigravity JSONL transcript records through a bounded private stream.
    AntigravityHistory,
    /// Query an existing AI Vault session-search SQLite FTS5 database over bounded JSON lines.
    SessionSearch {
        #[arg(long)]
        database: PathBuf,
        #[arg(long)]
        retention_cutoff_ms: Option<f64>,
    },
    /// Write, compact, and purge an AI Vault session-search SQLite FTS5 index over NDJSON stdio.
    SessionSearchIndex {
        #[arg(long)]
        database: PathBuf,
        #[arg(long)]
        commit_chars: Option<usize>,
    },
    /// Read, verify context epochs, write, and retain agent session journals over NDJSON stdio.
    SessionJournal {
        #[arg(long)]
        database: PathBuf,
    },
    /// Project bounded agent-session-domain.db session rows, unread/status aggregates, and cursors over NDJSON stdio.
    AgentSessionList {
        #[arg(long)]
        database: PathBuf,
    },
    /// Run bounded Quick-Open file path filtering and ranking for an authorized workspace root.
    WorkspaceSearchPaths,
    /// Run bounded workspace file listing with inventory/byte budgets and two-phase ignore priority.
    WorkspaceListFiles,
    /// Run bounded ripgrep JSON full-text search with match clamping and diagnostics.
    WorkspaceSearchText,
    /// List Markdown documents under an authorized workspace root with capacity limits.
    WorkspaceListMarkdown,
    /// Read a regular file from an already authorized descriptor on Unix.
    #[cfg(unix)]
    WorkspaceLocalRead,
    /// Serve workspace catalog and folder-upgrade filesystem operations over NDJSON stdio.
    WorkspaceCatalogOps,
    /// Serve watcher subscription preparation and event batch metadata/rewriting over NDJSON stdio.
    WorkspaceWatcherOps,
    /// Watch workspace roots with bounded native file-watch subscriptions over NDJSON stdio.
    WorkspaceFileWatch,
    /// Serve Git status porcelain parsing, worktree listing, diff stamps, and index-lock wait.
    WorkspaceGit,
    /// Print one JSON Git pipeline snapshot for a worktree.
    WorkspaceGitPipeline {
        #[arg(long)]
        worktree: PathBuf,
        #[arg(long, default_value_t = 8)]
        change_limit: usize,
        #[arg(long, default_value_t = 12)]
        commit_limit: usize,
    },
    /// Serve workspace path authorization, containment, and symlink safety checks over NDJSON stdio.
    WorkspaceFileAuth,
    /// Serve bounded local file I/O, directory classification, and atomic writes over NDJSON stdio.
    WorkspaceFileIo,
    /// Run a controlled subprocess in an isolated process group with bounded output and cancellation.
    RuntimeRun,
    /// Probe or reap a POSIX process tree or parse a process table snapshot.
    RuntimeProbeTree,
    /// Serve bounded PTY scrollback ring buffers and producer-pause flow control over NDJSON stdio.
    RuntimePtyScrollback,
    /// Serve daemon endpoint ownership, health checks, process scopes, and checkpoint recovery over NDJSON stdio.
    RuntimeDaemonLifecycle,
    /// Serve runtime spawn admission, host terminal ledger, process growth breaker, and crash attribution over NDJSON stdio.
    RuntimeAdmission,
    /// Serve local process-host probing, lsof checks, and Windows tree termination over NDJSON stdio.
    RuntimeProcessHost,
    /// Serve Codex app-server startup handshake planning, frame classification, diagnostics, and probe over NDJSON stdio.
    RuntimeCodexStartup,
    /// Serve workspace setup policy decisions and canonical POSIX shell resolution over NDJSON stdio.
    RuntimeWorkspaceSetupPolicy,
    /// Serve tool permissions, plugin containment/policy, and hook normalization over NDJSON stdio.
    ToolsPolicyOps,
    /// Parse execution-host IDs and resolve worktree execution-host ownership over bounded JSON lines.
    RemoteRouting,
    /// Parse OpenSSH config, alias claims, home/ProgramData paths, and SFTP path guards over bounded JSON lines.
    RemoteSshConfig,
    /// Expand SSH config Includes, IdentityFile tokens, verify known_hosts/host-keys, and wrap POSIX commands over bounded JSON lines.
    RemoteSshProtocol,
    /// Run deterministic SSH reconnect ladder, error classification, host sleep-hold, and multiplexer lane scheduler over bounded NDJSON stdio.
    RemoteSshScheduler,
    /// Persistent NDJSON stdio service for remote files, terminal args, frame codec, and daemon recovery
    RemoteSshBridge,
    /// Persistent NDJSON stdio service for mobile/web E2EE v2, pairing offers, relay protocol, and outbound budget
    RemoteMobileBridge,
    /// Parse WSL UNC paths, drive-mount remapping, and /proc/mounts filtering over bounded JSON lines.
    RemoteWslPath,
    /// Validate, clamp, and resolve desktop window bounds across displays over NDJSON stdio.
    DesktopWindowBounds,
    /// Evaluate a bounded batch of desktop window-bounds, menu-tray, and notification-policy startup queries in one process.
    DesktopStartupHandshake,
    /// Evaluate updater release policy, semver comparison, manifest parsing, and SHA-512 verification over NDJSON stdio.
    DesktopUpdaterPolicy,
    /// Evaluate desktop menu rules, accelerator conflicts, and tray badge/attention state over NDJSON stdio.
    DesktopMenuTray,
    /// Evaluate notification delivery, cooldown, quiet hours, focus suppression, and needs_you fast-path over NDJSON stdio.
    DesktopNotificationPolicy,
    /// Parse Windows process identity/CIM rows, command-line recovery health, System32 paths, and DPAPI metadata over NDJSON stdio.
    DesktopWindowsMetadata,
    /// Evaluate browser navigation/external-app/popup/permission/cookie/snapshot policies over NDJSON stdio.
    DesktopBrowserPolicy,
    /// Evaluate browser password origin matching, CSV import, merge planning, save decision, and vault validation over NDJSON stdio.
    DesktopPasswordVault,
    /// Evaluate Code Workbench origin/port/auth/workspace/command/extension manifest policies over NDJSON stdio.
    DesktopCodeWorkbench,
    /// Verify downloaded update artifacts, Linux package recovery, and three-platform install preflight over NDJSON stdio.
    DesktopUpdaterVerify,
    /// Merge Claude file totals or aggregate attributed report events.
    ClaudeRollups {
        #[arg(long)]
        merge: bool,
        #[arg(long, value_enum, default_value = "sessions")]
        projection: ProjectionArg,
        #[arg(long)]
        locale: String,
    },
    /// Parse and project one pinned Claude file range with host ownership and attribution.
    ClaudeProjection {
        #[arg(long)]
        fallback_session_id: String,
        #[arg(long)]
        input_bytes: u64,
        #[arg(long)]
        locale: String,
    },
    /// Decode raw Claude JSONL and merge streamed turn revisions from stdin.
    ClaudeRecords {
        #[arg(long)]
        fallback_session_id: String,
    },
    /// Aggregate normalized usage JSONL without loading the input corpus into memory.
    Usage {
        #[arg(long)]
        input: PathBuf,
        #[arg(long, value_enum)]
        provider: ProviderArg,
        #[arg(long, value_enum, default_value = "sessions")]
        projection: ProjectionArg,
        #[arg(long)]
        now_ms: i64,
        #[arg(long, default_value = "en-US")]
        locale: String,
        /// Accept bounded raw provider batches alongside attributed events on the same pipe.
        #[arg(long)]
        raw_records: bool,
        /// Read an existing OpenCode database in one read-only transaction with host attribution.
        #[arg(long, conflicts_with = "raw_records")]
        opencode_database: Option<PathBuf>,
    },
    /// Serve the local CC-Switch HTTP/SSE protocol bridge data plane on 127.0.0.1.
    #[command(name = "models-ccswitch-bridge")]
    ModelsCcswitchBridge,
    /// Serve a pure Rust persistent terminal daemon over a private Unix domain socket.
    #[cfg(unix)]
    TerminalDaemon {
        #[arg(long)]
        socket: PathBuf,
        #[arg(long)]
        token: PathBuf,
        #[arg(long)]
        pid_record: Option<PathBuf>,
        #[arg(long)]
        launch_nonce: Option<String>,
        #[arg(long)]
        entry_path: Option<String>,
        #[arg(long)]
        app_version: Option<String>,
        #[arg(long)]
        spawner_exec_path: Option<String>,
        #[arg(long)]
        login_session_watch: bool,
        #[arg(long)]
        fresh_daemon_scope: bool,
        #[arg(long)]
        log_file: Option<PathBuf>,
        #[arg(long)]
        ready_stdout: bool,
        #[arg(long)]
        spawn_admission: Option<String>,
    },
    /// Display implemented capabilities and explicit migration limits.
    Capabilities,
    /// Serve the local parent over bounded JSON lines; database selection is explicit.
    Serve {
        #[arg(long)]
        database: PathBuf,
    },
    /// Serve multiplexed line services and streaming usage sessions from one resident process.
    ServeMultiplex {
        #[arg(long, default_value_t = multiplex::DEFAULT_MAX_LINE_BYTES)]
        max_line_bytes: usize,
    },
    /// Expose read-only knowledge and explicitly granted local memory through MCP stdio.
    Mcp {
        #[arg(long)]
        database: PathBuf,
        #[arg(long, requires = "workspace")]
        memory_manifest: Option<PathBuf>,
        #[arg(long, requires = "memory_manifest")]
        workspace: Option<String>,
    },
}

#[derive(Clone, Copy, ValueEnum)]
enum ProviderArg {
    Codex,
    Opencode,
    Muse,
}
#[derive(Clone, Copy, ValueEnum)]
enum ProjectionArg {
    Retained,
    Sessions,
    Daily,
}

fn main() {
    if let Err(error) = run(Arguments::parse()) {
        eprintln!("{error}");
        std::process::exit(1);
    }
}

fn run(arguments: Arguments) -> Result<(), Box<dyn std::error::Error>> {
    match &arguments.command {
        Command::GithubCliLogin { gh_executable } => {
            return Ok(github_cli_login::run(
                gh_executable,
                &mut io::stdout().lock(),
            )?);
        }
        Command::Serve { database } => return rpc::serve(database),
        Command::ServeMultiplex { max_line_bytes } => {
            return Ok(multiplex::serve(
                BufReader::with_capacity(64 * 1024, io::stdin().lock()),
                io::BufWriter::with_capacity(64 * 1024, io::stdout().lock()),
                *max_line_bytes,
            )?);
        }
        Command::Mcp {
            database,
            memory_manifest,
            workspace,
        } => {
            return mcp::serve(database, memory_manifest.as_deref(), workspace.as_deref());
        }
        #[cfg(unix)]
        Command::TerminalDaemon {
            socket,
            token,
            pid_record,
            launch_nonce,
            entry_path,
            app_version,
            spawner_exec_path,
            login_session_watch,
            fresh_daemon_scope,
            log_file,
            ready_stdout,
            spawn_admission,
        } => {
            // Dispatch before acquiring the long-lived stdout lock so the daemon never holds it.
            tavro_runtime::run_terminal_daemon(tavro_runtime::TerminalDaemonArgs {
                socket_path: socket.clone(),
                token_path: token.clone(),
                pid_record: pid_record.clone(),
                launch_nonce: launch_nonce.clone(),
                entry_path: entry_path.clone(),
                app_version: app_version.clone(),
                spawner_exec_path: spawner_exec_path.clone(),
                login_session_watch: *login_session_watch,
                fresh_daemon_scope: *fresh_daemon_scope,
                log_file: log_file.clone(),
                ready_stdout: *ready_stdout,
                spawn_admission: spawn_admission.clone(),
            })
            .map_err(io::Error::other)?;
            return Ok(());
        }
        _ => {}
    }
    let mut stdout = io::BufWriter::with_capacity(64 * 1024, io::stdout().lock());
    match arguments.command {
        Command::ModelsCcswitchBridge => {
            return Ok(tavro_models::serve_ccswitch_bridge()?);
        }
        #[cfg(unix)]
        Command::TerminalDaemon { .. } => {
            unreachable!("terminal daemon returns before stdout acquisition")
        }
        Command::Capabilities => {
            #[cfg_attr(not(unix), allow(unused_mut))]
            let mut implemented: Vec<&str> = vec![
                "usage.aggregate.codex",
                "usage.parse.codex",
                "usage.aggregate.opencode",
                "usage.read.opencode-sqlite",
                "usage.aggregate.muse",
                "usage.parse.muse",
                "usage.parse.claude",
                "usage.project.claude-file",
                "usage.rollups.claude",
                "usage.read.antigravity-sqlite",
                "usage.merge.antigravity-usage",
                "usage.read.antigravity-journal",
                "usage.parse.quota-responses",
                "usage.aggregate.windows",
                "usage.schedule.refresh",
                "models.normalize-catalog",
                "models.ccswitch-bridge",
                "accounts.project.metadata",
                "accounts.project.providers",
                "provider.protocol.normalize-model",
                "provider.protocol.normalize-params",
                "provider.protocol.codec",
                "stream.terminal.evaluate",
                "usage.classify.errors",
                "usage.sanitize.error-summary",
                "history.pi-active-branch",
                "history.codex-local-history",
                "history.hermes-sqlite-history",
                "history.opencode-sqlite",
                "history.claude-transcript",
                "history.omp-transcript",
                "history.grok-transcript",
                "history.antigravity-transcript",
                "search.session-fts5",
                "search.session-index-writer",
                "search.session-index-compaction",
                "history.session-journal-read",
                "history.session-journal-write",
                "session.domain-list",
                "workspace.search-paths",
                "workspace.list-files",
                "workspace.search-text",
                "workspace.list-markdown",
                "workspace.catalog-ops",
                "workspace.watcher-ops",
                "workspace.file-watch",
                "workspace.git-status-porcelain",
                "workspace.git-diff-stamp",
                "workspace.git-index-lock-wait",
                "workspace.git-worktree-list",
                "runtime.controlled-process",
                "runtime.process-tree-probe",
                "runtime.pty-scrollback",
                "runtime.producer-pause",
                "runtime.multiplex",
                "runtime.daemon-lifecycle",
                "runtime.admission",
                "runtime.process-host",
                "runtime.codex-startup",
                "runtime.workspace-setup-policy",
                "tools.policy-ops",
                "tools.manifest-validation",
                "tools.mcp-registry",
                "tools.bot-projection",
                "tools.automation-rules",
                "tools.automation-execution",
                "remote.execution-host-routing",
                "remote.ssh-config",
                "remote.ssh-include-expand",
                "remote.ssh-identity-tokens",
                "remote.ssh-host-keys",
                "remote.ssh-posix-command-wrap",
                "remote.ssh-reconnect-ladder",
                "remote.ssh-reconnect-errors",
                "remote.ssh-host-sleep-hold",
                "remote.ssh-mux-scheduler",
                "remote.ssh-remote-files",
                "remote.ssh-terminal-args",
                "remote.ssh-frame-protocol",
                "remote.ssh-daemon-recovery",
                "remote.mobile-e2ee-v2",
                "remote.mobile-e2ee-auth",
                "remote.mobile-pairing",
                "remote.mobile-relay-protocol",
                "remote.wsl-paths",
                "desktop.window-bounds",
                "desktop.updater-policy",
                "desktop.updater-manifest",
                "desktop.menu-rules",
                "desktop.tray-state",
                "desktop.notification-policy",
                "desktop.windows-metadata",
                "desktop.dpapi-metadata",
                "desktop.browser-navigation",
                "desktop.browser-snapshot",
                "desktop.password-vault",
                "desktop.code-workbench",
                "desktop.updater-verify",
                "desktop.startup-handshake",
                "knowledge.search",
                "knowledge.read",
                "knowledge.save",
                "knowledge.source",
                "knowledge.revision",
                "knowledge.import",
                "mcp.stdio",
                "memory.explicit-text-read",
                #[cfg(unix)]
                "workspace.local-read",
            ];
            #[cfg(unix)]
            {
                let position = implemented
                    .iter()
                    .position(|capability| *capability == "runtime.daemon-lifecycle")
                    .map_or(implemented.len(), |index| index + 1);
                implemented.insert(position, "runtime.terminal-daemon");
            }
            serde_json::to_writer(
                &mut stdout,
                &serde_json::json!({
                    "name": "tavro-rust", "version": env!("CARGO_PKG_VERSION"),
                    "desktopReplacementComplete": false,
                    "implemented": implemented,
                    "limits": ["raw decoding implemented for Codex, Muse, OpenCode, Claude and Antigravity usage only", "desktop host, provider discovery, attribution, pricing, retained event routing and file checkpoints remain TypeScript", "Claude rollup benchmarks cover synthetic in-memory inputs only; full scans and Rust child RSS are unmeasured", "MCP knowledge search covers the recent 60 cards", "external memories require an explicit workspace and text-file allowlist; OpenCode and Antigravity SQLite expose usage only"]
                }),
            )?
        }
        Command::AntigravityQuota => {
            let input: String = serde_json::from_reader(io::stdin().lock())?;
            serde_json::to_writer(&mut stdout, &tavro_usage::parse_antigravity_quota(&input))?;
        }
        Command::UsageSessionInspector => {
            return Ok(session_inspector::serve(io::stdin().lock(), &mut stdout)?);
        }
        Command::AntigravityUsage => {
            return Ok(tavro_usage::serve_antigravity_usage(
                BufReader::with_capacity(64 * 1024, io::stdin().lock()),
                &mut stdout,
            )?);
        }
        Command::QuotaAndCatalog => {
            return Ok(quota_and_catalog::serve(
                BufReader::with_capacity(64 * 1024, io::stdin().lock()),
                &mut stdout,
            )?);
        }
        Command::PiHistory => {
            return Ok(tavro_history::serve_pi_history(
                BufReader::with_capacity(64 * 1024, io::stdin().lock()),
                &mut stdout,
            )?);
        }
        Command::CodexHistory => {
            return Ok(tavro_history::serve_codex_history(
                BufReader::with_capacity(64 * 1024, io::stdin().lock()),
                &mut stdout,
            )?);
        }
        Command::HermesHistory => {
            return Ok(tavro_history::serve_hermes_history(
                BufReader::with_capacity(64 * 1024, io::stdin().lock()),
                &mut stdout,
            )?);
        }
        Command::OpencodeHistory => {
            return Ok(tavro_history::serve_opencode_history(
                BufReader::with_capacity(64 * 1024, io::stdin().lock()),
                &mut stdout,
            )?);
        }
        Command::ClaudeHistory => {
            return Ok(tavro_history::serve_claude_history(
                BufReader::with_capacity(64 * 1024, io::stdin().lock()),
                &mut stdout,
            )?);
        }
        Command::OmpHistory => {
            return Ok(tavro_history::serve_omp_history(
                BufReader::with_capacity(64 * 1024, io::stdin().lock()),
                &mut stdout,
            )?);
        }
        Command::GrokHistory => {
            return Ok(tavro_history::serve_grok_history(
                BufReader::with_capacity(64 * 1024, io::stdin().lock()),
                &mut stdout,
            )?);
        }
        Command::AntigravityHistory => {
            return Ok(tavro_history::serve_antigravity_history(
                BufReader::with_capacity(64 * 1024, io::stdin().lock()),
                &mut stdout,
            )?);
        }
        Command::SessionSearch {
            database,
            retention_cutoff_ms,
        } => {
            return Ok(tavro_history::serve_session_search(
                &database,
                retention_cutoff_ms,
                BufReader::with_capacity(64 * 1024, io::stdin().lock()),
                &mut stdout,
            )?);
        }
        Command::SessionSearchIndex {
            database,
            commit_chars,
        } => {
            return Ok(tavro_history::serve_session_search_index(
                &database,
                commit_chars,
                BufReader::with_capacity(64 * 1024, io::stdin().lock()),
                &mut stdout,
            )?);
        }
        Command::SessionJournal { database } => {
            return Ok(tavro_history::serve_session_journal(
                &database,
                BufReader::with_capacity(64 * 1024, io::stdin().lock()),
                &mut stdout,
            )?);
        }
        Command::AgentSessionList { database } => {
            return Ok(tavro_history::serve_session_list(
                &database,
                BufReader::with_capacity(64 * 1024, io::stdin().lock()),
                &mut stdout,
            )?);
        }
        Command::WorkspaceSearchPaths => {
            return Ok(tavro_workspace::serve_workspace_search_paths(
                BufReader::with_capacity(64 * 1024, io::stdin()),
                &mut stdout,
            )?);
        }
        #[cfg(unix)]
        Command::WorkspaceLocalRead => {
            return Ok(tavro_workspace::local_read::serve_workspace_local_read(
                &mut stdout,
            )?);
        }
        Command::WorkspaceListFiles => {
            return Ok(tavro_workspace::serve_workspace_list_files(
                BufReader::with_capacity(64 * 1024, io::stdin()),
                &mut stdout,
            )?);
        }
        Command::WorkspaceSearchText => {
            return Ok(tavro_workspace::serve_workspace_search_text(
                BufReader::with_capacity(64 * 1024, io::stdin()),
                &mut stdout,
            )?);
        }
        Command::WorkspaceListMarkdown => {
            return Ok(tavro_workspace::serve_workspace_list_markdown(
                BufReader::with_capacity(64 * 1024, io::stdin()),
                &mut stdout,
            )?);
        }
        Command::WorkspaceCatalogOps => {
            return Ok(tavro_workspace::serve_workspace_catalog_ops(
                BufReader::with_capacity(64 * 1024, io::stdin().lock()),
                &mut stdout,
            )?);
        }
        Command::ToolsPolicyOps => {
            return Ok(tavro_tools::serve_tools_policy_ops(
                BufReader::with_capacity(64 * 1024, io::stdin().lock()),
                &mut stdout,
            )?);
        }
        Command::WorkspaceWatcherOps => {
            return Ok(tavro_workspace::serve_workspace_watcher_ops(
                BufReader::with_capacity(64 * 1024, io::stdin().lock()),
                &mut stdout,
            )?);
        }
        Command::WorkspaceFileWatch => {
            return Ok(tavro_workspace::serve_workspace_file_watch(
                BufReader::with_capacity(64 * 1024, io::stdin()),
                &mut stdout,
            )?);
        }
        Command::WorkspaceGit => {
            return Ok(tavro_workspace::serve_workspace_git(
                BufReader::with_capacity(64 * 1024, io::stdin()),
                &mut stdout,
            )?);
        }
        Command::WorkspaceGitPipeline {
            worktree,
            change_limit,
            commit_limit,
        } => {
            let (ok, json) =
                tavro_workspace::render_git_pipeline_json(&worktree, change_limit, commit_limit);
            writeln!(stdout, "{json}")?;
            if !ok {
                return Err("git pipeline snapshot failed".into());
            }
            return Ok(());
        }
        Command::WorkspaceFileAuth => {
            return Ok(tavro_workspace::path_safety::serve_workspace_file_auth(
                BufReader::with_capacity(64 * 1024, io::stdin().lock()),
                &mut stdout,
            )?);
        }
        Command::WorkspaceFileIo => {
            return Ok(tavro_workspace::file_io::serve_workspace_file_io(
                BufReader::with_capacity(64 * 1024, io::stdin().lock()),
                &mut stdout,
            )?);
        }
        Command::RuntimeRun => {
            return Ok(tavro_runtime::serve_runtime_run(
                BufReader::with_capacity(64 * 1024, io::stdin()),
                &mut stdout,
            )?);
        }
        Command::RuntimeProbeTree => {
            return Ok(tavro_runtime::serve_runtime_probe_tree(
                BufReader::with_capacity(64 * 1024, io::stdin()),
                &mut stdout,
            )?);
        }
        Command::RuntimePtyScrollback => {
            return Ok(tavro_runtime::serve_runtime_pty_scrollback(
                BufReader::with_capacity(64 * 1024, io::stdin().lock()),
                &mut stdout,
            )?);
        }
        Command::RuntimeDaemonLifecycle => {
            return Ok(tavro_runtime::serve_runtime_daemon_lifecycle(
                BufReader::with_capacity(64 * 1024, io::stdin().lock()),
                &mut stdout,
            )?);
        }
        Command::RuntimeCodexStartup => {
            return Ok(tavro_runtime::serve_runtime_codex_startup(
                BufReader::with_capacity(64 * 1024, io::stdin().lock()),
                &mut stdout,
            )?);
        }
        Command::RuntimeWorkspaceSetupPolicy => {
            tavro_runtime::serve_runtime_workspace_setup_policy().map_err(io::Error::other)?;
            return Ok(());
        }
        Command::RuntimeAdmission => {
            return Ok(tavro_runtime::serve_runtime_admission(
                BufReader::with_capacity(64 * 1024, io::stdin().lock()),
                &mut stdout,
            )?);
        }
        Command::RuntimeProcessHost => {
            return Ok(tavro_runtime::serve_runtime_process_host(
                BufReader::with_capacity(64 * 1024, io::stdin().lock()),
                &mut stdout,
            )?);
        }
        Command::RemoteRouting => {
            return tavro_remote::serve_remote_routing(
                BufReader::with_capacity(64 * 1024, io::stdin().lock()),
                &mut stdout,
            );
        }
        Command::RemoteSshConfig => {
            return tavro_remote::serve_remote_ssh_config(
                BufReader::with_capacity(64 * 1024, io::stdin().lock()),
                &mut stdout,
            );
        }
        Command::RemoteSshProtocol => {
            return tavro_remote::serve_remote_ssh_protocol(
                BufReader::with_capacity(64 * 1024, io::stdin().lock()),
                &mut stdout,
            );
        }
        Command::RemoteSshScheduler => {
            return tavro_remote::serve_remote_ssh_scheduler(
                BufReader::with_capacity(64 * 1024, io::stdin().lock()),
                &mut stdout,
            );
        }
        Command::RemoteSshBridge => {
            return tavro_remote::serve_remote_ssh_bridge(
                BufReader::with_capacity(64 * 1024, io::stdin().lock()),
                &mut stdout,
            );
        }
        Command::RemoteMobileBridge => {
            return tavro_remote::serve_remote_mobile_bridge(
                BufReader::with_capacity(64 * 1024, io::stdin().lock()),
                &mut stdout,
            );
        }
        Command::DesktopWindowBounds => {
            return Ok(tavro_desktop::serve_window_bounds(
                BufReader::with_capacity(64 * 1024, io::stdin().lock()),
                &mut stdout,
            )?);
        }
        Command::DesktopStartupHandshake => {
            return Ok(tavro_desktop::serve_startup_handshake(
                BufReader::with_capacity(64 * 1024, io::stdin().lock()),
                &mut stdout,
            )?);
        }
        Command::DesktopUpdaterPolicy => {
            return Ok(tavro_desktop::serve_updater_policy(
                BufReader::with_capacity(64 * 1024, io::stdin().lock()),
                &mut stdout,
            )?);
        }
        Command::DesktopMenuTray => {
            return Ok(tavro_desktop::serve_menu_tray(
                BufReader::with_capacity(64 * 1024, io::stdin().lock()),
                &mut stdout,
            )?);
        }
        Command::DesktopNotificationPolicy => {
            return Ok(tavro_desktop::serve_notification_policy(
                BufReader::with_capacity(64 * 1024, io::stdin().lock()),
                &mut stdout,
            )?);
        }
        Command::DesktopWindowsMetadata => {
            return Ok(tavro_desktop::serve_windows_metadata(
                BufReader::with_capacity(64 * 1024, io::stdin().lock()),
                &mut stdout,
            )?);
        }
        Command::DesktopBrowserPolicy => {
            return Ok(tavro_desktop::serve_browser_policy(
                BufReader::with_capacity(64 * 1024, io::stdin().lock()),
                &mut stdout,
            )?);
        }
        Command::DesktopPasswordVault => {
            return Ok(tavro_desktop::serve_password_vault(
                BufReader::with_capacity(64 * 1024, io::stdin().lock()),
                &mut stdout,
            )?);
        }
        Command::DesktopCodeWorkbench => {
            return Ok(tavro_desktop::serve_code_workbench(
                BufReader::with_capacity(64 * 1024, io::stdin().lock()),
                &mut stdout,
            )?);
        }
        Command::DesktopUpdaterVerify => {
            return Ok(tavro_desktop::serve_updater_verify(
                BufReader::with_capacity(64 * 1024, io::stdin().lock()),
                &mut stdout,
            )?);
        }
        Command::RemoteWslPath => {
            return tavro_remote::serve_remote_wsl_path(
                BufReader::with_capacity(64 * 1024, io::stdin().lock()),
                &mut stdout,
            );
        }
        Command::ClaudeRecords {
            fallback_session_id,
        } => {
            let records = tavro_usage::parse_claude_records(
                BufReader::with_capacity(64 * 1024, io::stdin().lock()),
                &fallback_session_id,
            )?;
            serde_json::to_writer(&mut stdout, &records)?;
        }
        Command::ClaudeRollups {
            merge,
            projection,
            locale,
        } => {
            let projection = match projection {
                ProjectionArg::Retained => Projection::Retained,
                ProjectionArg::Sessions => Projection::Sessions,
                ProjectionArg::Daily => Projection::Daily,
            };
            let result = tavro_usage::aggregate_claude_input(
                BufReader::with_capacity(64 * 1024, io::stdin().lock()),
                projection,
                merge,
                &locale,
            )?;
            result.write(&mut stdout)?;
        }
        Command::ClaudeProjection {
            fallback_session_id,
            input_bytes,
            locale,
        } => {
            let projection = tavro_usage::project_claude_input(
                BufReader::with_capacity(64 * 1024, io::stdin().lock()),
                &mut stdout,
                input_bytes,
                &fallback_session_id,
                &locale,
            )?;
            serde_json::to_writer(&mut stdout, &projection)?;
        }
        Command::Usage {
            input,
            provider,
            projection,
            now_ms,
            locale,
            raw_records,
            opencode_database,
        } => {
            let provider = match provider {
                ProviderArg::Codex => Provider::Codex,
                ProviderArg::Opencode => Provider::Opencode,
                ProviderArg::Muse => Provider::Muse,
            };
            let projection = match projection {
                ProjectionArg::Retained => Projection::Retained,
                ProjectionArg::Sessions => Projection::Sessions,
                ProjectionArg::Daily => Projection::Daily,
            };
            let aggregated = if let Some(database) = opencode_database {
                if !matches!(provider, Provider::Opencode)
                    || projection != Projection::Retained
                    || input.as_os_str() != "-"
                {
                    return Err("--opencode-database requires --provider opencode --projection retained --input -".into());
                }
                tavro_usage::aggregate_opencode_database(
                    &database,
                    BufReader::with_capacity(64 * 1024, io::stdin().lock()),
                    &mut stdout,
                    now_ms,
                    &locale,
                )?
            } else if raw_records {
                if !matches!(provider, Provider::Codex | Provider::Muse) || input.as_os_str() != "-"
                {
                    return Err("--raw-records requires --provider codex|muse --input -".into());
                }
                tavro_usage::aggregate_raw_records(
                    BufReader::with_capacity(64 * 1024, io::stdin().lock()),
                    &mut stdout,
                    provider,
                    projection,
                    now_ms,
                    &locale,
                )?
            } else if input.as_os_str() == "-" {
                let events = tavro_usage::read_events(BufReader::with_capacity(
                    64 * 1024,
                    io::stdin().lock(),
                ));
                tavro_usage::aggregate(events, provider, projection, now_ms, &locale)?
            } else {
                let events = tavro_usage::read_events(BufReader::with_capacity(
                    64 * 1024,
                    File::open(input)?,
                ));
                tavro_usage::aggregate(events, provider, projection, now_ms, &locale)?
            };
            serde_json::to_writer(&mut stdout, &aggregated)?
        }
        Command::Serve { .. }
        | Command::ServeMultiplex { .. }
        | Command::Mcp { .. }
        | Command::GithubCliLogin { .. } => {
            unreachable!("services are handled before output serialization")
        }
    };
    writeln!(stdout)?;
    stdout.flush()?;
    Ok(())
}
