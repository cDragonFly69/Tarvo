use crate::endpoint_ownership::{
    DaemonEndpointOwnershipState, DaemonEndpointPublishOutcome, DaemonSocketIdentity,
    get_daemon_socket_bind_path, publish_daemon_endpoint, read_daemon_endpoint_ownership_state,
};
use crate::pty_scrollback::{DEFAULT_SCROLLBACK_MAX_BYTES, PtyScrollbackBuffer, ScrollbackSlice};
use crate::terminal_daemon_pty::{
    ProcessExit, PtySpawnSpec, PtyWriteError, SpawnedPty, decode_utf8_incremental, map_signal_name,
    normalize_size, resize_pty, resolve_executable, signal_process_group,
    signal_process_group_only, spawn_pty, spawn_pty_health_probe, try_reap_child, write_pty_all,
};
use chrono::{SecondsFormat, Utc};
use serde_json::{Map, Value, json};
use std::collections::{BTreeMap, HashMap, HashSet, VecDeque};
use std::fs::{self, File, OpenOptions};
use std::io::{self, BufRead, BufReader, Read, Write};
use std::os::unix::fs::{MetadataExt, OpenOptionsExt, PermissionsExt};
use std::os::unix::io::{AsRawFd, FromRawFd, OwnedFd};
use std::os::unix::net::{UnixListener, UnixStream};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU32, AtomicU64, AtomicUsize, Ordering};
use std::sync::{Arc, Condvar, Mutex, MutexGuard, RwLock, RwLockReadGuard, RwLockWriteGuard};
use std::thread::JoinHandle;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

pub const TERMINAL_DAEMON_PROTOCOL_VERSION: u32 = 63;
const DAEMON_EXIT_ENDPOINT_OCCUPIED: i32 = 20;
const MAX_LINE_BYTES: usize = 16 * 1024 * 1024;
const MAX_CONNECTIONS: usize = 128;
const MAX_SESSIONS: usize = 128;
const MAX_CLIENT_OUTBOX_BYTES: usize = 2 * 1024 * 1024;
const MAX_PENDING_OUTPUT_BYTES: usize = 2 * 1024 * 1024;
const CLIENT_OUTBOX_HIGH_WATER_BYTES: usize = 1024 * 1024;
const CLIENT_OUTBOX_LOW_WATER_BYTES: usize = 256 * 1024;
const PRODUCER_STALL_WATCHDOG: Duration = Duration::from_secs(3);
const PTY_WRITE_TIMEOUT: Duration = Duration::from_secs(2);
const MAX_SEED_TRANSFER_BYTES: usize = 16 * 1024 * 1024;
const MAX_SEED_CHUNKS: usize = 4096;
const MAX_SEED_TRANSFERS: usize = 64;
const MAX_SESSION_ID_BYTES: usize = 2048;
const DEFAULT_MAX_TERMINALS: u64 = 4096;
const READER_POLL_MS: i32 = 100;

static PROCESS_SHUTDOWN_SIGNAL: AtomicBool = AtomicBool::new(false);
static RANDOM_COUNTER: AtomicU64 = AtomicU64::new(1);

#[derive(Debug, Clone)]
pub struct TerminalDaemonArgs {
    pub socket_path: PathBuf,
    pub token_path: PathBuf,
    pub pid_record: Option<PathBuf>,
    pub launch_nonce: Option<String>,
    pub entry_path: Option<String>,
    pub app_version: Option<String>,
    pub spawner_exec_path: Option<String>,
    pub login_session_watch: bool,
    pub fresh_daemon_scope: bool,
    pub log_file: Option<PathBuf>,
    pub ready_stdout: bool,
    pub spawn_admission: Option<String>,
}

#[derive(Debug)]
struct DaemonLog {
    pid: u32,
    file: Mutex<Option<File>>,
}

impl DaemonLog {
    fn open(pid: u32, path: Option<&Path>) -> Self {
        let file = path.and_then(|log_path| {
            if let Some(parent) = log_path.parent() {
                let _ = fs::create_dir_all(parent);
            }
            OpenOptions::new()
                .create(true)
                .append(true)
                .open(log_path)
                .ok()
        });
        Self {
            pid,
            file: Mutex::new(file),
        }
    }

    fn log(&self, event: &str, details: Value) {
        let mut record = Map::new();
        record.insert("src".to_string(), Value::String("daemon".to_string()));
        record.insert(
            "ts".to_string(),
            Value::String(Utc::now().to_rfc3339_opts(SecondsFormat::Millis, true)),
        );
        record.insert("pid".to_string(), Value::from(self.pid));
        record.insert("event".to_string(), Value::String(event.to_string()));
        if let Value::Object(details) = details {
            for (key, value) in details {
                record.insert(key, value);
            }
        }
        let Ok(mut line) = serde_json::to_string(&Value::Object(record)).map(|s| s.into_bytes())
        else {
            return;
        };
        line.push(b'\n');
        let mut guard = lock_or_recover(&self.file);
        if let Some(file) = guard.as_mut() {
            let _ = file.write_all(&line);
        }
    }

    fn close(&self) {
        let mut guard = lock_or_recover(&self.file);
        if let Some(file) = guard.as_mut() {
            let _ = file.flush();
        }
        *guard = None;
    }
}

fn lock_or_recover<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    match mutex.lock() {
        Ok(guard) => guard,
        Err(poisoned) => poisoned.into_inner(),
    }
}

fn rw_read_or_recover<T>(lock: &RwLock<T>) -> RwLockReadGuard<'_, T> {
    match lock.read() {
        Ok(guard) => guard,
        Err(poisoned) => poisoned.into_inner(),
    }
}

fn rw_write_or_recover<T>(lock: &RwLock<T>) -> RwLockWriteGuard<'_, T> {
    match lock.write() {
        Ok(guard) => guard,
        Err(poisoned) => poisoned.into_inner(),
    }
}

fn condvar_wait<'a, T>(condvar: &Condvar, guard: MutexGuard<'a, T>) -> MutexGuard<'a, T> {
    match condvar.wait(guard) {
        Ok(guard) => guard,
        Err(poisoned) => poisoned.into_inner(),
    }
}

fn condvar_wait_timeout<'a, T>(
    condvar: &Condvar,
    guard: MutexGuard<'a, T>,
    timeout: Duration,
) -> (MutexGuard<'a, T>, bool) {
    match condvar.wait_timeout(guard, timeout) {
        Ok((guard, result)) => (guard, result.timed_out()),
        Err(poisoned) => (poisoned.into_inner().0, false),
    }
}

fn random_bytes_16() -> [u8; 16] {
    let mut buffer = [0u8; 16];
    if let Ok(mut file) = File::open("/dev/urandom")
        && file.read_exact(&mut buffer).is_ok()
    {
        return buffer;
    }
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|duration| duration.as_nanos() as u64)
        .unwrap_or(0);
    let counter = RANDOM_COUNTER.fetch_add(1, Ordering::Relaxed);
    let pid = u64::from(std::process::id());
    let a = nanos ^ counter.wrapping_mul(0x9E37_79B9_7F4A_7C15) ^ pid;
    let b = a.rotate_left(29) ^ 0xA5A5_5A5A_1234_5678;
    buffer[..8].copy_from_slice(&a.to_le_bytes());
    buffer[8..].copy_from_slice(&b.to_le_bytes());
    buffer
}

fn random_uuid_v4() -> String {
    let mut bytes = random_bytes_16();
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    format!(
        "{:02x}{:02x}{:02x}{:02x}-{:02x}{:02x}-{:02x}{:02x}-{:02x}{:02x}-{:02x}{:02x}{:02x}{:02x}{:02x}{:02x}",
        bytes[0],
        bytes[1],
        bytes[2],
        bytes[3],
        bytes[4],
        bytes[5],
        bytes[6],
        bytes[7],
        bytes[8],
        bytes[9],
        bytes[10],
        bytes[11],
        bytes[12],
        bytes[13],
        bytes[14],
        bytes[15]
    )
}

fn now_ms() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|duration| duration.as_millis() as i64)
        .unwrap_or(0)
}

fn constant_time_eq(left: &[u8], right: &[u8]) -> bool {
    if left.len() != right.len() {
        return false;
    }
    let mut diff = 0u8;
    for (a, b) in left.iter().zip(right.iter()) {
        diff |= a ^ b;
    }
    diff == 0
}

fn read_linux_identity() -> (Option<String>, Option<String>) {
    #[cfg(target_os = "linux")]
    {
        let ticks = fs::read_to_string("/proc/self/stat").ok().and_then(|line| {
            let rparen = line.rfind(')')?;
            let rest = line.get(rparen + 1..)?.trim_start();
            rest.split_whitespace().nth(19).map(str::to_string)
        });
        let boot_id = fs::read_to_string("/proc/sys/kernel/random/boot_id")
            .ok()
            .map(|value| value.trim().to_string())
            .filter(|value| !value.is_empty());
        (ticks, boot_id)
    }
    #[cfg(not(target_os = "linux"))]
    {
        (None, None)
    }
}

fn yaml_escape_path(path: &Path) -> String {
    path.to_string_lossy().into_owned()
}

fn pid_record_json(
    pid: u32,
    started_at_ms: i64,
    args: &TerminalDaemonArgs,
    launch_nonce: &str,
) -> Value {
    let mut record = Map::new();
    record.insert("pid".to_string(), Value::from(pid));
    record.insert("startedAtMs".to_string(), Value::from(started_at_ms));
    record.insert(
        "launchNonce".to_string(),
        Value::String(launch_nonce.to_string()),
    );
    if let Some(entry_path) = args.entry_path.as_deref().filter(|s| !s.is_empty()) {
        record.insert(
            "entryPath".to_string(),
            Value::String(entry_path.to_string()),
        );
    }
    if let Some(app_version) = args.app_version.as_deref().filter(|s| !s.is_empty()) {
        record.insert(
            "appVersion".to_string(),
            Value::String(app_version.to_string()),
        );
    }
    if let Some(spawner_exec_path) = args.spawner_exec_path.as_deref().filter(|s| !s.is_empty()) {
        record.insert(
            "spawnerExecPath".to_string(),
            Value::String(spawner_exec_path.to_string()),
        );
    }
    let (ticks, boot_id) = read_linux_identity();
    if let (Some(ticks), Some(boot_id)) = (ticks, boot_id) {
        record.insert("linuxStartTicks".to_string(), Value::String(ticks));
        record.insert("bootId".to_string(), Value::String(boot_id));
    }
    Value::Object(record)
}

fn ensure_private_parent(
    path: &Path,
    label: &str,
    create_if_missing: bool,
) -> Result<PathBuf, String> {
    let Some(parent) = path.parent() else {
        return Err(format!("{label} path has no parent directory"));
    };
    if !parent.exists() {
        if !create_if_missing {
            return Err(format!(
                "{label} parent directory {} is missing",
                parent.display()
            ));
        }
        fs::create_dir_all(parent)
            .map_err(|err| format!("Cannot create {label} directory: {err}"))?;
        let _ = fs::set_permissions(parent, fs::Permissions::from_mode(0o700));
    }
    let meta = fs::symlink_metadata(parent)
        .map_err(|err| format!("Cannot inspect {label} directory: {err}"))?;
    if !meta.file_type().is_dir() {
        return Err(format!("{} is not a directory", parent.display()));
    }
    // SAFETY: geteuid has no preconditions.
    let uid = unsafe { libc::geteuid() };
    if meta.uid() != uid {
        return Err(format!(
            "{} is not owned by the current user",
            parent.display()
        ));
    }
    if (meta.mode() & 0o022) != 0 {
        return Err(format!("{} is not a private directory", parent.display()));
    }
    Ok(parent.to_path_buf())
}

fn ensure_private_endpoint_parent(socket_path: &Path) -> Result<(), String> {
    ensure_private_parent(socket_path, "daemon socket", true)?;
    if let Ok(entry) = fs::symlink_metadata(socket_path)
        && entry.file_type().is_symlink()
    {
        return Err(format!(
            "Daemon endpoint path {} is a symbolic link",
            socket_path.display()
        ));
    }
    Ok(())
}

fn reject_symlink_target(path: &Path, label: &str) -> Result<(), String> {
    if let Ok(entry) = fs::symlink_metadata(path)
        && entry.file_type().is_symlink()
    {
        return Err(format!("{label} {} is a symbolic link", path.display()));
    }
    Ok(())
}

