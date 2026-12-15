pub mod admission_protocol;
pub mod codex_startup;
pub mod codex_startup_protocol;
pub mod controlled_process;
pub mod crash_attribution;
pub mod daemon_health;
pub mod daemon_lifecycle_protocol;
pub mod daemon_session_snapshot;
pub mod endpoint_ownership;
pub mod host_terminal_ledger;
pub mod output_sink;
pub mod process_growth_breaker;
pub mod process_host_ops;
pub mod process_host_protocol;
pub mod process_scopes;
pub mod process_table;
pub mod process_tree;
pub mod producer_pause;
pub mod protocol;
pub mod pty_scrollback;
pub mod pty_scrollback_protocol;
pub mod spawn_admission;
#[cfg(unix)]
pub mod terminal_daemon;
#[cfg(unix)]
pub mod terminal_daemon_pty;
#[cfg(not(unix))]
pub mod terminal_daemon_stub;
pub mod workspace_setup_policy;

pub use codex_startup::{
    CODEX_OFFICIAL_CLIENT_NAME, CODEX_OFFICIAL_CLIENT_TITLE, CODEX_OFFICIAL_CLIENT_VERSION,
    CodexConfiguredLaunchDefaults, CodexStartupProbeRequest, CodexStartupProbeResult,
    DEFAULT_CONFIG_READ_COLD_START_TIMEOUT_MS, DEFAULT_CONFIG_READ_WARM_TIMEOUT_MS,
    DEFAULT_INITIALIZE_TIMEOUT_MS, DEFAULT_SLOW_WARNING_THRESHOLD_MS, NoiseKind, ParsedConfigRead,
    ProbeStatus, StartupDiagnostic, StartupDiagnosticKind, StartupFailureInput, StartupPhase,
    StartupPlan, StdoutLineClassification, classify_stdout_line, default_initialize_params,
    diagnose_startup_failure, parse_config_read_response, plan_codex_startup,
    redact_diagnostic_text, run_codex_startup_probe,
};
pub use codex_startup_protocol::{
    CodexStartupRequest, CodexStartupResponse, handle_codex_startup_request,
    serve_runtime_codex_startup,
};
pub use workspace_setup_policy::{
    DEFAULT_POSIX_BASH_PATH, DEFAULT_POSIX_SH_PATH, PosixSetupCommandInput,
    PosixSetupCommandResult, PosixSetupShellInput, PosixSetupShellResolution,
    WorkspaceSetupPolicyDecision, WorkspaceSetupPolicyInput, WorkspaceSetupPolicyRequest,
    WorkspaceSetupPolicyResponse, build_posix_setup_command, evaluate_workspace_setup_policy,
    handle_workspace_setup_policy_request, resolve_posix_setup_shell,
    serve_runtime_workspace_setup_policy,
};
pub use controlled_process::{
    ControlledProcessRequest, ControlledProcessResult, ControlledProcessState, run_controlled_process,
};
pub use output_sink::{BoundedOutputSink, OutputCapture};
pub use process_table::{
    DescendantSnapshot, PosixProcessIdentity, ProcessTableRow, collect_descendant_rows,
    has_unambiguous_start_time, parse_linux_proc_stat_session_id, parse_process_table,
};
pub use process_tree::{
    ProbeTreeRequest, ProbeTreeResponse, ReapTreeOutcome, is_posix_process_group_quiet,
    process_group_exists, read_fresh_process_table, reap_process_tree, run_probe_tree_stdio,
};
pub use producer_pause::{
    BackpressureDecision, ClientBacklogSnapshot, DEFAULT_GLOBAL_HIGH_WATER_BYTES,
    DEFAULT_GLOBAL_LOW_WATER_BYTES, DEFAULT_SESSION_HIGH_WATER_BYTES,
    DEFAULT_SESSION_LOW_WATER_BYTES, PRODUCER_PAUSE_FAILSAFE_MS, PauseSource, ProducerAction,
    ProducerPauseTransition, STREAM_BACKPRESSURE_STALL_WATCHDOG_MS, SessionProducerPauseState,
    StreamBackpressureController,
};
pub use protocol::{serve_runtime_probe_tree, serve_runtime_run};
pub use pty_scrollback::{
    DEFAULT_SCROLLBACK_MAX_BYTES, DEFAULT_SCROLLBACK_REPLAY_MAX_BYTES, HARD_MAX_SCROLLBACK_BYTES,
    MAX_SCROLLBACK_STORE_BYTES, PtyScrollbackBuffer, ScrollbackSlice, ScrollbackStats,
    decode_from_first_utf8_boundary, first_utf8_boundary, is_utf8_continuation,
    last_complete_utf8_end, trim_trailing_utf8_bytes,
};
pub use pty_scrollback_protocol::{
    PtyScrollbackRequest, PtyScrollbackResponse, PtyScrollbackService, serve_runtime_pty_scrollback,
};
pub use daemon_health::{
    DEFAULT_DAEMON_PROTOCOL_VERSION, DEFAULT_HEALTH_CHECK_TIMEOUT_MS, DaemonHealth,
    DaemonHealthCheck, DaemonHealthCoverage, ProcessLivenessVerdict, ProcessSignalEvidence,
    TerminalDaemonLivenessReport, check_daemon_health, daemon_socket_dir_is_trusted,
    inspect_daemon_record_process, inspect_process_liveness, inspect_process_signal,
    parse_linux_start_ticks, pty_spawn_health_platform_coverage,
};
pub use daemon_lifecycle_protocol::{
    DaemonLifecycleRequest, DaemonLifecycleResponse, DaemonLifecycleService,
    serve_runtime_daemon_lifecycle,
};
pub use daemon_session_snapshot::{
    CheckpointReadOutcome, CheckpointWriteOutcome, DEFAULT_CHECKPOINT_MAX_BYTES,
    HARD_MAX_CHECKPOINT_BYTES, TerminalCheckpointFile, TerminalModes, decode_log_header,
    encode_log_header, read_checkpoint, validate_checkpoint, write_checkpoint_atomic,
};
pub use endpoint_ownership::{
    DEFAULT_ENDPOINT_PROBE_TIMEOUT_MS, DaemonEndpointOwnershipState, DaemonEndpointPublishOutcome,
    DaemonSocketIdentity, ParsedDaemonPid, PtyProcessCeilingState, SocketProbeOutcome,
    endpoint_is_proven_dead, get_daemon_socket_bind_path, parse_daemon_pid_file,
    probe_socket_connect, publish_daemon_endpoint, read_daemon_endpoint_ownership_state,
    read_daemon_socket_identity, salvage_pid_from_corrupt_daemon_record,
};
#[cfg(unix)]
pub use terminal_daemon::{TerminalDaemonArgs, run_terminal_daemon};
#[cfg(not(unix))]
pub use terminal_daemon_stub::{TerminalDaemonArgs, run_terminal_daemon};
pub use admission_protocol::{
    AdmissionRequest, AdmissionResponse, AdmissionService, serve_runtime_admission,
};
pub use crash_attribution::{
    AutomaticWorkRunMarkerFile, AutomaticWorkRunState, BOOT_TIME_TOLERANCE_MS, BootIdentity,
    GROUP_KILL_COALESCE_MS, MAX_SELF_TREE_KILLS_DETAIL_LENGTH, MAX_TRACKED_SELF_KILLS,
    SELF_TREE_KILL_LOOKAHEAD_MS, SELF_TREE_KILL_LOOKBACK_MS, SelfInitiatedTreeKill,
    SelfInitiatedTreeKillDetails, SelfInitiatedTreeKillLog, SelfInitiatedTreeKillScope,
    TreeKillRecordMeta, automatic_work_marker_path_for, decide_startup_automatic_work_mode,
    is_same_boot, parse_automatic_work_run_marker, read_boot_identity,
    write_automatic_work_marker_atomic,
};
pub use host_terminal_ledger::{
    DEFAULT_MAX_HOST_TERMINALS, HostTerminalLedger, HostTerminalLedgerEntry, HostTerminalShare,
    MAX_ADMITS, MAX_OVERRIDE_TERMINALS, OtherDaemonsShare, STALE_AFTER_MS,
    default_host_terminal_ledger_dir, parse_host_terminal_ledger_entry, resolve_max_host_terminals,
    same_host_terminal_share,
};
pub use process_growth_breaker::{
    MAX_REPORTED_TRIPS, ProcessGrowthLimits, ProcessGrowthSample, ProcessGrowthState,
    ProcessGrowthTrip, ProcessGrowthVerdict, ProcessRow, RisingStreak, SessionRootSpec,
    count_descendants_by_root, evaluate_process_growth, sample_os_process_growth,
};
pub use process_host_ops::{
    LsofDirectoryOutcome, LsofSocketOutcome, LsofSocketStatus, ProcessHostState, PsDialect,
    PtyProcessRow, TerminalProcessRow, WindowsTreeKillOutcome, capture_pty_process_table,
    get_posix_pty_foreground_group, parse_linux_pty_limit, parse_pty_process_rows,
    parse_shell_foreground_rows, probe_lsof_directory, probe_lsof_unix_socket,
    probe_pty_foreground_group, probe_system_pty_limit, read_linux_session_id,
    read_terminal_process_rows, read_terminal_ps, terminate_windows_process_tree,
};
pub use process_host_protocol::{
    ProcessHostRequest, ProcessHostResponse, ProcessHostService, serve_runtime_process_host,
};
pub use process_scopes::{
    LoginSessionWatchDecision, LoginSessionWatchEvent, LoginSessionWatchTiming,
    MIN_PROCESS_CEILING, MacosLoginSessionWatchState, ProcessCeilingParse,
    REQUIRED_CONSECUTIVE_REJECTIONS, cgroup_is_inside_user_manager, cgroup_path_from_proc_line,
    check_scope_unit_ownership, daemon_scope_unit_name, parse_pty_process_ceiling,
    terminal_slice_name,
};
