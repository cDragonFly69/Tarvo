pub mod controlled_process;
pub mod daemon_health;
pub mod daemon_lifecycle_protocol;
pub mod daemon_session_snapshot;
pub mod endpoint_ownership;
pub mod output_sink;
pub mod process_scopes;
pub mod process_table;
pub mod process_tree;
pub mod producer_pause;
pub mod protocol;
pub mod pty_scrollback;
pub mod pty_scrollback_protocol;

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
pub use process_scopes::{
    LoginSessionWatchDecision, LoginSessionWatchEvent, LoginSessionWatchTiming,
    MIN_PROCESS_CEILING, MacosLoginSessionWatchState, ProcessCeilingParse,
    REQUIRED_CONSECUTIVE_REJECTIONS, cgroup_is_inside_user_manager, cgroup_path_from_proc_line,
    check_scope_unit_ownership, daemon_scope_unit_name, parse_pty_process_ceiling,
    terminal_slice_name,
};