fn atomic_write_private_file(path: &Path, contents: &str, label: &str) -> Result<(), String> {
    let parent = ensure_private_parent(path, label, true)?;
    reject_symlink_target(path, label)?;
    let file_name = path
        .file_name()
        .and_then(|value| value.to_str())
        .filter(|value| !value.is_empty())
        .ok_or_else(|| format!("{label} path has no file name"))?;
    let temp_path = parent.join(format!(
        ".{file_name}.tmp-{}-{}",
        std::process::id(),
        random_uuid_v4()
    ));
    let write_result = (|| -> Result<(), String> {
        let mut options = OpenOptions::new();
        options
            .write(true)
            .create_new(true)
            .mode(0o600)
            .custom_flags(libc::O_NOFOLLOW);
        let mut file = options
            .open(&temp_path)
            .map_err(|err| format!("Cannot create temporary {label}: {err}"))?;
        file.set_permissions(fs::Permissions::from_mode(0o600))
            .map_err(|err| format!("Cannot chmod temporary {label}: {err}"))?;
        file.write_all(contents.as_bytes())
            .map_err(|err| format!("Cannot write temporary {label}: {err}"))?;
        file.flush()
            .map_err(|err| format!("Cannot flush temporary {label}: {err}"))?;
        fs::rename(&temp_path, path)
            .map_err(|err| format!("Cannot atomically publish {label}: {err}"))?;
        Ok(())
    })();
    if write_result.is_err() {
        let _ = fs::remove_file(&temp_path);
    }
    write_result
}

fn publish_pid_record(path: &Path, record: &Value) -> Result<(), String> {
    let contents = serde_json::to_string(record)
        .map_err(|err| format!("Cannot serialize PID record: {err}"))?;
    atomic_write_private_file(path, &contents, "PID record")
}

fn unlink_owned_token(token_path: &Path, owned_token: &str) {
    let Ok(contents) = fs::read_to_string(token_path) else {
        return;
    };
    if contents.trim() == owned_token {
        let _ = fs::remove_file(token_path);
    }
}

fn unlink_owned_pid_record(pid_path: &Path, pid: u32, launch_nonce: &str) {
    let Ok(contents) = fs::read_to_string(pid_path) else {
        return;
    };
    let Ok(parsed) = serde_json::from_str::<Value>(&contents) else {
        return;
    };
    if parsed.get("pid").and_then(Value::as_u64) == Some(u64::from(pid))
        && parsed.get("launchNonce").and_then(Value::as_str) == Some(launch_nonce)
    {
        let _ = fs::remove_file(pid_path);
    }
}

fn unlink_owned_socket(socket_path: &Path, identity: Option<DaemonSocketIdentity>) {
    if read_daemon_endpoint_ownership_state(socket_path, identity)
        == DaemonEndpointOwnershipState::Owned
    {
        let _ = fs::remove_file(socket_path);
    }
}

extern "C" fn handle_shutdown_signal(_signal: libc::c_int) {
    PROCESS_SHUTDOWN_SIGNAL.store(true, Ordering::SeqCst);
}

fn install_signal_handlers() {
    // SAFETY: signal dispositions are process-global; handlers only store an atomic flag.
    unsafe {
        libc::signal(libc::SIGPIPE, libc::SIG_IGN);
        libc::signal(
            libc::SIGTERM,
            handle_shutdown_signal as *const () as usize as libc::sighandler_t,
        );
        libc::signal(
            libc::SIGINT,
            handle_shutdown_signal as *const () as usize as libc::sighandler_t,
        );
        libc::signal(
            libc::SIGHUP,
            handle_shutdown_signal as *const () as usize as libc::sighandler_t,
        );
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Role {
    Control,
    Stream,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Framing {
    Ndjson,
    BinaryV1,
}

#[derive(Debug)]
struct OutboxState {
    queue: VecDeque<Vec<u8>>,
    queued_bytes: usize,
    closed: bool,
    overflowed: bool,
}

#[derive(Debug)]
struct Outbox {
    state: Mutex<OutboxState>,
    condvar: Condvar,
}

impl Outbox {
    fn new() -> Self {
        Self {
            state: Mutex::new(OutboxState {
                queue: VecDeque::new(),
                queued_bytes: 0,
                closed: false,
                overflowed: false,
            }),
            condvar: Condvar::new(),
        }
    }

    fn push(&self, frame: Vec<u8>) -> bool {
        let mut state = lock_or_recover(&self.state);
        if state.closed {
            return false;
        }
        if state.queued_bytes.saturating_add(frame.len()) > MAX_CLIENT_OUTBOX_BYTES {
            state.overflowed = true;
            state.closed = true;
            state.queue.clear();
            state.queued_bytes = 0;
            self.condvar.notify_all();
            return false;
        }
        state.queued_bytes += frame.len();
        state.queue.push_back(frame);
        self.condvar.notify_one();
        true
    }

    fn close(&self) {
        let mut state = lock_or_recover(&self.state);
        state.closed = true;
        self.condvar.notify_all();
    }

    fn terminate(&self) {
        let mut state = lock_or_recover(&self.state);
        state.closed = true;
        state.overflowed = true;
        state.queue.clear();
        state.queued_bytes = 0;
        self.condvar.notify_all();
    }

    fn queued_bytes(&self) -> usize {
        lock_or_recover(&self.state).queued_bytes
    }

    fn wait_progress(&self, timeout: Duration) {
        let state = lock_or_recover(&self.state);
        let _ = condvar_wait_timeout(&self.condvar, state, timeout);
    }

    fn wait_drained(&self, timeout: Duration) -> bool {
        let deadline = Instant::now() + timeout;
        let mut state = lock_or_recover(&self.state);
        while !state.queue.is_empty() {
            let remaining = deadline.saturating_duration_since(Instant::now());
            if remaining.is_zero() {
                return false;
            }
            let (guard, _) = condvar_wait_timeout(&self.condvar, state, remaining);
            state = guard;
        }
        true
    }
}

#[derive(Debug)]
struct Connection {
    id: u64,
    client_id: String,
    role: Role,
    framing: Framing,
    outbox: Arc<Outbox>,
    shutdown_handle: UnixStream,
    closed: AtomicBool,
}

fn terminate_connection(connection: &Connection) {
    connection.closed.store(true, Ordering::SeqCst);
    connection.outbox.terminate();
    let _ = connection
        .shutdown_handle
        .shutdown(std::net::Shutdown::Both);
}

fn writer_loop(mut stream: UnixStream, outbox: Arc<Outbox>) {
    loop {
        let frame = {
            let mut state = lock_or_recover(&outbox.state);
            loop {
                if let Some(frame) = state.queue.pop_front() {
                    state.queued_bytes = state.queued_bytes.saturating_sub(frame.len());
                    outbox.condvar.notify_all();
                    break Some(frame);
                }
                if state.closed {
                    if state.overflowed {
                        let _ = stream.shutdown(std::net::Shutdown::Both);
                    }
                    return;
                }
                state = condvar_wait(&outbox.condvar, state);
            }
        };
        if let Some(frame) = frame
            && stream.write_all(&frame).is_err()
        {
            let mut state = lock_or_recover(&outbox.state);
            state.closed = true;
            state.overflowed = true;
            state.queue.clear();
            state.queued_bytes = 0;
            outbox.condvar.notify_all();
            let _ = stream.shutdown(std::net::Shutdown::Both);
            return;
        }
    }
}

#[derive(Debug)]
struct ClientPair {
    control: Option<Arc<Connection>>,
    stream: Option<Arc<Connection>>,
}

impl ClientPair {
    fn is_complete(&self) -> bool {
        self.control.is_some() && self.stream.is_some()
    }
}

#[derive(Debug)]
struct SeedTransfer {
    owner_client_id: String,
    chunks: BTreeMap<u32, String>,
    total_bytes: usize,
    code_units: u64,
    chunk_count: u32,
    finished: bool,
}

#[derive(Debug)]
enum PendingRecord {
    Output(String),
    Resize(u32, u32),
    Clear,
}

impl PendingRecord {
    fn to_json(&self) -> Value {
        match self {
            PendingRecord::Output(data) => json!({ "kind": "output", "data": data }),
            PendingRecord::Resize(cols, rows) => {
                json!({ "kind": "resize", "cols": cols, "rows": rows })
            }
            PendingRecord::Clear => json!({ "kind": "clear" }),
        }
    }
}

#[derive(Debug)]
struct PendingOutput {
    records: Vec<PendingRecord>,
    bytes: usize,
    overflowed: bool,
    seq: u64,
}

impl PendingOutput {
    fn new() -> Self {
        Self {
            records: Vec::new(),
            bytes: 0,
            overflowed: false,
            seq: 0,
        }
    }

    fn push(&mut self, record: PendingRecord) {
        if self.overflowed {
            return;
        }
        let size = match &record {
            PendingRecord::Output(data) => data.len(),
            PendingRecord::Resize(_, _) | PendingRecord::Clear => 8,
        };
        if self.bytes.saturating_add(size) > MAX_PENDING_OUTPUT_BYTES {
            self.records.clear();
            self.bytes = 0;
            self.overflowed = true;
            return;
        }
        if let PendingRecord::Output(data) = record {
            match self.records.last_mut() {
                Some(PendingRecord::Output(last)) if last.len() < 64 * 1024 => {
                    last.push_str(&data);
                    self.bytes += data.len();
                    return;
                }
                _ => {
                    self.records.push(PendingRecord::Output(data));
                    self.bytes += size;
                    return;
                }
            }
        }
        self.records.push(record);
        self.bytes += size;
    }
}

#[derive(Debug)]
struct Session {
    id: String,
    incarnation_id: String,
    pid: i32,
    master_fd: RwLock<Option<OwnedFd>>,
    process_lock: Mutex<()>,
    root_reaped: AtomicBool,
    reader_handle: Mutex<Option<JoinHandle<()>>>,
    cols: AtomicU32,
    rows: AtomicU32,
    cwd: Mutex<Option<String>>,
    created_at_ms: i64,
    scrollback: Mutex<PtyScrollbackBuffer>,
    attachments: Mutex<HashSet<String>>,
    alive: AtomicBool,
    exited: Mutex<bool>,
    exit_condvar: Condvar,
    paused: Mutex<bool>,
    pause_condvar: Condvar,
    reader_stop: AtomicBool,
    termination_requested: AtomicBool,
    input_closed: AtomicBool,
    output_seq: AtomicU64,
    decoder_pending: Mutex<Vec<u8>>,
    pending_output: Mutex<PendingOutput>,
    launch_agent: Option<String>,
    launch_note: Mutex<Option<Value>>,
    pane_key: Option<String>,
    shell_state: String,
    terminal_handle: Option<String>,
}

impl Session {
    fn wait_for_exit(&self, timeout: Duration) -> bool {
        let deadline = Instant::now() + timeout;
        let mut exited = lock_or_recover(&self.exited);
        while !*exited {
            let remaining = deadline.saturating_duration_since(Instant::now());
            if remaining.is_zero() {
                return false;
            }
            let (guard, _) = condvar_wait_timeout(&self.exit_condvar, exited, remaining);
            exited = guard;
        }
        true
    }

    fn set_paused(&self, paused: bool) {
        let mut state = lock_or_recover(&self.paused);
        *state = paused;
        self.pause_condvar.notify_all();
    }
}

fn signal_session_process(session: &Session, signal: i32) -> bool {
    let _guard = lock_or_recover(&session.process_lock);
    if session.root_reaped.load(Ordering::SeqCst) {
        return false;
    }
    signal_process_group(session.pid, signal)
}

#[derive(Debug)]
struct DaemonState {
    token: String,
    protocol_version: u32,
    launch_nonce: String,
    started_at_ms: i64,
    entry_path: Option<String>,
    app_version: Option<String>,
    spawner_exec_path: Option<String>,
    pid: u32,
    sessions: Mutex<HashMap<String, Arc<Session>>>,
    clients: Mutex<HashMap<String, ClientPair>>,
    active_connections: AtomicUsize,
    shutdown: AtomicBool,
    log: DaemonLog,
    seed_transfers: Mutex<HashMap<String, SeedTransfer>>,
    create_lock: Mutex<()>,
    max_terminals: AtomicU64,
    next_connection_id: AtomicU64,
}

impl DaemonState {
    fn identity_json(&self) -> Value {
        let mut identity = Map::new();
        identity.insert("pid".to_string(), Value::from(self.pid));
        identity.insert("startedAtMs".to_string(), Value::from(self.started_at_ms));
        identity.insert(
            "launchNonce".to_string(),
            Value::String(self.launch_nonce.clone()),
        );
        if let Some(path) = self.entry_path.as_deref() {
            identity.insert("entryPath".to_string(), Value::String(path.to_string()));
        }
        if let Some(version) = self.app_version.as_deref() {
            identity.insert("appVersion".to_string(), Value::String(version.to_string()));
        }
        if let Some(path) = self.spawner_exec_path.as_deref() {
            identity.insert(
                "spawnerExecPath".to_string(),
                Value::String(path.to_string()),
            );
        }
        // probeProviderCwd/spawnProvider are not implemented by this daemon; never advertise them.
        identity.insert("providerSpawn".to_string(), Value::Bool(false));
        Value::Object(identity)
    }

    fn log_event(&self, event: &str, details: Value) {
        self.log.log(event, details);
    }

    fn register_control(&self, connection: Arc<Connection>) -> Option<Arc<Connection>> {
        let mut clients = lock_or_recover(&self.clients);
        let pair = clients
            .entry(connection.client_id.clone())
            .or_insert_with(|| ClientPair {
                control: None,
                stream: None,
            });
        pair.control.replace(connection)
    }

    fn register_stream(&self, connection: Arc<Connection>) -> Result<Option<Arc<Connection>>, ()> {
        let mut clients = lock_or_recover(&self.clients);
        let Some(pair) = clients.get_mut(&connection.client_id) else {
            return Err(());
        };
        if pair.control.is_none() {
            return Err(());
        }
        Ok(pair.stream.replace(connection))
    }

    fn remove_connection(&self, connection: &Connection) -> (bool, Option<Arc<Connection>>) {
        let mut clients = lock_or_recover(&self.clients);
        let Some(pair) = clients.get_mut(&connection.client_id) else {
            return (false, None);
        };
        let mut was_current = false;
        let mut sibling = None;
        match connection.role {
            Role::Control => {
                if pair
                    .control
                    .as_ref()
                    .is_some_and(|current| current.id == connection.id)
                {
                    pair.control = None;
                    was_current = true;
                    sibling = pair.stream.take();
                }
            }
            Role::Stream => {
                if pair
                    .stream
                    .as_ref()
                    .is_some_and(|current| current.id == connection.id)
                {
                    pair.stream = None;
                    was_current = true;
                    sibling = pair.control.take();
                }
            }
        }
        if pair.control.is_none() && pair.stream.is_none() {
            clients.remove(&connection.client_id);
        }
        (was_current, sibling)
    }

    fn stream_connection(&self, client_id: &str) -> Option<Arc<Connection>> {
        let clients = lock_or_recover(&self.clients);
        clients
            .get(client_id)
            .and_then(|pair| pair.stream.clone())
            .filter(|connection| !connection.closed.load(Ordering::SeqCst))
    }

    fn pair_complete(&self, client_id: &str) -> bool {
        let clients = lock_or_recover(&self.clients);
        clients.get(client_id).is_some_and(ClientPair::is_complete)
    }

    fn authenticated_pair_count(&self) -> usize {
        let clients = lock_or_recover(&self.clients);
        clients.values().filter(|pair| pair.is_complete()).count()
    }

    fn clear_seed_transfers_for_client(&self, client_id: &str) {
        let mut transfers = lock_or_recover(&self.seed_transfers);
        transfers.retain(|_, transfer| transfer.owner_client_id != client_id);
    }

    fn detach_client_sessions(&self, client_id: &str) {
        let sessions: Vec<Arc<Session>> = {
            let sessions = lock_or_recover(&self.sessions);
            sessions.values().cloned().collect()
        };
        for session in sessions {
            let was_attached = {
                let mut attachments = lock_or_recover(&session.attachments);
                attachments.remove(client_id)
            };
            if was_attached {
                let remaining = lock_or_recover(&session.attachments).len();
                if remaining == 0 {
                    session.set_paused(false);
                }
            }
        }
    }

    fn attach(&self, session_id: &str, client_id: &str) {
        let session = self.get_session(session_id);
        if let Some(session) = session {
            lock_or_recover(&session.attachments).insert(client_id.to_string());
        }
    }

    fn detach(&self, session_id: &str, client_id: &str) {
        let Some(session) = self.get_session(session_id) else {
            return;
        };
        let removed = lock_or_recover(&session.attachments).remove(client_id);
        if removed {
            let remaining = lock_or_recover(&session.attachments).len();
            if remaining == 0 {
                session.set_paused(false);
            }
        }
    }

    fn get_session(&self, session_id: &str) -> Option<Arc<Session>> {
        let sessions = lock_or_recover(&self.sessions);
        sessions.get(session_id).cloned()
    }

    fn live_session_count(&self) -> usize {
        let sessions = lock_or_recover(&self.sessions);
        sessions
            .values()
            .filter(|session| session.alive.load(Ordering::SeqCst))
            .count()
    }

    fn request_shutdown(&self) {
        self.shutdown.store(true, Ordering::SeqCst);
    }

    fn next_connection_id(&self) -> u64 {
        self.next_connection_id.fetch_add(1, Ordering::Relaxed) + 1
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum PostAction {
    None,
    Shutdown,
}

struct DispatchOutcome {
    payload: Result<Value, String>,
    post: PostAction,
}

impl DispatchOutcome {
    fn ok(payload: Value) -> Self {
        Self {
            payload: Ok(payload),
            post: PostAction::None,
        }
    }

    fn error(message: impl Into<String>) -> Self {
        Self {
            payload: Err(message.into()),
            post: PostAction::None,
        }
    }

    fn shutdown(payload: Value) -> Self {
        Self {
            payload: Ok(payload),
            post: PostAction::Shutdown,
        }
    }
}

fn encode_ndjson_line(value: &Value) -> Vec<u8> {
    let mut line = match serde_json::to_vec(value) {
        Ok(bytes) => bytes,
        Err(_) => b"{}".to_vec(),
    };
    line.push(b'\n');
    line
}

fn encode_binary_event_frame(value: &Value) -> Option<Vec<u8>> {
    let body = serde_json::to_vec(value).ok()?;
    let len = u32::try_from(body.len()).ok()?;
    let mut frame = Vec::with_capacity(5 + body.len());
    frame.push(1);
    frame.extend_from_slice(&len.to_be_bytes());
    frame.extend_from_slice(&body);
    Some(frame)
}

fn encode_binary_data_frame(session_id: &str, data: &str) -> Option<Vec<u8>> {
    let meta = serde_json::to_vec(&json!({
        "type": "event",
        "event": "data",
        "sessionId": session_id,
        "payload": {},
    }))
    .ok()?;
    let meta_len = u16::try_from(meta.len()).ok()?;
    let data_bytes = data.as_bytes();
    let body_len = usize::from(meta_len) + 2 + data_bytes.len();
    let body_len_u32 = u32::try_from(body_len).ok()?;
    let mut frame = Vec::with_capacity(5 + body_len);
    frame.push(2);
    frame.extend_from_slice(&body_len_u32.to_be_bytes());
    frame.extend_from_slice(&meta_len.to_be_bytes());
    frame.extend_from_slice(&meta);
    frame.extend_from_slice(data_bytes);
    Some(frame)
}

fn push_frame(connection: &Connection, frame: Vec<u8>) {
    if !connection.outbox.push(frame) {
        connection.closed.store(true, Ordering::SeqCst);
    }
}

fn send_ndjson_value(connection: &Connection, value: &Value) {
    push_frame(connection, encode_ndjson_line(value));
}

fn send_stream_event(connection: &Connection, event: &Value) {
    let frame = match connection.framing {
        Framing::BinaryV1 => match encode_binary_event_frame(event) {
            Some(frame) => frame,
            None => return,
        },
        Framing::Ndjson => encode_ndjson_line(event),
    };
    push_frame(connection, frame);
}

fn send_stream_data(connection: &Connection, session_id: &str, data: &str) {
    let frame = match connection.framing {
        Framing::BinaryV1 => match encode_binary_data_frame(session_id, data) {
            Some(frame) => frame,
            None => return,
        },
        Framing::Ndjson => encode_ndjson_line(&json!({
            "type": "event",
            "event": "data",
            "sessionId": session_id,
            "payload": { "data": data },
        })),
    };
    push_frame(connection, frame);
}

fn broadcast_data(state: &DaemonState, session: &Session, data: &str) {
    if data.is_empty() {
        return;
    }
    let attachments: Vec<String> = {
        let attachments = lock_or_recover(&session.attachments);
        attachments.iter().cloned().collect()
    };
    for client_id in attachments {
        if let Some(connection) = state.stream_connection(&client_id) {
            send_stream_data(&connection, &session.id, data);
        }
    }
}

fn broadcast_exit(state: &DaemonState, session: &Session, code: i32, cause: &Value) {
    let event = json!({
        "type": "event",
        "event": "exit",
        "sessionId": session.id,
        "payload": {
            "code": code,
            "incarnationId": session.incarnation_id,
            "cause": cause,
        },
    });
    let attachments: Vec<String> = {
        let attachments = lock_or_recover(&session.attachments);
        attachments.iter().cloned().collect()
    };
    for client_id in attachments {
        if let Some(connection) = state.stream_connection(&client_id) {
            send_stream_event(&connection, &event);
        }
    }
    lock_or_recover(&session.attachments).clear();
}

fn remove_session_if_same(state: &DaemonState, session: &Arc<Session>) {
    let mut sessions = lock_or_recover(&state.sessions);
    if sessions
        .get(&session.id)
        .is_some_and(|current| Arc::ptr_eq(current, session))
    {
        sessions.remove(&session.id);
    }
}

fn wait_for_client_capacity(state: &DaemonState, session: &Session) {
    let mut stalled_since: Option<Instant> = None;
    loop {
        if session.reader_stop.load(Ordering::SeqCst) || state.shutdown.load(Ordering::SeqCst) {
            return;
        }
        let attachments: Vec<String> = {
            let attachments = lock_or_recover(&session.attachments);
            attachments.iter().cloned().collect()
        };
        let mut pressured: Vec<Arc<Connection>> = Vec::new();
        for client_id in attachments {
            if let Some(connection) = state.stream_connection(&client_id)
                && connection.outbox.queued_bytes() >= CLIENT_OUTBOX_HIGH_WATER_BYTES
            {
                pressured.push(connection);
            }
        }
        if pressured.is_empty() {
            return;
        }
        let now = Instant::now();
        let started = *stalled_since.get_or_insert(now);
        if now.saturating_duration_since(started) >= PRODUCER_STALL_WATCHDOG {
            for connection in &pressured {
                terminate_connection(connection);
            }
            stalled_since = None;
            continue;
        }
        if let Some(connection) = pressured.first() {
            connection.outbox.wait_progress(Duration::from_millis(25));
        }
        // Drain notifications lower the watermark; resume once the reader catches up.
        let still_high = pressured
            .iter()
            .any(|connection| connection.outbox.queued_bytes() > CLIENT_OUTBOX_LOW_WATER_BYTES);
        if !still_high {
            return;
        }
    }
}

fn publish_pty_bytes(state: &DaemonState, session: &Session, bytes: &[u8]) {
    if bytes.is_empty() {
        return;
    }
    {
        let mut scrollback = lock_or_recover(&session.scrollback);
        scrollback.append(bytes);
    }
    let text = {
        let mut pending = lock_or_recover(&session.decoder_pending);
        decode_utf8_incremental(&mut pending, bytes)
    };
    if !text.is_empty() {
        let units = text.encode_utf16().count() as u64;
        session.output_seq.fetch_add(units, Ordering::Relaxed);
        {
            let mut pending_output = lock_or_recover(&session.pending_output);
            pending_output.push(PendingRecord::Output(text.clone()));
        }
        broadcast_data(state, session, &text);
    }
}

fn session_reader_loop(state: Arc<DaemonState>, session: Arc<Session>) {
    let master_guard = rw_read_or_recover(&session.master_fd);
    let Some(master) = master_guard.as_ref() else {
        return;
    };
    let fd = master.as_raw_fd();
    let mut buffer = vec![0u8; 64 * 1024];
    let mut pending: Vec<u8> = Vec::with_capacity(64 * 1024);
    loop {
        if session.reader_stop.load(Ordering::SeqCst) {
            break;
        }
        {
            let mut paused = lock_or_recover(&session.paused);
            while *paused && !session.reader_stop.load(Ordering::SeqCst) {
                let (guard, _) = condvar_wait_timeout(
                    &session.pause_condvar,
                    paused,
                    Duration::from_millis(200),
                );
                paused = guard;
            }
        }
        if session.reader_stop.load(Ordering::SeqCst) {
            break;
        }
        let mut poll_fd = libc::pollfd {
            fd,
            events: libc::POLLIN,
            revents: 0,
        };
        // SAFETY: poll reads one valid pollfd referencing our open PTY master.
        let ready = unsafe { libc::poll(&mut poll_fd, 1, READER_POLL_MS) };
        if ready < 0 {
            let err = io::Error::last_os_error().raw_os_error();
            if err == Some(libc::EINTR) {
                continue;
            }
            break;
        }
        if ready == 0 {
            continue;
        }
        let mut eof = false;
        if (poll_fd.revents & libc::POLLIN) != 0 {
            loop {
                // SAFETY: fd is our open PTY master and buffer is a valid writable slice.
                let count = unsafe {
                    libc::read(fd, buffer.as_mut_ptr().cast::<libc::c_void>(), buffer.len())
                };
                if count > 0 {
                    pending.extend_from_slice(&buffer[..count as usize]);
                    if pending.len() >= 64 * 1024 {
                        break;
                    }
                    continue;
                }
                if count == 0 {
                    eof = true;
                    break;
                }
                let err = io::Error::last_os_error().raw_os_error();
                if err == Some(libc::EINTR) {
                    continue;
                }
                if err == Some(libc::EAGAIN) || err == Some(libc::EWOULDBLOCK) {
                    break;
                }
                eof = true;
                break;
            }
        }
        if !pending.is_empty() {
            publish_pty_bytes(&state, &session, &pending);
            pending.clear();
            wait_for_client_capacity(&state, &session);
        }
        if eof || (poll_fd.revents & (libc::POLLHUP | libc::POLLERR | libc::POLLNVAL)) != 0 {
            break;
        }
    }
    if !pending.is_empty() {
        publish_pty_bytes(&state, &session, &pending);
    }
}

fn take_reader_handle(session: &Session) -> Option<JoinHandle<()>> {
    let mut guard = lock_or_recover(&session.reader_handle);
    guard.take()
}

fn abort_unstarted_session(session: &Session) {
    session.reader_stop.store(true, Ordering::SeqCst);
    session.set_paused(false);
    let _ = signal_session_process(session, libc::SIGKILL);
    loop {
        let _guard = lock_or_recover(&session.process_lock);
        if session.root_reaped.load(Ordering::SeqCst) {
            break;
        }
        if try_reap_child(session.pid).is_some() {
            session.root_reaped.store(true, Ordering::SeqCst);
            break;
        }
        drop(_guard);
        std::thread::sleep(Duration::from_millis(5));
    }
    if let Some(handle) = take_reader_handle(session) {
        let _ = handle.join();
    }
    {
        let mut master = rw_write_or_recover(&session.master_fd);
        let _ = master.take();
    }
    lock_or_recover(&session.attachments).clear();
    session.alive.store(false, Ordering::SeqCst);
    {
        let mut exited = lock_or_recover(&session.exited);
        *exited = true;
        session.exit_condvar.notify_all();
    }
}

fn session_reaper_loop(state: Arc<DaemonState>, session: Arc<Session>) {
    let exit = loop {
        let _guard = lock_or_recover(&session.process_lock);
        if let Some(exit) = try_reap_child(session.pid) {
            session.root_reaped.store(true, Ordering::SeqCst);
            // Root exited: any remaining group members would otherwise keep the PTY and become orphans.
            let _ = signal_process_group_only(session.pid, libc::SIGKILL);
            break exit;
        }
        drop(_guard);
        std::thread::sleep(Duration::from_millis(5));
    };
    session.reader_stop.store(true, Ordering::SeqCst);
    session.set_paused(false);
    if let Some(reader_handle) = take_reader_handle(&session) {
        let _ = reader_handle.join();
    }
    {
        let mut master = rw_write_or_recover(&session.master_fd);
        let _ = master.take();
    }
    let requested = session.termination_requested.load(Ordering::SeqCst);
    let (report_code, cause) = if requested {
        (0, json!({ "kind": "operator_close" }))
    } else {
        match exit {
            ProcessExit::Exited(code) => (code, json!({ "kind": "exited", "exitCode": code })),
            ProcessExit::Signaled(signal) => (0, json!({ "kind": "signaled", "signal": signal })),
        }
    };
    let pending_text = {
        let mut pending = lock_or_recover(&session.decoder_pending);
        let tail = std::mem::take(&mut *pending);
        if tail.is_empty() {
            String::new()
        } else {
            String::from_utf8_lossy(&tail).into_owned()
        }
    };
    if !pending_text.is_empty() {
        broadcast_data(&state, &session, &pending_text);
    }
    session.alive.store(false, Ordering::SeqCst);
    broadcast_exit(&state, &session, report_code, &cause);
    remove_session_if_same(&state, &session);
    {
        let mut exited = lock_or_recover(&session.exited);
        *exited = true;
        session.exit_condvar.notify_all();
    }
    state.log_event(
        "session-exited",
        json!({ "sessionId": session.id, "code": report_code }),
    );
}

fn start_session_threads(state: &Arc<DaemonState>, session: &Arc<Session>) -> Result<(), String> {
    let reader_state = Arc::clone(state);
    let reader_session = Arc::clone(session);
    let reader_handle = match std::thread::Builder::new()
        .name(format!("tavro-pty-{}", session.id))
        .spawn(move || session_reader_loop(reader_state, reader_session))
    {
        Ok(handle) => handle,
        Err(err) => {
            abort_unstarted_session(session);
            return Err(format!("Cannot start PTY reader thread: {err}"));
        }
    };
    *lock_or_recover(&session.reader_handle) = Some(reader_handle);
    let reaper_state = Arc::clone(state);
    let reaper_session = Arc::clone(session);
    if let Err(err) = std::thread::Builder::new()
        .name(format!("tavro-reap-{}", session.id))
        .spawn(move || session_reaper_loop(reaper_state, reaper_session))
    {
        abort_unstarted_session(session);
        return Err(format!("Cannot start PTY reaper thread: {err}"));
    }
    Ok(())
}

enum BoundedLine {
    Eof,
    Line(Vec<u8>),
    TooLong,
}

fn read_bounded_line<R: BufRead>(reader: &mut R, max_bytes: usize) -> io::Result<BoundedLine> {
    let mut line = Vec::new();
    loop {
        let available = reader.fill_buf()?;
        if available.is_empty() {
            return Ok(if line.is_empty() {
                BoundedLine::Eof
            } else {
                BoundedLine::Line(line)
            });
        }
        if let Some(position) = available.iter().position(|byte| *byte == b'\n') {
            if line.len().saturating_add(position) > max_bytes {
                reader.consume(position + 1);
                return Ok(BoundedLine::TooLong);
            }
            line.extend_from_slice(&available[..position]);
            reader.consume(position + 1);
            return Ok(BoundedLine::Line(line));
        }
        let take = available.len();
        if line.len().saturating_add(take) > max_bytes {
            return Ok(BoundedLine::TooLong);
        }
        line.extend_from_slice(available);
        reader.consume(take);
    }
}

fn parse_json_line(bytes: &[u8]) -> Option<Value> {
    let text = std::str::from_utf8(bytes).ok()?.trim();
    if text.is_empty() {
        return None;
    }
    serde_json::from_str::<Value>(text).ok()
}

fn optional_string(payload: &Value, key: &str) -> Option<String> {
    payload
        .get(key)
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .map(str::to_string)
}

fn required_string(payload: &Value, key: &str) -> Result<String, String> {
    payload
        .get(key)
        .and_then(Value::as_str)
        .map(str::to_string)
        .ok_or_else(|| format!("Missing or invalid {key}"))
}

fn bool_field(payload: &Value, key: &str) -> bool {
    payload.get(key).and_then(Value::as_bool) == Some(true)
}

fn session_not_found(session_id: &str) -> String {
    format!("Session not found: {session_id}")
}

fn build_session_environment(payload: &Value) -> Result<BTreeMap<String, String>, String> {
    let mut env: BTreeMap<String, String> = std::env::vars().collect();
    for key in [
        "ELECTRON_RUN_AS_NODE",
        "TAVRO_PANE_KEY",
        "TAVRO_TAB_ID",
        "TAVRO_WORKTREE_ID",
        "TAVRO_AGENT_LAUNCH_TOKEN",
        "TAVRO_SHELL_FEATURES",
    ] {
        env.remove(key);
    }
    if let Some(keys) = payload.get("envToDelete").and_then(Value::as_array) {
        for key in keys {
            if let Some(key) = key.as_str() {
                env.remove(key);
            }
        }
    }
    let mut explicit_env: BTreeMap<String, String> = BTreeMap::new();
    if let Some(requested) = payload.get("env") {
        let Some(object) = requested.as_object() else {
            return Err("Invalid env payload".to_string());
        };
        for (key, value) in object {
            let Some(value) = value.as_str() else {
                return Err(format!("Environment value for {key} must be a string"));
            };
            explicit_env.insert(key.clone(), value.to_string());
        }
    }
    env.insert("TERM".to_string(), "xterm-256color".to_string());
    env.insert("COLORTERM".to_string(), "truecolor".to_string());
    env.insert("TERM_PROGRAM".to_string(), "Tavro".to_string());
    env.insert("FORCE_HYPERLINK".to_string(), "1".to_string());
    env.insert("LANG".to_string(), "en_US.UTF-8".to_string());
    for (key, value) in explicit_env {
        env.insert(key, value);
    }
    Ok(env)
}

fn resolve_session_cwd(payload: &Value, env: &BTreeMap<String, String>) -> Result<String, String> {
    if let Some(requested) = optional_string(payload, "cwd") {
        let metadata = fs::metadata(&requested)
            .map_err(|_| format!("Working directory does not exist: {requested}"))?;
        if !metadata.is_dir() {
            return Err(format!("Working directory is not a directory: {requested}"));
        }
        return Ok(requested);
    }
    if let Ok(current) = std::env::current_dir()
        && current.is_dir()
    {
        return Ok(current.to_string_lossy().into_owned());
    }
    if let Some(user_data) = env
        .get("TAVRO_USER_DATA_PATH")
        .filter(|path| Path::new(path).is_dir())
    {
        return Ok(user_data.clone());
    }
    Ok("/".to_string())
}

fn resolve_shell(
    payload: &Value,
    env: &BTreeMap<String, String>,
) -> Result<(String, Vec<String>), String> {
    let shell_candidate = optional_string(payload, "shellOverride")
        .or_else(|| {
            env.get("SHELL")
                .map(|value| value.trim().to_string())
                .filter(|value| !value.is_empty())
        })
        .unwrap_or_else(|| {
            if Path::new("/bin/zsh").is_file() {
                "/bin/zsh".to_string()
            } else {
                "/bin/sh".to_string()
            }
        });
    let shell_path = resolve_executable(&shell_candidate, env)
        .ok_or_else(|| format!("Shell executable not found: {shell_candidate}"))?;
    let command_present = optional_string(payload, "command").is_some();
    let launch_agent_present = optional_string(payload, "launchAgent").is_some();
    let mut requested_args = Vec::new();
    if let Some(args) = payload.get("terminalShellArgs").and_then(Value::as_array) {
        for arg in args {
            match arg.as_str() {
                Some(value) => requested_args.push(value.to_string()),
                None => return Err("terminalShellArgs entries must be strings".to_string()),
            }
        }
    }
    let shell_args = if !requested_args.is_empty() && !command_present && !launch_agent_present {
        requested_args
    } else {
        let name = Path::new(&shell_path)
            .file_name()
            .and_then(|value| value.to_str())
            .unwrap_or("")
            .to_ascii_lowercase();
        if name == "zsh" || name == "bash" || name == "fish" {
            vec!["-l".to_string()]
        } else {
            Vec::new()
        }
    };
    Ok((shell_path, shell_args))
}

fn build_snapshot(session: &Session, scrollback_rows: Option<usize>) -> Value {
    let slice: ScrollbackSlice = {
        let scrollback = lock_or_recover(&session.scrollback);
        match scrollback_rows {
            Some(rows) => {
                let bytes_limit = rows
                    .saturating_mul(512)
                    .clamp(1, DEFAULT_SCROLLBACK_MAX_BYTES);
                scrollback.read_tail(Some(bytes_limit))
            }
            None => scrollback.read_tail(None),
        }
    };
    let lines = if slice.data.is_empty() {
        0
    } else {
        slice.data.matches('\n').count() as u64 + 1
    };
    let cwd = lock_or_recover(&session.cwd).clone();
    json!({
        "snapshotAnsi": "",
        "scrollbackAnsi": slice.data,
        "rehydrateSequences": "",
        "cwd": cwd,
        "modes": {
            "bracketedPaste": false,
            "mouseTracking": false,
            "applicationCursor": false,
            "alternateScreen": false,
        },
        "cols": session.cols.load(Ordering::SeqCst),
        "rows": session.rows.load(Ordering::SeqCst),
        "scrollbackLines": lines,
        "outputSequence": session.output_seq.load(Ordering::SeqCst),
    })
}

fn session_listing(state: &DaemonState) -> Vec<Value> {
    let sessions: Vec<Arc<Session>> = {
        let sessions = lock_or_recover(&state.sessions);
        sessions.values().cloned().collect()
    };
    let mut result = Vec::with_capacity(sessions.len());
    for session in sessions {
        if !session.alive.load(Ordering::SeqCst) {
            continue;
        }
        let mut info = Map::new();
        info.insert("sessionId".to_string(), Value::String(session.id.clone()));
        info.insert(
            "incarnationId".to_string(),
            Value::String(session.incarnation_id.clone()),
        );
        info.insert("state".to_string(), Value::String("running".to_string()));
        info.insert(
            "shellState".to_string(),
            Value::String(session.shell_state.clone()),
        );
        info.insert("isAlive".to_string(), Value::Bool(true));
        info.insert("pid".to_string(), Value::from(session.pid));
        let cwd = lock_or_recover(&session.cwd).clone();
        info.insert(
            "cwd".to_string(),
            cwd.map(Value::String).unwrap_or(Value::Null),
        );
        info.insert(
            "cols".to_string(),
            Value::from(session.cols.load(Ordering::SeqCst)),
        );
        info.insert(
            "rows".to_string(),
            Value::from(session.rows.load(Ordering::SeqCst)),
        );
        info.insert("createdAt".to_string(), Value::from(session.created_at_ms));
        info.insert("wslDistro".to_string(), Value::Null);
        if let Some(launch_agent) = session.launch_agent.as_deref() {
            info.insert(
                "launchAgent".to_string(),
                Value::String(launch_agent.to_string()),
            );
        }
        if let Some(pane_key) = session.pane_key.as_deref() {
            info.insert("paneKey".to_string(), Value::String(pane_key.to_string()));
        }
        if let Some(terminal_handle) = session.terminal_handle.as_deref() {
            info.insert(
                "terminalHandle".to_string(),
                Value::String(terminal_handle.to_string()),
            );
        }
        result.push(Value::Object(info));
    }
    result
}

fn send_session_lost_event(state: &DaemonState, client_id: &str, session_id: &str) {
    if let Some(connection) = state.stream_connection(client_id) {
        send_stream_event(
            &connection,
            &json!({
                "type": "event",
                "event": "exit",
                "sessionId": session_id,
                "payload": {
                    "code": -1,
                    "cause": { "kind": "unknown", "reason": "host_lost" },
                },
            }),
        );
    }
}

fn write_session_bytes(
    session: &Session,
    state: &DaemonState,
    bytes: &[u8],
    timeout: Duration,
) -> Result<(), PtyWriteError> {
    let master_guard = rw_read_or_recover(&session.master_fd);
    let Some(master) = master_guard.as_ref() else {
        return Err(PtyWriteError::InputClosed);
    };
    let fd = master.as_raw_fd();
    let should_stop = || {
        state.shutdown.load(Ordering::SeqCst)
            || !session.alive.load(Ordering::SeqCst)
            || session.reader_stop.load(Ordering::SeqCst)
            || session.termination_requested.load(Ordering::SeqCst)
    };
    write_pty_all(fd, bytes, timeout, &should_stop)
}

fn write_session_input(session: &Session, state: &DaemonState, data: &str) -> Result<(), String> {
    match write_session_bytes(session, state, data.as_bytes(), PTY_WRITE_TIMEOUT) {
        Ok(()) => Ok(()),
        Err(PtyWriteError::InputClosed) => {
            session.input_closed.store(true, Ordering::SeqCst);
            Err(format!("Session input closed: {}", session.id))
        }
        Err(PtyWriteError::TimedOut) => Err(format!("PTY write timed out: {}", session.id)),
        Err(PtyWriteError::Failed(message)) => Err(format!("PTY write failed: {message}")),
    }
}

fn kill_session(state: &DaemonState, session: &Arc<Session>, immediate: bool) {
    session.termination_requested.store(true, Ordering::SeqCst);
    if session.root_reaped.load(Ordering::SeqCst) {
        return;
    }
    if immediate {
        let _ = signal_session_process(session, libc::SIGKILL);
        let _ = session.wait_for_exit(Duration::from_secs(2));
    } else {
        let _ = signal_session_process(session, libc::SIGTERM);
        if !session.wait_for_exit(Duration::from_millis(800)) {
            let _ = signal_session_process(session, libc::SIGKILL);
            let _ = session.wait_for_exit(Duration::from_secs(2));
        }
    }
    state.log_event(
        "session-killed",
        json!({ "sessionId": session.id, "immediate": immediate }),
    );
}

fn handle_create_or_attach(
    state: &Arc<DaemonState>,
    client_id: &str,
    payload: &Value,
) -> Result<Value, String> {
    if state.shutdown.load(Ordering::SeqCst) {
        return Err("Daemon temporarily unavailable; reconnect".to_string());
    }
    if !state.pair_complete(client_id) {
        return Err("Daemon client connection is incomplete; reconnect".to_string());
    }
    let session_id = required_string(payload, "sessionId")?;
    if session_id.is_empty() || session_id.len() > MAX_SESSION_ID_BYTES {
        return Err("Invalid sessionId".to_string());
    }
    if payload.get("agentSessionEnsure").is_some() {
        return Err("agent_session_claim_unavailable".to_string());
    }
    let attach_only = bool_field(payload, "attachOnly");
    let create_guard = lock_or_recover(&state.create_lock);

    if let Some(existing) = state.get_session(&session_id)
        && existing.alive.load(Ordering::SeqCst)
    {
        state.attach(&session_id, client_id);
        let mut result = Map::new();
        result.insert("isNew".to_string(), Value::Bool(false));
        result.insert("snapshot".to_string(), build_snapshot(&existing, None));
        result.insert("pid".to_string(), Value::from(existing.pid));
        result.insert(
            "shellState".to_string(),
            Value::String(existing.shell_state.clone()),
        );
        result.insert(
            "incarnationId".to_string(),
            Value::String(existing.incarnation_id.clone()),
        );
        result.insert(
            "launchNote".to_string(),
            lock_or_recover(&existing.launch_note)
                .clone()
                .unwrap_or(Value::Null),
        );
        if let Some(launch_agent) = existing.launch_agent.as_deref() {
            result.insert(
                "launchAgent".to_string(),
                Value::String(launch_agent.to_string()),
            );
        }
        result.insert("wslDistro".to_string(), Value::Null);
        if existing.input_closed.load(Ordering::SeqCst) {
            result.insert("inputClosed".to_string(), Value::Bool(true));
        }
        return Ok(Value::Object(result));
    }
    if attach_only {
        return Err(session_not_found(&session_id));
    }
    {
        let sessions = lock_or_recover(&state.sessions);
        if sessions.len() >= MAX_SESSIONS {
            return Err("Terminal host limit reached".to_string());
        }
    }
    let cols_raw = payload.get("cols").and_then(Value::as_u64).unwrap_or(80);
    let rows_raw = payload.get("rows").and_then(Value::as_u64).unwrap_or(24);
    let (cols, rows) = normalize_size(cols_raw, rows_raw);
    let env = build_session_environment(payload)?;
    let cwd = resolve_session_cwd(payload, &env)?;
    let (shell_path, shell_args) = resolve_shell(payload, &env)?;
    let command = optional_string(payload, "command");
    let launch_agent = optional_string(payload, "launchAgent");
    let pane_key = env.get("TAVRO_PANE_KEY").cloned();
    let terminal_handle = env.get("TAVRO_TERMINAL_HANDLE").cloned();

    if payload.get("historySeed").is_some() && payload.get("historySeedTransferId").is_some() {
        return Err("Multiple terminal history seed sources".to_string());
    }
    let seed = if let Some(seed) = payload.get("historySeed").and_then(Value::as_str) {
        Some(seed.to_string())
    } else if let Some(transfer_id) = payload.get("historySeedTransferId").and_then(Value::as_str) {
        let mut transfers = lock_or_recover(&state.seed_transfers);
        let Some(transfer) = transfers.get(transfer_id) else {
            return Err("Unknown terminal history seed transfer".to_string());
        };
        if transfer.owner_client_id != client_id {
            return Err("Terminal history seed transfer belongs to another client".to_string());
        }
        if !transfer.finished {
            return Err("Terminal history seed transfer is not complete".to_string());
        }
        let transfer = transfers
            .remove(transfer_id)
            .ok_or_else(|| "Unknown terminal history seed transfer".to_string())?;
        let mut joined = String::new();
        for chunk in transfer.chunks.values() {
            joined.push_str(chunk);
        }
        Some(joined)
    } else {
        None
    };

    let spawned: SpawnedPty = spawn_pty(&PtySpawnSpec {
        shell_path: shell_path.clone(),
        shell_args,
        cwd: cwd.clone(),
        env,
        cols,
        rows,
    })
    .map_err(|err| {
        format!("Daemon failed to spawn shell \"{shell_path}\" with cwd \"{cwd}\": {err}")
    })?;

    let scrollback = {
        let mut buffer = PtyScrollbackBuffer::new(DEFAULT_SCROLLBACK_MAX_BYTES);
        if let Some(seed) = seed.as_deref() {
            buffer.append(seed.as_bytes());
        }
        buffer
    };
    // SAFETY: spawned.master_fd is a freshly opened PTY master owned exclusively by this path.
    let owned_master = unsafe { OwnedFd::from_raw_fd(spawned.master_fd) };
    let session = Arc::new(Session {
        id: session_id.clone(),
        incarnation_id: random_uuid_v4(),
        pid: spawned.pid,
        master_fd: RwLock::new(Some(owned_master)),
        process_lock: Mutex::new(()),
        root_reaped: AtomicBool::new(false),
        reader_handle: Mutex::new(None),
        cols: AtomicU32::new(u32::from(cols)),
        rows: AtomicU32::new(u32::from(rows)),
        cwd: Mutex::new(Some(cwd.clone())),
        created_at_ms: now_ms(),
        scrollback: Mutex::new(scrollback),
        attachments: Mutex::new(HashSet::new()),
        alive: AtomicBool::new(true),
        exited: Mutex::new(false),
        exit_condvar: Condvar::new(),
        paused: Mutex::new(false),
        pause_condvar: Condvar::new(),
        reader_stop: AtomicBool::new(false),
        termination_requested: AtomicBool::new(false),
        input_closed: AtomicBool::new(false),
        output_seq: AtomicU64::new(0),
        decoder_pending: Mutex::new(Vec::new()),
        pending_output: Mutex::new(PendingOutput::new()),
        launch_agent: launch_agent.clone(),
        launch_note: Mutex::new(None),
        pane_key,
        shell_state: "ready".to_string(),
        terminal_handle,
    });
    {
        let mut sessions = lock_or_recover(&state.sessions);
        sessions.insert(session_id.clone(), Arc::clone(&session));
    }
    // Subscribe before the reader starts so the first PTY packet cannot race attach.
    state.attach(&session_id, client_id);
    if let Err(err) = start_session_threads(state, &session) {
        remove_session_if_same(state, &session);
        return Err(err);
    }
    drop(create_guard);
    if let Some(command) = command {
        let mut bytes = command.into_bytes();
        if !bytes.ends_with(b"\r") && !bytes.ends_with(b"\n") {
            bytes.push(b'\r');
        }
        if let Err(err) = write_session_bytes(&session, state, &bytes, PTY_WRITE_TIMEOUT) {
            if matches!(err, PtyWriteError::InputClosed) {
                session.input_closed.store(true, Ordering::SeqCst);
            }
            state.log_event(
                "startup-command-write-failed",
                json!({ "sessionId": session_id, "error": format!("{err:?}") }),
            );
        }
    }
    state.log_event(
        "session-created",
        json!({ "sessionId": session_id, "pid": spawned.pid }),
    );
    let mut result = Map::new();
    result.insert("isNew".to_string(), Value::Bool(true));
    result.insert("snapshot".to_string(), Value::Null);
    result.insert("pid".to_string(), Value::from(spawned.pid));
    result.insert("shellState".to_string(), Value::String("ready".to_string()));
    result.insert(
        "incarnationId".to_string(),
        Value::String(session.incarnation_id.clone()),
    );
    result.insert("launchNote".to_string(), Value::Null);
    result.insert("wslDistro".to_string(), Value::Null);
    if let Some(launch_agent) = launch_agent {
        result.insert("launchAgent".to_string(), Value::String(launch_agent));
    }
    if seed.is_some() {
        result.insert("historySeeded".to_string(), Value::Bool(true));
    }
    if optional_string(payload, "cwd").is_some() {
        result.insert("cwdReadableByDaemon".to_string(), Value::Bool(true));
    }
    result.insert(
        "hostTerminalUsage".to_string(),
        json!({
            "terminalsInUse": state.live_session_count(),
            "maxTerminals": state.max_terminals.load(Ordering::SeqCst),
        }),
    );
    Ok(Value::Object(result))
}

fn handle_take_pending_output(payload: &Value, session: &Session) -> Value {
    let include_snapshot = bool_field(payload, "includeSnapshot");
    let (drained_json, overflowed, seq) = {
        let mut pending = lock_or_recover(&session.pending_output);
        let drained = std::mem::take(&mut pending.records);
        let overflowed = pending.overflowed;
        pending.bytes = 0;
        pending.overflowed = false;
        if include_snapshot || !drained.is_empty() || overflowed {
            pending.seq += 1;
        }
        let drained_json: Vec<Value> = drained.iter().map(PendingRecord::to_json).collect();
        (drained_json, overflowed, pending.seq)
    };
    let records_json = if include_snapshot {
        Vec::new()
    } else {
        drained_json.clone()
    };
    let snapshot = if include_snapshot {
        build_snapshot(session, None)
    } else {
        Value::Null
    };
    let mut result = Map::new();
    result.insert("records".to_string(), Value::Array(records_json));
    if include_snapshot {
        result.insert("drainedRecords".to_string(), Value::Array(drained_json));
    }
    result.insert("seq".to_string(), Value::from(seq));
    result.insert("overflowed".to_string(), Value::Bool(overflowed));
    result.insert("snapshot".to_string(), snapshot);
    Value::Object(result)
}

fn dispatch_request(
    state: &Arc<DaemonState>,
    connection: &Arc<Connection>,
    request_type: &str,
    payload: &Value,
) -> DispatchOutcome {
    match request_type {
        "createOrAttach" => match handle_create_or_attach(state, &connection.client_id, payload) {
            Ok(value) => DispatchOutcome::ok(value),
            Err(err) => DispatchOutcome::error(err),
        },
        "cancelCreateOrAttach" => DispatchOutcome::ok(json!({ "canceled": false })),
        "write" => {
            let Ok(session_id) = required_string(payload, "sessionId") else {
                return DispatchOutcome::error("Missing or invalid sessionId");
            };
            let Ok(data) = required_string(payload, "data") else {
                return DispatchOutcome::error("Missing or invalid data");
            };
            let Some(session) = state.get_session(&session_id) else {
                send_session_lost_event(state, &connection.client_id, &session_id);
                return DispatchOutcome::error(session_not_found(&session_id));
            };
            match write_session_input(&session, state, &data) {
                Ok(()) => DispatchOutcome::ok(json!({})),
                Err(err) => {
                    if err.contains("input closed")
                        && let Some(stream) = state.stream_connection(&connection.client_id)
                    {
                        send_stream_event(
                            &stream,
                            &json!({
                                "type": "event",
                                "event": "inputClosed",
                                "sessionId": session_id,
                                "payload": { "incarnationId": session.incarnation_id },
                            }),
                        );
                    }
                    DispatchOutcome::error(err)
                }
            }
        }
        "resize" => {
            let Ok(session_id) = required_string(payload, "sessionId") else {
                return DispatchOutcome::error("Missing or invalid sessionId");
            };
            let cols = payload.get("cols").and_then(Value::as_u64).unwrap_or(0);
            let rows = payload.get("rows").and_then(Value::as_u64).unwrap_or(0);
            let (cols, rows) = normalize_size(cols, rows);
            let Some(session) = state.get_session(&session_id) else {
                send_session_lost_event(state, &connection.client_id, &session_id);
                return DispatchOutcome::error(session_not_found(&session_id));
            };
            {
                let master_guard = rw_read_or_recover(&session.master_fd);
                if let Some(master) = master_guard.as_ref() {
                    let _ = resize_pty(master.as_raw_fd(), cols, rows);
                }
            }
            session.cols.store(u32::from(cols), Ordering::SeqCst);
            session.rows.store(u32::from(rows), Ordering::SeqCst);
            lock_or_recover(&session.pending_output)
                .push(PendingRecord::Resize(u32::from(cols), u32::from(rows)));
            DispatchOutcome::ok(json!({}))
        }
        "signal" => {
            let Ok(session_id) = required_string(payload, "sessionId") else {
                return DispatchOutcome::error("Missing or invalid sessionId");
            };
            let Ok(signal_name) = required_string(payload, "signal") else {
                return DispatchOutcome::error("Missing or invalid signal");
            };
            let Some(signal) = map_signal_name(&signal_name) else {
                return DispatchOutcome::error(format!("Invalid signal: {signal_name}"));
            };
            let Some(session) = state.get_session(&session_id) else {
                return DispatchOutcome::error(session_not_found(&session_id));
            };
            let _ = signal_session_process(&session, signal);
            DispatchOutcome::ok(json!({}))
        }
        "kill" => {
            let Ok(session_id) = required_string(payload, "sessionId") else {
                return DispatchOutcome::error("Missing or invalid sessionId");
            };
            let fenced = payload.get("expectedIncarnationId").is_some()
                || payload.get("requireNoAgentOwner").is_some()
                || payload.get("requireUnattached").is_some();
            let immediate = bool_field(payload, "immediate");
            if fenced {
                let Some(expected) = payload.get("expectedIncarnationId").and_then(Value::as_str)
                else {
                    return DispatchOutcome::ok(
                        json!({ "outcome": "refused", "reason": "unsupported" }),
                    );
                };
                let Some(session) = state.get_session(&session_id) else {
                    return DispatchOutcome::ok(json!({ "outcome": "already_exited" }));
                };
                if session.incarnation_id != expected {
                    return DispatchOutcome::ok(
                        json!({ "outcome": "refused", "reason": "replaced" }),
                    );
                }
                if bool_field(payload, "requireUnattached")
                    && !lock_or_recover(&session.attachments).is_empty()
                {
                    return DispatchOutcome::ok(
                        json!({ "outcome": "refused", "reason": "attached" }),
                    );
                }
                kill_session(state, &session, immediate);
                return DispatchOutcome::ok(json!({ "outcome": "ended" }));
            }
            let Some(session) = state.get_session(&session_id) else {
                return DispatchOutcome::error(session_not_found(&session_id));
            };
            kill_session(state, &session, immediate);
            DispatchOutcome::ok(json!({}))
        }
        "detach" => {
            if let Ok(session_id) = required_string(payload, "sessionId") {
                state.detach(&session_id, &connection.client_id);
            }
            DispatchOutcome::ok(json!({}))
        }
        "listSessions" => DispatchOutcome::ok(json!({
            "sessions": session_listing(state),
            "liveRelays": 0,
            "runningRelays": 0,
        })),
        "getCwd" => {
            let Ok(session_id) = required_string(payload, "sessionId") else {
                return DispatchOutcome::error("Missing or invalid sessionId");
            };
            let Some(session) = state.get_session(&session_id) else {
                return DispatchOutcome::error(session_not_found(&session_id));
            };
            let cwd = lock_or_recover(&session.cwd).clone();
            DispatchOutcome::ok(json!({ "cwd": cwd }))
        }
        "getForegroundProcess" | "confirmForegroundProcess" => {
            DispatchOutcome::ok(json!({ "foregroundProcess": Value::Null }))
        }
        "confirmShellForeground" => DispatchOutcome::ok(json!({ "confirmed": false })),
        "inspectProcess" => DispatchOutcome::ok(json!({
            "foregroundProcess": Value::Null,
            "hasChildProcesses": false,
            "childProcessEvidence": "unverifiable",
        })),
        "getSnapshot" => {
            let Ok(session_id) = required_string(payload, "sessionId") else {
                return DispatchOutcome::error("Missing or invalid sessionId");
            };
            let scrollback_rows = payload
                .get("scrollbackRows")
                .and_then(Value::as_u64)
                .map(|rows| rows.min(50_000) as usize);
            let snapshot = state
                .get_session(&session_id)
                .map(|session| build_snapshot(&session, scrollback_rows))
                .unwrap_or(Value::Null);
            DispatchOutcome::ok(json!({ "snapshot": snapshot }))
        }
        "getSize" => {
            let Ok(session_id) = required_string(payload, "sessionId") else {
                return DispatchOutcome::error("Missing or invalid sessionId");
            };
            let size = state.get_session(&session_id).and_then(|session| {
                session.alive.load(Ordering::SeqCst).then(|| {
                    json!({
                        "cols": session.cols.load(Ordering::SeqCst),
                        "rows": session.rows.load(Ordering::SeqCst),
                    })
                })
            });
            DispatchOutcome::ok(json!({ "size": size.unwrap_or(Value::Null) }))
        }
        "takePendingOutput" => {
            let Ok(session_id) = required_string(payload, "sessionId") else {
                return DispatchOutcome::error("Missing or invalid sessionId");
            };
            let Some(session) = state.get_session(&session_id) else {
                return DispatchOutcome::ok(Value::Null);
            };
            DispatchOutcome::ok(handle_take_pending_output(payload, &session))
        }
        "clearScrollback" => {
            if let Ok(session_id) = required_string(payload, "sessionId")
                && let Some(session) = state.get_session(&session_id)
            {
                lock_or_recover(&session.scrollback).clear();
                lock_or_recover(&session.pending_output).push(PendingRecord::Clear);
            }
            DispatchOutcome::ok(json!({}))
        }
        "resetInputModes" | "reportFocusLost" | "requestRepaint" | "setColorQueryReplyColors" => {
            DispatchOutcome::ok(json!({}))
        }
        "closeStartupQueryAuthority" => DispatchOutcome::ok(json!({ "appliedSeq": 0 })),
        "setLaunchNote" => {
            if let Ok(session_id) = required_string(payload, "sessionId")
                && let Some(session) = state.get_session(&session_id)
                && let Some(change) = payload.get("change")
            {
                if let Some(arm) = change.get("arm").filter(|value| value.is_object()) {
                    *lock_or_recover(&session.launch_note) = Some(arm.clone());
                } else if let Some(retire) = change.get("retire").and_then(Value::as_str) {
                    let mut note = lock_or_recover(&session.launch_note);
                    let matches = note
                        .as_ref()
                        .and_then(|value| value.get("launchToken"))
                        .and_then(Value::as_str)
                        == Some(retire);
                    if matches {
                        *note = None;
                    }
                }
            }
            DispatchOutcome::ok(json!({}))
        }
        "setSessionBackground" => DispatchOutcome::ok(json!({})),
        "pausePty" => {
            if let Ok(session_id) = required_string(payload, "sessionId")
                && let Some(session) = state.get_session(&session_id)
            {
                session.set_paused(true);
            }
            DispatchOutcome::ok(json!({}))
        }
        "resumePty" => {
            if let Ok(session_id) = required_string(payload, "sessionId")
                && let Some(session) = state.get_session(&session_id)
            {
                session.set_paused(false);
            }
            DispatchOutcome::ok(json!({}))
        }
        "startHistorySeedTransfer" => {
            let code_units = payload
                .get("codeUnits")
                .and_then(Value::as_u64)
                .unwrap_or(0);
            let chunk_count = payload
                .get("chunkCount")
                .and_then(Value::as_u64)
                .unwrap_or(0);
            if code_units > MAX_SEED_TRANSFER_BYTES as u64 || chunk_count > MAX_SEED_CHUNKS as u64 {
                return DispatchOutcome::error("Terminal history seed transfer exceeds limits");
            }
            let mut transfers = lock_or_recover(&state.seed_transfers);
            if transfers.len() >= MAX_SEED_TRANSFERS {
                return DispatchOutcome::error("Too many terminal history seed transfers");
            }
            let transfer_id = random_uuid_v4();
            transfers.insert(
                transfer_id.clone(),
                SeedTransfer {
                    owner_client_id: connection.client_id.clone(),
                    chunks: BTreeMap::new(),
                    total_bytes: 0,
                    code_units,
                    chunk_count: chunk_count as u32,
                    finished: false,
                },
            );
            DispatchOutcome::ok(json!({ "transferId": transfer_id }))
        }
        "appendHistorySeedTransfer" => {
            let Ok(transfer_id) = required_string(payload, "transferId") else {
                return DispatchOutcome::error("Missing or invalid transferId");
            };
            let Ok(data) = required_string(payload, "data") else {
                return DispatchOutcome::error("Missing or invalid data");
            };
            let index = payload.get("index").and_then(Value::as_u64).unwrap_or(0);
            if index > u64::from(MAX_SEED_CHUNKS as u32) {
                return DispatchOutcome::error("Terminal history seed chunk index out of range");
            }
            let mut transfers = lock_or_recover(&state.seed_transfers);
            let Some(transfer) = transfers.get_mut(&transfer_id) else {
                return DispatchOutcome::error("Unknown terminal history seed transfer");
            };
            if transfer.owner_client_id != connection.client_id {
                return DispatchOutcome::error(
                    "Terminal history seed transfer belongs to another client",
                );
            }
            if transfer.total_bytes.saturating_add(data.len()) > MAX_SEED_TRANSFER_BYTES {
                return DispatchOutcome::error("Terminal history seed transfer exceeds limits");
            }
            if transfer.chunks.len() >= MAX_SEED_CHUNKS {
                return DispatchOutcome::error("Terminal history seed transfer exceeds limits");
            }
            transfer.total_bytes += data.len();
            transfer.chunks.insert(index as u32, data);
            DispatchOutcome::ok(json!({}))
        }
        "finishHistorySeedTransfer" => {
            let Ok(transfer_id) = required_string(payload, "transferId") else {
                return DispatchOutcome::error("Missing or invalid transferId");
            };
            let mut transfers = lock_or_recover(&state.seed_transfers);
            let Some(transfer) = transfers.get_mut(&transfer_id) else {
                return DispatchOutcome::error("Unknown terminal history seed transfer");
            };
            if transfer.owner_client_id != connection.client_id {
                return DispatchOutcome::error(
                    "Terminal history seed transfer belongs to another client",
                );
            }
            if transfer.chunk_count > 0 && transfer.chunks.len() != transfer.chunk_count as usize {
                return DispatchOutcome::error("Terminal history seed transfer is incomplete");
            }
            if transfer.code_units > MAX_SEED_TRANSFER_BYTES as u64 {
                return DispatchOutcome::error("Terminal history seed transfer exceeds limits");
            }
            transfer.finished = true;
            DispatchOutcome::ok(json!({}))
        }
        "abortHistorySeedTransfer" => {
            if let Ok(transfer_id) = required_string(payload, "transferId") {
                let mut transfers = lock_or_recover(&state.seed_transfers);
                if transfers
                    .get(&transfer_id)
                    .is_some_and(|transfer| transfer.owner_client_id == connection.client_id)
                {
                    transfers.remove(&transfer_id);
                }
            }
            DispatchOutcome::ok(json!({}))
        }
        "ping" => DispatchOutcome::ok(json!({ "pong": true })),
        "ptySpawnHealth" => match spawn_pty_health_probe() {
            Ok(()) => DispatchOutcome::ok(json!({
                "healthy": true,
                "coverage": "pty-spawn",
            })),
            Err(err) => DispatchOutcome::error(err),
        },
        "asyncIoHealth" => DispatchOutcome::ok(json!({ "state": "healthy", "pendingMs": 0 })),
        "systemResolverHealth" => DispatchOutcome::ok(json!({ "health": "healthy" })),
        "fullDiskAccessStatus" => DispatchOutcome::ok(json!({ "status": "unsupported" })),
        "terminalLimitStatus" => {
            let max_terminals = state.max_terminals.load(Ordering::SeqCst);
            DispatchOutcome::ok(json!({
                "maxTerminals": max_terminals,
                "systemPtyLimit": Value::Null,
                "source": "default",
                "editable": true,
                "daemonNonce": state.launch_nonce,
            }))
        }
        "setTerminalLimit" => {
            let Some(max_terminals) = payload.get("maxTerminals").and_then(Value::as_u64) else {
                return DispatchOutcome::error("Missing or invalid maxTerminals");
            };
            if !(1..=DEFAULT_MAX_TERMINALS).contains(&max_terminals) {
                return DispatchOutcome::error("maxTerminals out of range");
            }
            if let Some(nonce) = payload.get("daemonNonce").and_then(Value::as_str)
                && nonce != state.launch_nonce
            {
                return DispatchOutcome::error(
                    "Terminal host changed. Refresh the setting and try again.",
                );
            }
            state.max_terminals.store(max_terminals, Ordering::SeqCst);
            DispatchOutcome::ok(json!({
                "maxTerminals": max_terminals,
                "systemPtyLimit": Value::Null,
                "source": "saved",
                "editable": true,
                "daemonNonce": state.launch_nonce,
            }))
        }
        "shutdownIfIdle" => {
            let idle = state.live_session_count() == 0 && state.authenticated_pair_count() == 1;
            if idle {
                DispatchOutcome::shutdown(json!({ "retiring": true }))
            } else {
                DispatchOutcome::ok(json!({ "retiring": false }))
            }
        }
        "shutdown" => {
            state.log_event(
                "shutdown",
                json!({
                    "reason": "rpc",
                    "killSessions": bool_field(payload, "killSessions"),
                }),
            );
            DispatchOutcome::shutdown(json!({}))
        }
        other => DispatchOutcome::error(format!("Unknown request type: {other}")),
    }
}

fn schedule_shutdown(state: Arc<DaemonState>, outbox: Arc<Outbox>) {
    let thread_state = Arc::clone(&state);
    let spawn_result = std::thread::Builder::new()
        .name("tavro-daemon-shutdown".to_string())
        .spawn(move || {
            let _ = outbox.wait_drained(Duration::from_millis(500));
            thread_state.request_shutdown();
        });
    if spawn_result.is_err() {
        state.request_shutdown();
    }
}

fn cleanup_connection(state: &DaemonState, connection: &Arc<Connection>) {
    connection.closed.store(true, Ordering::SeqCst);
    connection.outbox.close();
    let (was_current, sibling) = state.remove_connection(connection);
    if was_current {
        if let Some(sibling) = sibling {
            terminate_connection(&sibling);
        }
        state.detach_client_sessions(&connection.client_id);
        state.clear_seed_transfers_for_client(&connection.client_id);
    }
}

fn hello_response(state: &DaemonState, role: Role, requested_binary: bool) -> Value {
    let mut response = Map::new();
    response.insert("type".to_string(), Value::String("hello".to_string()));
    response.insert("ok".to_string(), Value::Bool(true));
    if role == Role::Stream && requested_binary {
        response.insert(
            "streamFraming".to_string(),
            Value::String("binary-v1".to_string()),
        );
    }
    response.insert(
        "resizeModel".to_string(),
        Value::String("conpty-viewport-v1".to_string()),
    );
    response.insert("daemonIdentity".to_string(), state.identity_json());
    Value::Object(response)
}

fn handle_connection(state: Arc<DaemonState>, stream: UnixStream) -> io::Result<()> {
    stream.set_nonblocking(false)?;
    stream.set_read_timeout(Some(Duration::from_secs(10)))?;
    let mut writer_stream = stream.try_clone()?;
    let mut reader = BufReader::new(stream);
    let first = read_bounded_line(&mut reader, MAX_LINE_BYTES)?;
    let hello_bytes = match first {
        BoundedLine::Line(bytes) => bytes,
        BoundedLine::Eof => return Ok(()),
        BoundedLine::TooLong => {
            let error = json!({ "type": "hello", "ok": false, "error": "Expected hello" });
            let _ = writer_stream.write_all(&encode_ndjson_line(&error));
            return Ok(());
        }
    };
    let Some(hello) = parse_json_line(&hello_bytes) else {
        let error = json!({ "type": "hello", "ok": false, "error": "Expected hello" });
        let _ = writer_stream.write_all(&encode_ndjson_line(&error));
        return Ok(());
    };
    if hello.get("type").and_then(Value::as_str) != Some("hello") {
        let error = json!({ "type": "hello", "ok": false, "error": "Expected hello" });
        let _ = writer_stream.write_all(&encode_ndjson_line(&error));
        return Ok(());
    }
    let version = hello.get("version").and_then(Value::as_u64).unwrap_or(0);
    if version != u64::from(state.protocol_version) {
        let error = json!({ "type": "hello", "ok": false, "error": "Protocol version mismatch" });
        let _ = writer_stream.write_all(&encode_ndjson_line(&error));
        return Ok(());
    }
    let token = hello.get("token").and_then(Value::as_str).unwrap_or("");
    if !constant_time_eq(token.as_bytes(), state.token.as_bytes()) {
        let error = json!({ "type": "hello", "ok": false, "error": "Invalid token" });
        let _ = writer_stream.write_all(&encode_ndjson_line(&error));
        return Ok(());
    }
    let client_id = hello
        .get("clientId")
        .and_then(Value::as_str)
        .unwrap_or("")
        .to_string();
    if client_id.is_empty() || client_id.len() > 512 {
        let error = json!({ "type": "hello", "ok": false, "error": "Invalid clientId" });
        let _ = writer_stream.write_all(&encode_ndjson_line(&error));
        return Ok(());
    }
    let role_name = hello.get("role").and_then(Value::as_str).unwrap_or("");
    let role = match role_name {
        "control" => Role::Control,
        "stream" => Role::Stream,
        _ => {
            let error = json!({ "type": "hello", "ok": false, "error": "Invalid role" });
            let _ = writer_stream.write_all(&encode_ndjson_line(&error));
            return Ok(());
        }
    };
    let requested_binary = role == Role::Stream
        && hello.get("streamFraming").and_then(Value::as_str) == Some("binary-v1");
    let framing = if requested_binary {
        Framing::BinaryV1
    } else {
        Framing::Ndjson
    };
    let response = hello_response(&state, role, requested_binary);
    writer_stream.write_all(&encode_ndjson_line(&response))?;
    let _ = writer_stream.set_read_timeout(None);

    let shutdown_handle = writer_stream.try_clone()?;
    let connection = Arc::new(Connection {
        id: state.next_connection_id(),
        client_id: client_id.clone(),
        role,
        framing,
        outbox: Arc::new(Outbox::new()),
        shutdown_handle,
        closed: AtomicBool::new(false),
    });

    if role == Role::Control {
        if let Some(previous) = state.register_control(Arc::clone(&connection)) {
            terminate_connection(&previous);
        }
    } else {
        match state.register_stream(Arc::clone(&connection)) {
            Ok(Some(previous)) => terminate_connection(&previous),
            Ok(None) => {}
            Err(()) => {
                return Ok(());
            }
        }
        state.log_event(
            "client-hello-accepted",
            json!({ "role": "stream", "clientId": client_id, "framing": if requested_binary { "binary-v1" } else { "ndjson" } }),
        );
    }
    if role == Role::Control {
        state.log_event(
            "client-hello-accepted",
            json!({ "role": "control", "clientId": client_id }),
        );
    }

    let writer_outbox = Arc::clone(&connection.outbox);
    let writer_handle = std::thread::Builder::new()
        .name(format!("tavro-daemon-writer-{client_id}"))
        .spawn(move || writer_loop(writer_stream, writer_outbox));
    if let Err(err) = writer_handle {
        state.log_event(
            "connection-writer-failed",
            json!({ "error": err.to_string() }),
        );
        cleanup_connection(&state, &connection);
        return Ok(());
    }

    let result = if role == Role::Control {
        loop {
            if connection.closed.load(Ordering::SeqCst) || state.shutdown.load(Ordering::SeqCst) {
                break;
            }
            match read_bounded_line(&mut reader, MAX_LINE_BYTES) {
                Ok(BoundedLine::Eof) => break,
                Ok(BoundedLine::TooLong) => break,
                Ok(BoundedLine::Line(bytes)) => {
                    let Some(request) = parse_json_line(&bytes) else {
                        continue;
                    };
                    let Some(id) = request.get("id").and_then(Value::as_str) else {
                        continue;
                    };
                    let Some(request_type) = request.get("type").and_then(Value::as_str) else {
                        continue;
                    };
                    let payload = request.get("payload").cloned().unwrap_or(Value::Null);
                    let outcome = dispatch_request(&state, &connection, request_type, &payload);
                    let notification = id.starts_with("notify_");
                    if !notification {
                        let response = match outcome.payload {
                            Ok(payload) => json!({
                                "id": id,
                                "ok": true,
                                "payload": payload,
                            }),
                            Err(error) => json!({
                                "id": id,
                                "ok": false,
                                "error": error,
                            }),
                        };
                        send_ndjson_value(&connection, &response);
                    }
                    if outcome.post == PostAction::Shutdown {
                        schedule_shutdown(Arc::clone(&state), Arc::clone(&connection.outbox));
                        break;
                    }
                }
                Err(_) => break,
            }
        }
        io::Result::Ok(())
    } else {
        let mut scratch = [0u8; 4096];
        let mut inner = reader.get_ref();
        loop {
            if connection.closed.load(Ordering::SeqCst) || state.shutdown.load(Ordering::SeqCst) {
                break;
            }
            match inner.read(&mut scratch) {
                Ok(0) => break,
                Ok(_) => continue,
                Err(err) if err.kind() == io::ErrorKind::Interrupted => continue,
                Err(err)
                    if err.kind() == io::ErrorKind::WouldBlock
                        || err.kind() == io::ErrorKind::TimedOut =>
                {
                    if connection.closed.load(Ordering::SeqCst) {
                        break;
                    }
                    continue;
                }
                Err(_) => break,
            }
        }
        io::Result::Ok(())
    };
    cleanup_connection(&state, &connection);
    result
}

fn dispatch_connection(state: Arc<DaemonState>, stream: UnixStream) {
    let active = state.active_connections.fetch_add(1, Ordering::SeqCst) + 1;
    if active > MAX_CONNECTIONS {
        state.active_connections.fetch_sub(1, Ordering::SeqCst);
        return;
    }
    let thread_state = Arc::clone(&state);
    let spawn_result = std::thread::Builder::new()
        .name("tavro-daemon-connection".to_string())
        .spawn(move || {
            if let Err(err) = handle_connection(Arc::clone(&thread_state), stream) {
                thread_state.log_event(
                    "client-connection-failed",
                    json!({ "error": err.to_string() }),
                );
            }
            thread_state
                .active_connections
                .fetch_sub(1, Ordering::SeqCst);
        });
    if spawn_result.is_err() {
        state.active_connections.fetch_sub(1, Ordering::SeqCst);
    }
}

fn stop_all_sessions(state: &DaemonState) {
    let initial: Vec<Arc<Session>> = {
        let sessions = lock_or_recover(&state.sessions);
        sessions.values().cloned().collect()
    };
    if initial.is_empty() {
        return;
    }
    for session in &initial {
        session.termination_requested.store(true, Ordering::SeqCst);
        let _ = signal_session_process(session, libc::SIGTERM);
    }
    let graceful_deadline = Instant::now() + Duration::from_millis(800);
    loop {
        if lock_or_recover(&state.sessions).is_empty() || Instant::now() >= graceful_deadline {
            break;
        }
        std::thread::sleep(Duration::from_millis(20));
    }
    let remaining: Vec<Arc<Session>> = {
        let sessions = lock_or_recover(&state.sessions);
        sessions.values().cloned().collect()
    };
    for session in &remaining {
        let _ = signal_session_process(session, libc::SIGKILL);
    }
    let forced_deadline = Instant::now() + Duration::from_secs(3);
    loop {
        if lock_or_recover(&state.sessions).is_empty() || Instant::now() >= forced_deadline {
            break;
        }
        let still_alive: Vec<Arc<Session>> = {
            let sessions = lock_or_recover(&state.sessions);
            sessions.values().cloned().collect()
        };
        for session in still_alive {
            let _ = signal_session_process(&session, libc::SIGKILL);
        }
        std::thread::sleep(Duration::from_millis(20));
    }
    // Ask leftover reader threads to stop; never close their fd without joining them.
    let leftover: Vec<Arc<Session>> = {
        let sessions = lock_or_recover(&state.sessions);
        sessions.values().cloned().collect()
    };
    for session in leftover {
        session.reader_stop.store(true, Ordering::SeqCst);
        session.set_paused(false);
    }
}

fn close_all_connections(state: &DaemonState) {
    let connections: Vec<Arc<Connection>> = {
        let clients = lock_or_recover(&state.clients);
        let mut result = Vec::new();
        for pair in clients.values() {
            if let Some(control) = &pair.control {
                result.push(Arc::clone(control));
            }
            if let Some(stream) = &pair.stream {
                result.push(Arc::clone(stream));
            }
        }
        result
    };
    for connection in connections {
        terminate_connection(&connection);
    }
}

fn cleanup_artifacts(
    args: &TerminalDaemonArgs,
    token: &str,
    launch_nonce: &str,
    socket_identity: Option<DaemonSocketIdentity>,
) {
    unlink_owned_socket(&args.socket_path, socket_identity);
    unlink_owned_token(&args.token_path, token);
    if let Some(pid_path) = args.pid_record.as_deref() {
        unlink_owned_pid_record(pid_path, std::process::id(), launch_nonce);
    }
}

pub fn run_terminal_daemon(args: TerminalDaemonArgs) -> Result<(), String> {
    install_signal_handlers();
    let started = Instant::now();
    let started_at_ms = now_ms() - started.elapsed().as_millis() as i64;
    if args.pid_record.is_some() != args.launch_nonce.is_some() {
        return Err(
            "Daemon PID record path and launch nonce must be provided together".to_string(),
        );
    }
    ensure_private_endpoint_parent(&args.socket_path)?;
    let launch_nonce = args.launch_nonce.clone().unwrap_or_else(random_uuid_v4);
    let token = random_uuid_v4();
    let log = DaemonLog::open(std::process::id(), args.log_file.as_deref());
    log.log(
        "startup",
        json!({
            "protocolVersion": TERMINAL_DAEMON_PROTOCOL_VERSION,
            "socketPath": yaml_escape_path(&args.socket_path),
        }),
    );
    let bind_path = get_daemon_socket_bind_path(&args.socket_path);
    let listener = UnixListener::bind(&bind_path)
        .map_err(|err| format!("Cannot bind daemon socket {}: {err}", bind_path.display()))?;
    let _ = fs::set_permissions(&bind_path, fs::Permissions::from_mode(0o600));
    let publish_outcome = match publish_daemon_endpoint(&bind_path, &args.socket_path, 500) {
        Ok(outcome) => outcome,
        Err(err) => {
            let _ = fs::remove_file(&bind_path);
            return Err(format!("Cannot publish daemon endpoint: {err}"));
        }
    };
    let socket_identity = match publish_outcome {
        DaemonEndpointPublishOutcome::Published { identity } => identity,
        DaemonEndpointPublishOutcome::Occupied => {
            let _ = fs::remove_file(&bind_path);
            if args.ready_stdout {
                println!(
                    "{}",
                    json!({ "type": "endpoint-unavailable", "reason": "occupied" })
                );
                let _ = io::stdout().flush();
            }
            // SAFETY: immediate process exit; no other threads are running yet.
            unsafe { libc::_exit(DAEMON_EXIT_ENDPOINT_OCCUPIED) };
        }
        other => {
            let _ = fs::remove_file(&bind_path);
            let reason = match other {
                DaemonEndpointPublishOutcome::Lost => "lost",
                DaemonEndpointPublishOutcome::Inconclusive => "inconclusive",
                _ => "unavailable",
            };
            if args.ready_stdout {
                println!(
                    "{}",
                    json!({ "type": "endpoint-unavailable", "reason": reason })
                );
                let _ = io::stdout().flush();
            }
            return Err(format!("Daemon endpoint unavailable: {reason}"));
        }
    };
    if let Some(pid_path) = args.pid_record.as_deref() {
        let record = pid_record_json(std::process::id(), started_at_ms, &args, &launch_nonce);
        if let Err(err) = publish_pid_record(pid_path, &record) {
            let _ = fs::remove_file(&bind_path);
            cleanup_artifacts(&args, &token, &launch_nonce, socket_identity);
            return Err(err);
        }
    }
    if let Err(err) = atomic_write_private_file(&args.token_path, &token, "daemon token") {
        cleanup_artifacts(&args, &token, &launch_nonce, socket_identity);
        return Err(err);
    }
    if args.ready_stdout {
        println!(
            "{}",
            json!({
                "type": "ready",
                "pid": std::process::id(),
                "startedAtMs": started_at_ms,
                "launchNonce": launch_nonce,
            })
        );
        let _ = io::stdout().flush();
    }
    log.log("ready", json!({}));

    let state = Arc::new(DaemonState {
        token,
        protocol_version: TERMINAL_DAEMON_PROTOCOL_VERSION,
        launch_nonce,
        started_at_ms,
        entry_path: args.entry_path.clone().filter(|value| !value.is_empty()),
        app_version: args.app_version.clone().filter(|value| !value.is_empty()),
        spawner_exec_path: args
            .spawner_exec_path
            .clone()
            .filter(|value| !value.is_empty()),
        pid: std::process::id(),
        sessions: Mutex::new(HashMap::new()),
        clients: Mutex::new(HashMap::new()),
        active_connections: AtomicUsize::new(0),
        shutdown: AtomicBool::new(false),
        log,
        seed_transfers: Mutex::new(HashMap::new()),
        create_lock: Mutex::new(()),
        max_terminals: AtomicU64::new(DEFAULT_MAX_TERMINALS),
        next_connection_id: AtomicU64::new(0),
    });
    let _ = listener.set_nonblocking(true);
    while !PROCESS_SHUTDOWN_SIGNAL.load(Ordering::SeqCst) && !state.shutdown.load(Ordering::SeqCst)
    {
        let mut poll_fd = libc::pollfd {
            fd: listener.as_raw_fd(),
            events: libc::POLLIN,
            revents: 0,
        };
        // SAFETY: poll reads one valid pollfd referencing our listener fd.
        let ready = unsafe { libc::poll(&mut poll_fd, 1, 100) };
        if ready < 0 {
            let err = io::Error::last_os_error().raw_os_error();
            if err == Some(libc::EINTR) {
                continue;
            }
            break;
        }
        if ready == 0 {
            continue;
        }
        if (poll_fd.revents & libc::POLLIN) != 0 {
            loop {
                match listener.accept() {
                    Ok((stream, _)) => dispatch_connection(Arc::clone(&state), stream),
                    Err(err) if err.kind() == io::ErrorKind::WouldBlock => break,
                    Err(err) if err.kind() == io::ErrorKind::Interrupted => continue,
                    Err(_) => break,
                }
            }
        }
    }
    state.log_event("shutdown", json!({ "reason": "exit" }));
    drop(listener);
    close_all_connections(&state);
    stop_all_sessions(&state);
    cleanup_artifacts(&args, &state.token, &state.launch_nonce, socket_identity);
    state.log.close();
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn outbox_rejects_frames_past_bound_without_blocking() {
        let outbox = Outbox::new();
        assert!(outbox.push(vec![0u8; 1024 * 1024]));
        assert!(!outbox.push(vec![0u8; 2 * 1024 * 1024]));
        let state = lock_or_recover(&outbox.state);
        assert!(state.closed);
        assert!(state.overflowed);
        assert_eq!(state.queued_bytes, 0);
    }

    #[test]
    fn pending_output_is_bounded_and_marks_overflow() {
        let mut pending = PendingOutput::new();
        pending.push(PendingRecord::Output("a".repeat(MAX_PENDING_OUTPUT_BYTES)));
        pending.push(PendingRecord::Output("b".to_string()));
        assert!(pending.overflowed);
        assert!(pending.records.is_empty());
        assert_eq!(pending.bytes, 0);
    }

    #[test]
    fn binary_data_frame_layout_matches_negotiated_protocol() {
        let frame = encode_binary_data_frame("session-1", "hello").expect("frame");
        assert_eq!(frame[0], 2);
        let body_len = u32::from_be_bytes([frame[1], frame[2], frame[3], frame[4]]) as usize;
        assert_eq!(frame.len(), 5 + body_len);
        let meta_len = u16::from_be_bytes([frame[5], frame[6]]) as usize;
        let meta = std::str::from_utf8(&frame[7..7 + meta_len]).expect("meta utf8");
        assert!(meta.contains("\"event\":\"data\""));
        assert_eq!(&frame[7 + meta_len..], b"hello");
    }

    fn test_state() -> DaemonState {
        DaemonState {
            token: "token".to_string(),
            protocol_version: TERMINAL_DAEMON_PROTOCOL_VERSION,
            launch_nonce: "nonce".to_string(),
            started_at_ms: 1,
            entry_path: None,
            app_version: None,
            spawner_exec_path: None,
            pid: 1,
            sessions: Mutex::new(HashMap::new()),
            clients: Mutex::new(HashMap::new()),
            active_connections: AtomicUsize::new(0),
            shutdown: AtomicBool::new(false),
            log: DaemonLog::open(1, None),
            seed_transfers: Mutex::new(HashMap::new()),
            create_lock: Mutex::new(()),
            max_terminals: AtomicU64::new(DEFAULT_MAX_TERMINALS),
            next_connection_id: AtomicU64::new(0),
        }
    }

    #[test]
    fn atomic_private_writes_replace_stale_files_and_reject_symlinks() {
        use std::os::unix::fs::{PermissionsExt, symlink};
        let dir = tempfile::tempdir().expect("tempdir");
        let private = dir.path().join("private");
        fs::create_dir(&private).expect("create private dir");
        fs::set_permissions(&private, fs::Permissions::from_mode(0o700)).expect("chmod private");
        let pid_path = private.join("daemon.pid");
        let token_path = private.join("daemon.token");
        fs::write(&pid_path, "{\"pid\":999999,\"launchNonce\":\"stale\"}").expect("stale pid");
        fs::write(&token_path, "stale-token").expect("stale token");
        let record = json!({ "pid": 42, "launchNonce": "fresh" });
        publish_pid_record(&pid_path, &record).expect("publish pid");
        atomic_write_private_file(&token_path, "fresh-token", "daemon token")
            .expect("publish token");
        let parsed: Value = serde_json::from_str(&fs::read_to_string(&pid_path).expect("read pid"))
            .expect("parse pid");
        assert_eq!(parsed.get("pid").and_then(Value::as_u64), Some(42));
        assert_eq!(
            parsed.get("launchNonce").and_then(Value::as_str),
            Some("fresh")
        );
        assert_eq!(
            fs::read_to_string(&token_path).expect("read token"),
            "fresh-token"
        );
        assert_eq!(
            fs::metadata(&pid_path)
                .expect("pid meta")
                .permissions()
                .mode()
                & 0o777,
            0o600
        );
        assert_eq!(
            fs::metadata(&token_path)
                .expect("token meta")
                .permissions()
                .mode()
                & 0o777,
            0o600
        );
        let names: Vec<String> = fs::read_dir(&private)
            .expect("read private")
            .filter_map(|entry| entry.ok())
            .map(|entry| entry.file_name().to_string_lossy().into_owned())
            .collect();
        assert_eq!(names.len(), 2);

        let real_target = private.join("real");
        fs::write(&real_target, "keep").expect("write target");
        let link = private.join("link");
        symlink(&real_target, &link).expect("symlink");
        let link_error = atomic_write_private_file(&link, "new", "token").expect_err("symlink");
        assert!(link_error.contains("symbolic link"));
        assert_eq!(
            fs::read_to_string(&real_target).expect("target intact"),
            "keep"
        );

        let public = dir.path().join("public");
        fs::create_dir(&public).expect("create public");
        fs::set_permissions(&public, fs::Permissions::from_mode(0o777)).expect("chmod public");
        let public_error = atomic_write_private_file(&public.join("token"), "new", "token")
            .expect_err("public dir");
        assert!(public_error.contains("not a private directory"));
    }

    #[test]
    fn identity_never_advertises_provider_spawn() {
        let state = test_state();
        let identity = state.identity_json();
        assert_eq!(
            identity.get("providerSpawn").and_then(Value::as_bool),
            Some(false)
        );
    }

    #[test]
    fn disconnect_cleanup_removes_only_that_clients_seed_transfers() {
        let state = test_state();
        {
            let mut transfers = lock_or_recover(&state.seed_transfers);
            for (id, owner) in [("a", "client-1"), ("b", "client-2"), ("c", "client-1")] {
                transfers.insert(
                    id.to_string(),
                    SeedTransfer {
                        owner_client_id: owner.to_string(),
                        chunks: BTreeMap::new(),
                        total_bytes: 0,
                        code_units: 0,
                        chunk_count: 0,
                        finished: false,
                    },
                );
            }
        }
        state.clear_seed_transfers_for_client("client-1");
        let transfers = lock_or_recover(&state.seed_transfers);
        assert_eq!(transfers.len(), 1);
        assert!(transfers.contains_key("b"));
    }
}
