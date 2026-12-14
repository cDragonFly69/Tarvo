use crate::watcher_ops::{
    RootPathRewriter, WatcherSubscribeOptions, with_macos_protected_watch_exclusions,
};
use regex::Regex;
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::fs;
use std::io::{self, BufRead, Write};
use std::path::{Component, Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{self, RecvTimeoutError, SyncSender, TrySendError};
use std::sync::{Arc, Mutex};
use std::thread::{self, JoinHandle};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

pub const MAX_FILE_WATCH_SUBSCRIPTIONS: usize = 64;
const EVENT_QUEUE_CAPACITY: usize = 1024;
const DEFAULT_MAX_PENDING_EVENTS: usize = 5_000;
const MAX_PENDING_EVENTS_HARD: usize = 20_000;
const MAX_GLOBAL_WATCH_FDS: usize = 16_384;
const MAX_SUBSCRIPTION_WATCH_FDS: usize = 4_096;
const FD_BUDGET_RESERVE: usize = 512;
const DEBOUNCE_WINDOW: Duration = Duration::from_millis(20);
const OVERFLOW_COALESCE_WINDOW: Duration = Duration::from_millis(200);
const LOOP_TICK: Duration = Duration::from_millis(5);
const SHALLOW_POLL_INTERVAL: Duration = Duration::from_millis(50);
#[cfg(any(not(target_os = "macos"), test))]
const SNAPSHOT_POLL_INTERVAL: Duration = Duration::from_millis(100);
const CANARY_INTERVAL: Duration = Duration::from_secs(10);
const CANARY_TIMEOUT: Duration = Duration::from_secs(5);
#[cfg(any(not(target_os = "macos"), test))]
const MAX_SNAPSHOT_ENTRIES: usize = 100_000;

#[derive(Debug, Deserialize)]
#[serde(tag = "op", rename_all = "kebab-case")]
enum HostMessage {
    Subscribe {
        id: u64,
        dir: String,
        #[serde(default)]
        opts: WatcherSubscribeOptions,
        delivery: Option<DeliveryOptions>,
    },
    Unsubscribe {
        id: u64,
    },
    CancelSubscribe {
        id: u64,
    },
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
struct DeliveryOptions {
    #[serde(default)]
    include_directory_metadata: bool,
    max_events_per_batch: Option<usize>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum WireKind {
    Create,
    Update,
    Delete,
}

impl WireKind {
    fn as_str(self) -> &'static str {
        match self {
            Self::Create => "create",
            Self::Update => "update",
            Self::Delete => "delete",
        }
    }
}

#[derive(Debug, Clone)]
struct RawWatchEvent {
    path: String,
    kind: WireKind,
    is_dir_hint: Option<bool>,
}

#[derive(Debug, Serialize)]
struct WireEvent {
    #[serde(rename = "type")]
    event_type: &'static str,
    path: String,
    #[serde(rename = "isDirectory", skip_serializing_if = "Option::is_none")]
    is_directory: Option<bool>,
}

#[derive(Debug, Serialize)]
struct OutSimple {
    op: &'static str,
    id: u64,
}

#[derive(Debug, Serialize)]
struct OutMessage {
    op: &'static str,
    id: u64,
    message: String,
}

#[derive(Debug, Serialize)]
struct OutEvents<'a> {
    op: &'static str,
    id: u64,
    events: &'a [WireEvent],
}

#[derive(Debug, Serialize)]
struct OutHealth {
    op: &'static str,
    state: &'static str,
}

#[derive(Debug, Default)]
struct SubscriptionFlags {
    overflow: AtomicBool,
    root_deleted: AtomicBool,
}

#[derive(Debug, Clone)]
struct IgnoreRules {
    root: PathBuf,
    names: HashSet<String>,
    ignore_paths: Vec<PathBuf>,
    globs: Vec<Regex>,
}

fn strip_verbatim_prefix(path: PathBuf) -> PathBuf {
    #[cfg(windows)]
    {
        let text = path.to_string_lossy();
        if let Some(stripped) = text.strip_prefix(r"\\?\") {
            return PathBuf::from(stripped);
        }
    }
    path
}

fn normalize_ignore_path(path: PathBuf) -> PathBuf {
    match fs::canonicalize(&path) {
        Ok(canonical) => strip_verbatim_prefix(canonical),
        Err(_) => path,
    }
}

impl IgnoreRules {
    fn new(root: &str, opts: &WatcherSubscribeOptions) -> Result<Self, String> {
        let root_path = normalize_ignore_path(PathBuf::from(root));
        let mut names = HashSet::new();
        let mut ignore_paths = Vec::new();
        for value in opts.ignore.as_deref().unwrap_or(&[]) {
            let trimmed = value.trim();
            if trimmed.is_empty() {
                continue;
            }
            if Path::new(trimmed).is_absolute() || trimmed.contains('/') || trimmed.contains('\\') {
                let raw = PathBuf::from(trimmed);
                let full = if raw.is_absolute() {
                    raw
                } else {
                    root_path.join(raw)
                };
                ignore_paths.push(normalize_ignore_path(full));
            } else {
                names.insert(trimmed.to_string());
            }
        }
        for value in opts.ignore_paths.as_deref().unwrap_or(&[]) {
            if value.is_empty() {
                continue;
            }
            let raw = PathBuf::from(value);
            let full = if raw.is_absolute() {
                raw
            } else {
                root_path.join(raw)
            };
            ignore_paths.push(normalize_ignore_path(full));
        }
        let mut globs = Vec::new();
        for pattern in opts.ignore_globs.as_deref().unwrap_or(&[]) {
            let compiled = Regex::new(pattern)
                .map_err(|error| format!("invalid ignoreGlobs pattern: {error}"))?;
            globs.push(compiled);
        }
        Ok(Self {
            root: root_path,
            names,
            ignore_paths,
            globs,
        })
    }

    fn is_ignored(&self, path: &str) -> bool {
        let candidate = Path::new(path);
        for ignored in &self.ignore_paths {
            if candidate.starts_with(ignored) {
                return true;
            }
        }
        let relative = match candidate.strip_prefix(&self.root) {
            Ok(relative) => relative,
            Err(_) => return false,
        };
        let mut normalized = Vec::new();
        for component in relative.components() {
            let text = component.as_os_str().to_string_lossy();
            if text.is_empty() {
                continue;
            }
            if self.names.contains(text.as_ref()) {
                return true;
            }
            normalized.push(text);
        }
        if normalized.is_empty() {
            return true;
        }
        let joined = normalized.join("/");
        self.globs.iter().any(|regex| regex.is_match(&joined))
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct FdBudgetLimits {
    global: usize,
    per_subscription: usize,
}

impl FdBudgetLimits {
    fn from_rlimit(soft_limit: u64, current_open_fds: usize) -> Self {
        let reserved = (FD_BUDGET_RESERVE.saturating_add(current_open_fds)) as u64;
        let usable = soft_limit
            .saturating_sub(reserved)
            .min(usize::MAX as u64) as usize;
        let global = usable.min(MAX_GLOBAL_WATCH_FDS);
        let per_subscription = if global == 0 {
            0
        } else if global < 64 {
            global
        } else {
            (global / 4)
                .clamp(64, MAX_SUBSCRIPTION_WATCH_FDS)
                .min(global)
        };
        Self {
            global,
            per_subscription,
        }
    }

    fn detect() -> Self {
        #[cfg(unix)]
        {
            let mut limit = libc::rlimit {
                rlim_cur: 0,
                rlim_max: 0,
            };
            #[allow(clippy::unnecessary_cast)]
            let soft = if unsafe { libc::getrlimit(libc::RLIMIT_NOFILE, &mut limit) } == 0 {
                limit.rlim_cur as u64
            } else {
                (MAX_GLOBAL_WATCH_FDS + FD_BUDGET_RESERVE) as u64
            };
            Self::from_rlimit(soft, count_open_fds())
        }
        #[cfg(not(unix))]
        {
            Self {
                global: MAX_GLOBAL_WATCH_FDS,
                per_subscription: MAX_SUBSCRIPTION_WATCH_FDS,
            }
        }
    }
}

#[cfg(unix)]
fn count_open_fds() -> usize {
    for directory in ["/dev/fd", "/proc/self/fd"] {
        if let Ok(entries) = fs::read_dir(directory) {
            return entries.count().saturating_sub(1);
        }
    }
    0
}

#[derive(Debug, Default)]
struct FdBudgetState {
    used: usize,
    peak: usize,
}

#[derive(Debug)]
struct FdBudget {
    limits: FdBudgetLimits,
    state: Mutex<FdBudgetState>,
}

impl FdBudget {
    fn new(limits: FdBudgetLimits) -> Self {
        Self {
            limits,
            state: Mutex::new(FdBudgetState::default()),
        }
    }

    fn try_acquire(&self, subscription_fds: &mut usize) -> bool {
        if *subscription_fds >= self.limits.per_subscription {
            return false;
        }
        let mut state = self.state.lock().unwrap_or_else(|error| error.into_inner());
        if state.used >= self.limits.global {
            return false;
        }
        state.used += 1;
        state.peak = state.peak.max(state.used);
        *subscription_fds += 1;
        true
    }

    fn release(&self, subscription_fds: &mut usize) {
        if *subscription_fds == 0 {
            return;
        }
        *subscription_fds -= 1;
        let mut state = self.state.lock().unwrap_or_else(|error| error.into_inner());
        state.used = state.used.saturating_sub(1);
    }

    #[cfg(test)]
    fn used_global(&self) -> usize {
        self.state.lock().unwrap_or_else(|error| error.into_inner()).used
    }

    #[cfg(test)]
    fn peak_used(&self) -> usize {
        self.state.lock().unwrap_or_else(|error| error.into_inner()).peak
    }
}

#[derive(Debug, Clone)]
enum BackendEventKind {
    Create,
    Update,
    Delete,
    #[cfg_attr(target_os = "macos", allow(dead_code))]
    Rescan,
    RootChanged,
}

#[derive(Debug, Clone)]
struct BackendEvent {
    path: String,
    kind: BackendEventKind,
    is_dir: Option<bool>,
}

type EmitEvents = Arc<dyn Fn(Vec<BackendEvent>) + Send + Sync + 'static>;

#[derive(Debug, Clone, PartialEq, Eq)]
struct FileStamp {
    is_dir: bool,
    len: u64,
    modified: Option<SystemTime>,
    #[cfg(unix)]
    dev: u64,
    #[cfg(unix)]
    ino: u64,
}

impl FileStamp {
    fn read(path: &Path) -> Option<Self> {
        let metadata = fs::symlink_metadata(path).ok()?;
        #[cfg(unix)]
        {
            use std::os::unix::fs::MetadataExt;
            Some(Self {
                is_dir: metadata.is_dir(),
                len: metadata.len(),
                modified: metadata.modified().ok(),
                dev: metadata.dev(),
                ino: metadata.ino(),
            })
        }
        #[cfg(not(unix))]
        {
            Some(Self {
                is_dir: metadata.is_dir(),
                len: metadata.len(),
                modified: metadata.modified().ok(),
            })
        }
    }
}

struct RecursiveWatcher {
    #[cfg(target_os = "macos")]
    _inner: kqueue_backend::KqueueWatcher,
    #[cfg(not(target_os = "macos"))]
    _inner: snapshot_backend::SnapshotWatcher,
}

impl RecursiveWatcher {
    fn start(
        root: &Path,
        ignore: Option<Arc<IgnoreRules>>,
        emit: EmitEvents,
        budget: Arc<FdBudget>,
    ) -> Result<Self, String> {
        #[cfg(target_os = "macos")]
        {
            Ok(Self {
                _inner: kqueue_backend::KqueueWatcher::start(root, ignore, emit, budget)?,
            })
        }
        #[cfg(not(target_os = "macos"))]
        {
            Ok(Self {
                _inner: snapshot_backend::SnapshotWatcher::start(root, ignore, emit, budget)?,
            })
        }
    }
}

struct ShallowWatcher {
    stop: Option<mpsc::Sender<()>>,
    join: Option<JoinHandle<()>>,
}

impl ShallowWatcher {
    fn start(
        watch_root: &str,
        requested_dir: &str,
        include: &[String],
        emit_events: EmitEvents,
    ) -> Result<Self, String> {
        let root_path = PathBuf::from(watch_root);
        let root_metadata = fs::symlink_metadata(&root_path)
            .map_err(|error| format!("cannot access watcher root {requested_dir}: {error}"))?;
        if !root_metadata.file_type().is_dir() {
            return Err(format!("Shallow watcher root is not a directory: {requested_dir}"));
        }
        let targets = resolve_shallow_targets(&root_path, requested_dir, include)?;
        let mut stamps: Vec<Option<FileStamp>> = targets
            .iter()
            .map(|target| FileStamp::read(target))
            .collect();
        let (stop_tx, stop_rx) = mpsc::channel::<()>();
        let watch_root_owned = watch_root.to_string();
        let join = thread::spawn(move || {
            loop {
                match stop_rx.recv_timeout(SHALLOW_POLL_INTERVAL) {
                    Ok(()) | Err(RecvTimeoutError::Disconnected) => break,
                    Err(RecvTimeoutError::Timeout) => {}
                }
                let root_missing = match fs::symlink_metadata(&watch_root_owned) {
                    Ok(metadata) => !metadata.file_type().is_dir(),
                    Err(_) => true,
                };
                if root_missing {
                    emit_events(vec![BackendEvent {
                        path: watch_root_owned.clone(),
                        kind: BackendEventKind::RootChanged,
                        is_dir: None,
                    }]);
                    break;
                }
                let mut changed = Vec::new();
                for (target, previous) in targets.iter().zip(stamps.iter_mut()) {
                    let next = FileStamp::read(target);
                    if *previous == next {
                        continue;
                    }
                    *previous = next.clone();
                    let path = target.to_string_lossy().into_owned();
                    changed.push(BackendEvent {
                        path,
                        kind: BackendEventKind::Update,
                        is_dir: next.map(|stamp| stamp.is_dir),
                    });
                }
                if !changed.is_empty() {
                    emit_events(changed);
                }
            }
        });
        Ok(Self {
            stop: Some(stop_tx),
            join: Some(join),
        })
    }
}

fn resolve_shallow_targets(
    watch_root: &Path,
    requested_dir: &str,
    include: &[String],
) -> Result<Vec<PathBuf>, String> {
    let root_canonical = fs::canonicalize(watch_root)
        .map_err(|error| format!("cannot access watcher root {requested_dir}: {error}"))?;
    let mut targets = Vec::new();
    let mut seen = HashSet::new();
    for relative in include {
        let Some(path) = resolve_shallow_include(watch_root, &root_canonical, relative)? else {
            continue;
        };
        let key = path.to_string_lossy().into_owned();
        if seen.insert(key) {
            targets.push(path);
        }
    }
    Ok(targets)
}

fn resolve_shallow_include(
    root: &Path,
    root_canonical: &Path,
    relative: &str,
) -> Result<Option<PathBuf>, String> {
    if relative.starts_with('/')
        || relative.starts_with('\\')
        || Path::new(relative).is_absolute()
    {
        return Err(format!("shallow include must be relative: {relative}"));
    }
    let mut segments = Vec::new();
    for segment in relative.split(['/', '\\']) {
        if segment.is_empty() || segment == "." {
            continue;
        }
        if segment == ".." {
            return Err(format!(
                "shallow include contains parent directory traversal: {relative}"
            ));
        }
        if Path::new(segment)
            .components()
            .any(|component| !matches!(component, Component::Normal(_)))
        {
            return Err(format!(
                "shallow include contains invalid path segment: {relative}"
            ));
        }
        segments.push(segment);
    }
    if segments.is_empty() {
        return Ok(None);
    }
    if let Some(first) = segments.first()
        && first.len() >= 2
        && first.as_bytes()[1] == b':'
    {
        return Err(format!("shallow include contains drive prefix: {relative}"));
    }
    let mut path = root.to_path_buf();
    let mut prefix = root.to_path_buf();
    for segment in segments {
        path.push(segment);
        prefix.push(segment);
        match fs::symlink_metadata(&prefix) {
            Ok(_) => {
                let canonical = fs::canonicalize(&prefix)
                    .map_err(|error| format!("cannot resolve shallow include {relative}: {error}"))?;
                if !canonical.starts_with(root_canonical) {
                    return Err(format!(
                        "shallow include escapes watcher root: {relative}"
                    ));
                }
            }
            Err(error) if error.kind() == io::ErrorKind::NotFound => break,
            Err(error) => {
                return Err(format!(
                    "cannot inspect shallow include {relative}: {error}"
                ));
            }
        }
    }
    Ok(Some(path))
}

impl Drop for ShallowWatcher {
    fn drop(&mut self) {
        self.stop.take();
        if let Some(join) = self.join.take() {
            let _ = join.join();
        }
    }
}

enum WatcherHandle {
    Recursive { _guard: RecursiveWatcher },
    Shallow { _guard: ShallowWatcher },
}

#[derive(Debug, Clone, PartialEq, Eq)]
enum MergeOutcome {
    Set(WireKind),
    Remove,
}

fn merge_kind(previous: WireKind, next: WireKind) -> MergeOutcome {
    use WireKind::{Create, Delete, Update};
    match (previous, next) {
        (Create, Delete) => MergeOutcome::Remove,
        (_, Delete) => MergeOutcome::Set(Delete),
        (Delete, Update) => MergeOutcome::Set(Delete),
        (_, Create) => MergeOutcome::Set(Create),
        (Create, _) => MergeOutcome::Set(Create),
        _ => MergeOutcome::Set(Update),
    }
}

struct PendingBatch {
    order: Vec<String>,
    events: HashMap<String, RawWatchEvent>,
    first_at: Option<Instant>,
    overflowed: bool,
    limit: usize,
}

impl PendingBatch {
    fn new(max_events_per_batch: Option<usize>) -> Self {
        let limit = max_events_per_batch
            .unwrap_or(DEFAULT_MAX_PENDING_EVENTS)
            .clamp(1, MAX_PENDING_EVENTS_HARD);
        Self {
            order: Vec::new(),
            events: HashMap::new(),
            first_at: None,
            overflowed: false,
            limit,
        }
    }

    fn max_order_entries(&self) -> usize {
        self.limit.saturating_mul(2).max(64)
    }

    fn compact_order(&mut self) {
        let events = &self.events;
        let mut seen = HashSet::new();
        self.order
            .retain(|key| events.contains_key(key) && seen.insert(key.clone()));
    }

    fn push(&mut self, event: RawWatchEvent, now: Instant) {
        if self.overflowed {
            return;
        }
        if let Some(existing) = self.events.get_mut(&event.path) {
            match merge_kind(existing.kind, event.kind) {
                MergeOutcome::Remove => {
                    self.events.remove(&event.path);
                }
                MergeOutcome::Set(kind) => {
                    existing.kind = kind;
                    if event.is_dir_hint.is_some() {
                        existing.is_dir_hint = event.is_dir_hint;
                    }
                }
            }
        } else {
            if self.first_at.is_none() {
                self.first_at = Some(now);
            }
            if self.order.len() >= self.max_order_entries() {
                self.compact_order();
                if self.order.len() >= self.max_order_entries() {
                    self.mark_overflow();
                    return;
                }
            }
            self.order.push(event.path.clone());
            self.events.insert(event.path.clone(), event);
        }
        if self.events.len() > self.limit {
            self.mark_overflow();
        }
    }

    fn take_ordered_events(&mut self) -> Vec<RawWatchEvent> {
        self.first_at = None;
        let order = std::mem::take(&mut self.order);
        let mut events = std::mem::take(&mut self.events);
        let mut ordered = Vec::with_capacity(order.len());
        for key in order {
            if let Some(event) = events.remove(&key) {
                ordered.push(event);
            }
        }
        ordered
    }

    fn mark_overflow(&mut self) {
        self.order.clear();
        self.events.clear();
        self.first_at = None;
        self.overflowed = true;
    }

    fn is_due(&self, now: Instant) -> bool {
        if self.overflowed {
            return true;
        }
        if self.events.is_empty() {
            return false;
        }
        self.first_at
            .map(|started| now.duration_since(started) >= DEBOUNCE_WINDOW)
            .unwrap_or(true)
    }
}

struct Subscription {
    rewriter: RootPathRewriter,
    delivery: DeliveryOptions,
    flags: Arc<SubscriptionFlags>,
    pending: PendingBatch,
    last_overflow_sent: Option<Instant>,
    _watcher: WatcherHandle,
}

impl Subscription {
    fn should_send_overflow(&mut self, now: Instant) -> bool {
        if self
            .last_overflow_sent
            .map(|sent| now.duration_since(sent) < OVERFLOW_COALESCE_WINDOW)
            .unwrap_or(false)
        {
            return false;
        }
        self.last_overflow_sent = Some(now);
        true
    }

    fn prepare_wire_events(&mut self) -> Vec<WireEvent> {
        let ordered = self.pending.take_ordered_events();
        let include_directory_metadata = self.delivery.include_directory_metadata;
        let mut wire = Vec::with_capacity(ordered.len());
        for event in ordered {
            let path = self.rewriter.rewrite(&event.path);
            let is_directory = if include_directory_metadata {
                if matches!(event.kind, WireKind::Delete) {
                    None
                } else {
                    Some(
                        fs::metadata(&event.path)
                            .map(|metadata| metadata.is_dir())
                            .unwrap_or_else(|_| event.is_dir_hint.unwrap_or(false)),
                    )
                }
            } else {
                None
            };
            wire.push(WireEvent {
                event_type: event.kind.as_str(),
                path,
                is_directory,
            });
        }
        wire
    }
}

enum ServiceInput {
    HostLine(String),
    StdinClosed,
    WatcherEvents { id: u64, events: Vec<RawWatchEvent> },
    CanaryActivity,
}

struct CanaryState {
    dir: PathBuf,
    owned_dir: bool,
    _watcher: RecursiveWatcher,
    probe_started: Option<Instant>,
    misses: u32,
    last_sent: Option<&'static str>,
    next_probe: Instant,
}

struct FileWatchService {
    tx: SyncSender<ServiceInput>,
    fd_budget: Arc<FdBudget>,
    subscriptions: HashMap<u64, Subscription>,
    canary: Option<CanaryState>,
    shutdown: bool,
}

impl FileWatchService {
    fn new(tx: SyncSender<ServiceInput>) -> Self {
        let fd_budget = Arc::new(FdBudget::new(FdBudgetLimits::detect()));
        let canary = start_canary(tx.clone(), Arc::clone(&fd_budget));
        Self {
            tx,
            fd_budget,
            subscriptions: HashMap::new(),
            canary,
            shutdown: false,
        }
    }

    fn handle_line<W: Write>(&mut self, line: &str, writer: &mut W) {
        let message: HostMessage = match serde_json::from_str(line) {
            Ok(message) => message,
            Err(error) => {
                eprintln!("[tavro-rust file-watch] invalid request: {error}");
                return;
            }
        };
        match message {
            HostMessage::Subscribe {
                id,
                dir,
                opts,
                delivery,
            } => self.handle_subscribe(id, dir, opts, delivery, writer),
            HostMessage::Unsubscribe { id } => {
                self.subscriptions.remove(&id);
                send_checked(writer, &mut self.shutdown, &OutSimple { op: "unsubscribed", id });
            }
            HostMessage::CancelSubscribe { id } => {
                self.subscriptions.remove(&id);
                send_checked(writer, &mut self.shutdown, &OutSimple { op: "unsubscribed", id });
            }
        }
    }

    fn handle_subscribe<W: Write>(
        &mut self,
        id: u64,
        dir: String,
        opts: WatcherSubscribeOptions,
        delivery: Option<DeliveryOptions>,
        writer: &mut W,
    ) {
        if self.subscriptions.contains_key(&id) {
            send_checked(writer, &mut self.shutdown,
                &OutMessage {
                    op: "subscribe-failed",
                    id,
                    message: format!("duplicate watcher subscription id {id}"),
                },
            );
            return;
        }
        if self.subscriptions.len() >= MAX_FILE_WATCH_SUBSCRIPTIONS {
            send_checked(writer, &mut self.shutdown,
                &OutMessage {
                    op: "subscribe-failed",
                    id,
                    message: format!(
                        "file watcher subscription limit reached ({MAX_FILE_WATCH_SUBSCRIPTIONS})"
                    ),
                },
            );
            return;
        }
        send_checked(writer, &mut self.shutdown, &OutSimple { op: "subscribe-started", id });
        let delivery = delivery.unwrap_or_default();
        let result = self.create_subscription(id, &dir, opts, delivery);
        match result {
            Ok(subscription) => {
                self.subscriptions.insert(id, subscription);
                send_checked(writer, &mut self.shutdown, &OutSimple { op: "subscribed", id });
            }
            Err(message) => {
                send_checked(writer, &mut self.shutdown,
                    &OutMessage {
                        op: "subscribe-failed",
                        id,
                        message,
                    },
                );
            }
        }
    }

    fn create_subscription(
        &self,
        id: u64,
        requested_dir: &str,
        opts: WatcherSubscribeOptions,
        delivery: DeliveryOptions,
    ) -> Result<Subscription, String> {
        let canonical = fs::canonicalize(requested_dir)
            .map_err(|error| format!("cannot access watcher root {requested_dir}: {error}"))?;
        let metadata = fs::metadata(&canonical)
            .map_err(|error| format!("cannot access watcher root {requested_dir}: {error}"))?;
        if !metadata.is_dir() {
            return Err(format!("watcher root is not a directory: {requested_dir}"));
        }
        let platform = host_platform();
        let watch_root = canonical_watch_root(&canonical, platform);
        let rewriter = RootPathRewriter::new(requested_dir, &watch_root, platform);
        let flags = Arc::new(SubscriptionFlags::default());
        let pending = PendingBatch::new(delivery.max_events_per_batch);
        if opts.mode.as_deref() == Some("shallow") {
            let include = opts.include.clone().unwrap_or_default();
            let emit = event_emitter(
                &self.tx,
                id,
                watch_root.clone(),
                None,
                Arc::clone(&flags),
            );
            let watcher = ShallowWatcher::start(&watch_root, requested_dir, &include, emit)?;
            return Ok(Subscription {
                rewriter,
                delivery,
                flags,
                pending,
                last_overflow_sent: None,
                _watcher: WatcherHandle::Shallow { _guard: watcher },
            });
        }
        let opts = with_macos_protected_watch_exclusions(&watch_root, opts, platform, None);
        let ignore = Arc::new(IgnoreRules::new(&watch_root, &opts)?);
        let emit = event_emitter(
            &self.tx,
            id,
            watch_root.clone(),
            Some(Arc::clone(&ignore)),
            Arc::clone(&flags),
        );
        let watcher = RecursiveWatcher::start(
            Path::new(&watch_root),
            Some(ignore),
            emit,
            Arc::clone(&self.fd_budget),
        )?;
        Ok(Subscription {
            rewriter,
            delivery,
            flags,
            pending,
            last_overflow_sent: None,
            _watcher: WatcherHandle::Recursive { _guard: watcher },
        })
    }

    fn tick<W: Write>(&mut self, now: Instant, writer: &mut W) {
        let mut deleted_ids = Vec::new();
        for (id, subscription) in &self.subscriptions {
            if subscription.flags.root_deleted.load(Ordering::SeqCst) {
                deleted_ids.push(*id);
            }
        }
        for id in deleted_ids {
            if let Some(mut subscription) = self.subscriptions.remove(&id) {
                if subscription.pending.overflowed {
                    subscription.pending.overflowed = false;
                    subscription.pending.events.clear();
                    subscription.pending.order.clear();
                    subscription.pending.first_at = None;
                    if subscription.should_send_overflow(now) {
                        send_checked(
                            writer,
                            &mut self.shutdown,
                            &OutSimple {
                                op: "overflow",
                                id,
                            },
                        );
                    }
                } else if !subscription.pending.events.is_empty() {
                    let events = subscription.prepare_wire_events();
                    if !events.is_empty() {
                        send_checked(writer, &mut self.shutdown,
                            &OutEvents {
                                op: "events",
                                id,
                                events: &events,
                            },
                        );
                    }
                }
                send_checked(writer, &mut self.shutdown,
                    &OutMessage {
                        op: "watch-error",
                        id,
                        message: "File watcher root was deleted".to_string(),
                    },
                );
            }
        }
        let mut ready = Vec::new();
        for (id, subscription) in &mut self.subscriptions {
            if subscription.flags.overflow.swap(false, Ordering::SeqCst) {
                subscription.pending.mark_overflow();
            }
            if subscription.pending.is_due(now) {
                ready.push(*id);
            }
        }
        for id in ready {
            let Some(subscription) = self.subscriptions.get_mut(&id) else {
                continue;
            };
            if subscription.pending.overflowed {
                subscription.pending.overflowed = false;
                subscription.pending.events.clear();
                subscription.pending.order.clear();
                subscription.pending.first_at = None;
                if subscription.should_send_overflow(now) {
                    send_checked(
                        writer,
                        &mut self.shutdown,
                        &OutSimple { op: "overflow", id },
                    );
                }
                continue;
            }
            let events = subscription.prepare_wire_events();
            if !events.is_empty() {
                send_checked(writer, &mut self.shutdown,
                    &OutEvents {
                        op: "events",
                        id,
                        events: &events,
                    },
                );
            }
        }
        self.tick_canary(now, writer);
    }

    fn tick_canary<W: Write>(&mut self, now: Instant, writer: &mut W) {
        let Some(canary) = &mut self.canary else {
            return;
        };
        if self.subscriptions.is_empty() {
            canary.probe_started = None;
            canary.misses = 0;
            canary.next_probe = now + CANARY_INTERVAL;
            if canary.last_sent != Some("unknown") {
                canary.last_sent = Some("unknown");
                send_checked(writer, &mut self.shutdown, &OutHealth { op: "delivery-health", state: "unknown" });
            }
            return;
        }
        if let Some(started) = canary.probe_started {
            if now.duration_since(started) >= CANARY_TIMEOUT {
                canary.probe_started = None;
                canary.misses = canary.misses.saturating_add(1);
                canary.next_probe = now + CANARY_TIMEOUT;
                if canary.misses >= 2 && canary.last_sent != Some("stalled") {
                    canary.last_sent = Some("stalled");
                    send_checked(writer, &mut self.shutdown, &OutHealth { op: "delivery-health", state: "stalled" });
                }
            }
            return;
        }
        if now < canary.next_probe {
            return;
        }
        let stamp = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|duration| duration.as_nanos())
            .unwrap_or(0);
        if fs::write(canary.dir.join("canary.txt"), stamp.to_string()).is_ok() {
            canary.probe_started = Some(now);
            canary.next_probe = now + CANARY_INTERVAL;
        } else {
            canary.next_probe = now + CANARY_TIMEOUT;
        }
    }

    fn handle_canary_activity<W: Write>(&mut self, writer: &mut W) {
        let Some(canary) = &mut self.canary else {
            return;
        };
        if canary.probe_started.take().is_none() {
            return;
        }
        canary.misses = 0;
        if canary.last_sent != Some("healthy") {
            canary.last_sent = Some("healthy");
            send_checked(writer, &mut self.shutdown, &OutHealth { op: "delivery-health", state: "healthy" });
        }
    }

}

fn send_checked<W: Write>(writer: &mut W, shutdown: &mut bool, message: &impl Serialize) {
    if *shutdown {
        return;
    }
    if send_message(writer, message).is_err() {
        *shutdown = true;
    }
}

impl Drop for FileWatchService {
    fn drop(&mut self) {
        let canary = self.canary.take();
        drop(self.subscriptions.drain());
        if let Some(canary) = canary
            && canary.owned_dir
        {
            let _ = fs::remove_dir_all(&canary.dir);
        }
    }
}

fn event_emitter(
    tx: &SyncSender<ServiceInput>,
    id: u64,
    watch_root: String,
    ignore: Option<Arc<IgnoreRules>>,
    flags: Arc<SubscriptionFlags>,
) -> EmitEvents {
    let tx = tx.clone();
    Arc::new(move |events: Vec<BackendEvent>| {
        let mut raw = Vec::new();
        for event in events {
            match event.kind {
                BackendEventKind::Rescan => {
                    flags.overflow.store(true, Ordering::SeqCst);
                }
                BackendEventKind::RootChanged => {
                    flags.root_deleted.store(true, Ordering::SeqCst);
                }
                BackendEventKind::Create
                | BackendEventKind::Update
                | BackendEventKind::Delete => {
                    if event.path == watch_root {
                        continue;
                    }
                    if let Some(rules) = &ignore
                        && rules.is_ignored(&event.path)
                    {
                        continue;
                    }
                    let kind = match event.kind {
                        BackendEventKind::Create => WireKind::Create,
                        BackendEventKind::Update => WireKind::Update,
                        BackendEventKind::Delete => WireKind::Delete,
                        BackendEventKind::Rescan | BackendEventKind::RootChanged => unreachable!(),
                    };
                    raw.push(RawWatchEvent {
                        path: event.path,
                        kind,
                        is_dir_hint: event.is_dir,
                    });
                }
            }
        }
        if raw.is_empty() {
            return;
        }
        match tx.try_send(ServiceInput::WatcherEvents { id, events: raw }) {
            Ok(()) | Err(TrySendError::Disconnected(_)) => {}
            Err(TrySendError::Full(_)) => {
                flags.overflow.store(true, Ordering::SeqCst);
            }
        }
    })
}

fn start_canary(tx: SyncSender<ServiceInput>, fd_budget: Arc<FdBudget>) -> Option<CanaryState> {
    let (dir, owned_dir) = match std::env::var("TAVRO_WATCHER_CANARY_DIR") {
        Ok(value) if !value.trim().is_empty() => (PathBuf::from(value), false),
        _ => (
            std::env::temp_dir().join(format!("tavro-rust-watcher-canary-{}", std::process::id())),
            true,
        ),
    };
    if let Err(error) = fs::create_dir_all(&dir) {
        eprintln!(
            "[tavro-rust file-watch] canary unavailable: cannot create {}: {error}",
            dir.display()
        );
        return None;
    }
    let emit: EmitEvents = Arc::new(move |_events| {
        let _ = tx.try_send(ServiceInput::CanaryActivity);
    });
    let watcher = match RecursiveWatcher::start(&dir, None, emit, fd_budget) {
        Ok(watcher) => watcher,
        Err(error) => {
            eprintln!("[tavro-rust file-watch] canary unavailable: {error}");
            if owned_dir {
                let _ = fs::remove_dir_all(&dir);
            }
            return None;
        }
    };
    Some(CanaryState {
        dir,
        owned_dir,
        _watcher: watcher,
        probe_started: None,
        misses: 0,
        last_sent: Some("unknown"),
        next_probe: Instant::now() + CANARY_INTERVAL,
    })
}

fn send_message<W: Write>(writer: &mut W, message: &impl Serialize) -> io::Result<()> {
    serde_json::to_writer(&mut *writer, message)?;
    writer.write_all(b"\n")?;
    writer.flush()
}

pub fn serve_workspace_file_watch<R: BufRead + Send + 'static, W: Write>(
    reader: R,
    mut writer: W,
) -> io::Result<()> {
    let (tx, rx) = mpsc::sync_channel::<ServiceInput>(EVENT_QUEUE_CAPACITY);
    let stdin_sender = tx.clone();
    let _stdin_thread = thread::spawn(move || {
        let mut lines = reader.lines();
        while let Some(Ok(line)) = lines.next() {
            let trimmed = line.trim();
            if trimmed.is_empty() {
                continue;
            }
            if stdin_sender
                .send(ServiceInput::HostLine(trimmed.to_string()))
                .is_err()
            {
                return;
            }
        }
        let _ = stdin_sender.send(ServiceInput::StdinClosed);
    });
    let mut service = FileWatchService::new(tx);
    serve_loop(&mut service, rx, &mut writer)
}

fn serve_loop<W: Write>(
    service: &mut FileWatchService,
    rx: mpsc::Receiver<ServiceInput>,
    writer: &mut W,
) -> io::Result<()> {
    loop {
        if service.shutdown {
            break;
        }
        let first = match rx.recv_timeout(LOOP_TICK) {
            Ok(message) => Some(message),
            Err(RecvTimeoutError::Timeout) => None,
            Err(RecvTimeoutError::Disconnected) => break,
        };
        let mut exited = false;
        if let Some(message) = first {
            exited = handle_input(service, message, writer);
        }
        for _ in 0..256 {
            match rx.try_recv() {
                Ok(message) => {
                    if handle_input(service, message, writer) {
                        exited = true;
                        break;
                    }
                }
                Err(_) => break,
            }
        }
        if exited || service.shutdown {
            break;
        }
        let now = Instant::now();
        service.tick(now, writer);
        let _ = writer.flush();
    }
    Ok(())
}

fn handle_input<W: Write>(
    service: &mut FileWatchService,
    message: ServiceInput,
    writer: &mut W,
) -> bool {
    match message {
        ServiceInput::HostLine(line) => {
            service.handle_line(&line, writer);
            false
        }
        ServiceInput::StdinClosed => true,
        ServiceInput::WatcherEvents { id, events } => {
            let now = Instant::now();
            if let Some(subscription) = service.subscriptions.get_mut(&id) {
                for event in events {
                    subscription.pending.push(event, now);
                }
            }
            false
        }
        ServiceInput::CanaryActivity => {
            service.handle_canary_activity(writer);
            false
        }
    }
}

fn host_platform() -> &'static str {
    if cfg!(target_os = "macos") {
        "darwin"
    } else if cfg!(target_os = "windows") {
        "win32"
    } else {
        "linux"
    }
}

fn canonical_watch_root(canonical: &Path, platform: &str) -> String {
    let text = canonical.to_string_lossy().into_owned();
    if platform == "win32" {
        text.strip_prefix(r"\\?\").unwrap_or(&text).to_string()
    } else {
        text
    }
}

#[cfg(target_os = "macos")]
mod kqueue_backend {
    use super::{BackendEvent, BackendEventKind, EmitEvents, FdBudget, IgnoreRules};
    use std::collections::{HashMap, HashSet};
    use std::ffi::{CString, OsString};
    use std::fs;
    use std::io;
    use std::os::fd::RawFd;
    use std::os::unix::ffi::OsStrExt;
    use std::os::unix::fs::MetadataExt;
    use std::path::{Path, PathBuf};
    use std::ptr;
    use std::sync::Arc;
    use std::sync::atomic::{AtomicBool, Ordering};
    use std::thread::{self, JoinHandle};

    const POLL_TIMEOUT_NS: i64 = 100_000_000;
    const DIR_FFLAGS: u32 = libc::NOTE_WRITE
        | libc::NOTE_EXTEND
        | libc::NOTE_ATTRIB
        | libc::NOTE_RENAME
        | libc::NOTE_DELETE
        | libc::NOTE_REVOKE
        | libc::NOTE_LINK;
    const FILE_FFLAGS: u32 = libc::NOTE_WRITE
        | libc::NOTE_EXTEND
        | libc::NOTE_ATTRIB
        | libc::NOTE_RENAME
        | libc::NOTE_DELETE
        | libc::NOTE_REVOKE
        | libc::NOTE_LINK;

    #[derive(Debug, Clone, Copy, PartialEq, Eq)]
    struct EntryIdentity {
        kind: u8,
        dev: u64,
        ino: u64,
    }

    const KIND_DIR: u8 = 1;
    const KIND_FILE: u8 = 2;
    const KIND_OTHER: u8 = 3;

    struct DirWatch {
        fd: RawFd,
        snapshot: HashMap<OsString, EntryIdentity>,
    }

    struct FileWatch {
        fd: RawFd,
    }

    struct KqueueState {
        kq: RawFd,
        wake_read: RawFd,
        root: PathBuf,
        ignore: Option<Arc<IgnoreRules>>,
        budget: Arc<FdBudget>,
        subscription_fds: usize,
        budget_blocked: bool,
        dirs: HashMap<PathBuf, DirWatch>,
        dirs_by_fd: HashMap<RawFd, PathBuf>,
        files: HashMap<PathBuf, FileWatch>,
        files_by_fd: HashMap<RawFd, PathBuf>,
    }

    pub(super) struct KqueueWatcher {
        stop: Arc<AtomicBool>,
        wake_write: RawFd,
        join: Option<JoinHandle<()>>,
    }

    impl KqueueWatcher {
        pub(super) fn start(
            root: &Path,
            ignore: Option<Arc<IgnoreRules>>,
            emit: EmitEvents,
            budget: Arc<FdBudget>,
        ) -> Result<Self, String> {
            Self::start_with_budget(root, ignore, emit, budget)
        }

        fn start_with_budget(
            root: &Path,
            ignore: Option<Arc<IgnoreRules>>,
            emit: EmitEvents,
            budget: Arc<FdBudget>,
        ) -> Result<Self, String> {
            let kq = unsafe { libc::kqueue() };
            if kq < 0 {
                return Err(format!(
                    "failed to create kqueue watcher: {}",
                    io::Error::last_os_error()
                ));
            }
            let mut pipe_fds = [0 as RawFd; 2];
            if unsafe { libc::pipe(pipe_fds.as_mut_ptr()) } < 0 {
                let error = io::Error::last_os_error();
                unsafe { libc::close(kq) };
                return Err(format!("failed to create watcher wake pipe: {error}"));
            }
            let wake_read = pipe_fds[0];
            let wake_write = pipe_fds[1];
            let wake_event = libc::kevent {
                ident: wake_read as usize,
                filter: libc::EVFILT_READ,
                flags: libc::EV_ADD | libc::EV_CLEAR,
                fflags: 0,
                data: 0,
                udata: ptr::null_mut(),
            };
            let timeout = libc::timespec { tv_sec: 0, tv_nsec: 0 };
            if unsafe { libc::kevent(kq, &wake_event, 1, ptr::null_mut(), 0, &timeout) } < 0 {
                let error = io::Error::last_os_error();
                unsafe {
                    libc::close(wake_read);
                    libc::close(wake_write);
                    libc::close(kq);
                }
                return Err(format!("failed to register watcher wake pipe: {error}"));
            }
            let mut state = KqueueState {
                kq,
                wake_read,
                root: root.to_path_buf(),
                ignore,
                budget,
                subscription_fds: 0,
                budget_blocked: false,
                dirs: HashMap::new(),
                dirs_by_fd: HashMap::new(),
                files: HashMap::new(),
                files_by_fd: HashMap::new(),
            };
            let mut initial_events = Vec::new();
            if let Err(error) = state.add_dir_recursive(root, false, &mut initial_events) {
                state.cleanup();
                unsafe { libc::close(wake_write) };
                return Err(error);
            }
            let initial_degraded = initial_events
                .iter()
                .any(|event| matches!(event.kind, BackendEventKind::Rescan));
            if initial_degraded {
                emit(vec![BackendEvent {
                    path: root.to_string_lossy().into_owned(),
                    kind: BackendEventKind::Rescan,
                    is_dir: None,
                }]);
            }
            let stop = Arc::new(AtomicBool::new(false));
            let thread_stop = Arc::clone(&stop);
            let join = thread::spawn(move || state.run(thread_stop, emit));
            Ok(Self {
                stop,
                wake_write,
                join: Some(join),
            })
        }
    }

    impl Drop for KqueueWatcher {
        fn drop(&mut self) {
            self.stop.store(true, Ordering::SeqCst);
            let byte = [1u8; 1];
            unsafe {
                libc::write(self.wake_write, byte.as_ptr().cast(), byte.len());
            }
            if let Some(join) = self.join.take() {
                let _ = join.join();
            }
            unsafe {
                libc::close(self.wake_write);
            }
        }
    }

    fn path_to_cstring(path: &Path) -> Result<CString, String> {
        CString::new(path.as_os_str().as_bytes())
            .map_err(|_| "watcher path contains an interior NUL byte".to_string())
    }

    fn open_event_fd(path: &Path, is_dir: bool) -> io::Result<RawFd> {
        let c_path = path_to_cstring(path)
            .map_err(|message| io::Error::new(io::ErrorKind::InvalidInput, message))?;
        let mut flags = libc::O_EVTONLY | libc::O_CLOEXEC;
        if is_dir {
            flags |= libc::O_DIRECTORY;
        }
        let fd = unsafe { libc::open(c_path.as_ptr(), flags) };
        if fd < 0 {
            Err(io::Error::last_os_error())
        } else {
            Ok(fd)
        }
    }

    fn is_fd_exhaustion(error: &io::Error) -> bool {
        matches!(error.raw_os_error(), Some(code) if code == libc::EMFILE || code == libc::ENFILE)
    }

    fn identity(metadata: &fs::Metadata) -> EntryIdentity {
        let file_type = metadata.file_type();
        let kind = if file_type.is_dir() {
            KIND_DIR
        } else if file_type.is_file() {
            KIND_FILE
        } else {
            KIND_OTHER
        };
        EntryIdentity {
            kind,
            dev: metadata.dev(),
            ino: metadata.ino(),
        }
    }

    impl KqueueState {
        fn register_fd(&self, fd: RawFd, fflags: u32) -> io::Result<()> {
            let event = libc::kevent {
                ident: fd as usize,
                filter: libc::EVFILT_VNODE,
                flags: libc::EV_ADD | libc::EV_CLEAR,
                fflags,
                data: 0,
                udata: ptr::null_mut(),
            };
            let timeout = libc::timespec {
                tv_sec: 0,
                tv_nsec: 0,
            };
            let result = unsafe { libc::kevent(self.kq, &event, 1, ptr::null_mut(), 0, &timeout) };
            if result < 0 {
                Err(io::Error::last_os_error())
            } else {
                Ok(())
            }
        }

        fn close_raw_fd(&self, fd: RawFd) {
            if fd >= 0 {
                unsafe {
                    libc::close(fd);
                }
            }
        }

        fn close_watched_fd(&mut self, fd: RawFd) {
            self.close_raw_fd(fd);
            self.budget.release(&mut self.subscription_fds);
            if self.budget_blocked {
                self.budget_blocked = false;
            }
        }

        fn report_budget_blocked(&mut self, events: &mut Vec<BackendEvent>, reason: &str) {
            if self.budget_blocked {
                return;
            }
            self.budget_blocked = true;
            eprintln!("[tavro-rust file-watch] {reason}; emitting overflow refresh");
            events.push(BackendEvent {
                path: self.root.to_string_lossy().into_owned(),
                kind: BackendEventKind::Rescan,
                is_dir: None,
            });
        }

        fn report_watch_error(&mut self, events: &mut Vec<BackendEvent>, reason: String) {
            eprintln!("[tavro-rust file-watch] {reason}; emitting overflow refresh");
            events.push(BackendEvent {
                path: self.root.to_string_lossy().into_owned(),
                kind: BackendEventKind::Rescan,
                is_dir: None,
            });
        }

        fn is_ignored(&self, path: &Path) -> bool {
            if let Some(rules) = &self.ignore {
                return rules.is_ignored(&path.to_string_lossy());
            }
            false
        }

        fn read_entries(
            &self,
            directory: &Path,
        ) -> io::Result<Vec<(OsString, PathBuf, EntryIdentity)>> {
            let mut entries = Vec::new();
            for entry in fs::read_dir(directory)? {
                let Ok(entry) = entry else {
                    continue;
                };
                let path = entry.path();
                if self.is_ignored(&path) {
                    continue;
                }
                let Ok(metadata) = fs::symlink_metadata(&path) else {
                    continue;
                };
                entries.push((entry.file_name(), path, identity(&metadata)));
            }
            Ok(entries)
        }

        fn add_file_watch(&mut self, path: &Path, events: &mut Vec<BackendEvent>) {
            if self.files.contains_key(path) || self.budget_blocked {
                return;
            }
            if !self.budget.try_acquire(&mut self.subscription_fds) {
                let reason = format!(
                    "watcher fd budget exhausted before watching file {}",
                    path.display()
                );
                self.report_budget_blocked(events, &reason);
                return;
            }
            let fd = match open_event_fd(path, false) {
                Ok(fd) => fd,
                Err(error) => {
                    self.budget.release(&mut self.subscription_fds);
                    let reason = format!("failed to watch file {}: {error}", path.display());
                    if is_fd_exhaustion(&error) {
                        self.report_budget_blocked(events, &reason);
                    } else {
                        self.report_watch_error(events, reason);
                    }
                    return;
                }
            };
            if let Err(error) = self.register_fd(fd, FILE_FFLAGS) {
                self.close_watched_fd(fd);
                let reason = format!("failed to watch file {}: {error}", path.display());
                if is_fd_exhaustion(&error) {
                    self.report_budget_blocked(events, &reason);
                } else {
                    self.report_watch_error(events, reason);
                }
                return;
            }
            self.files.insert(path.to_path_buf(), FileWatch { fd });
            self.files_by_fd.insert(fd, path.to_path_buf());
        }

        fn remove_file_watch(&mut self, path: &Path) {
            if let Some(watch) = self.files.remove(path) {
                self.files_by_fd.remove(&watch.fd);
                self.close_watched_fd(watch.fd);
            }
        }

        fn add_dir_recursive(
            &mut self,
            directory: &Path,
            emit_create: bool,
            events: &mut Vec<BackendEvent>,
        ) -> Result<(), String> {
            if self.dirs.contains_key(directory) {
                return Ok(());
            }
            if self.budget_blocked {
                return Err(format!(
                    "watcher fd budget exhausted before watching directory {}",
                    directory.display()
                ));
            }
            if !self.budget.try_acquire(&mut self.subscription_fds) {
                let message = format!(
                    "watcher fd budget exhausted before watching directory {}",
                    directory.display()
                );
                self.report_budget_blocked(events, &message);
                return Err(message);
            }
            let fd = match open_event_fd(directory, true) {
                Ok(fd) => fd,
                Err(error) => {
                    self.budget.release(&mut self.subscription_fds);
                    let message = format!(
                        "failed to open watcher directory {}: {error}",
                        directory.display()
                    );
                    if is_fd_exhaustion(&error) {
                        self.report_budget_blocked(events, &message);
                    } else {
                        self.report_watch_error(events, message.clone());
                    }
                    return Err(message);
                }
            };
            if let Err(error) = self.register_fd(fd, DIR_FFLAGS) {
                self.close_watched_fd(fd);
                let message = format!(
                    "failed to watch directory {}: {error}",
                    directory.display()
                );
                if is_fd_exhaustion(&error) {
                    self.report_budget_blocked(events, &message);
                } else {
                    self.report_watch_error(events, message.clone());
                }
                return Err(message);
            }
            let entries = match self.read_entries(directory) {
                Ok(entries) => entries,
                Err(error) => {
                    self.close_watched_fd(fd);
                    let message = format!(
                        "failed to read directory {}: {error}",
                        directory.display()
                    );
                    self.report_watch_error(events, message.clone());
                    return Err(message);
                }
            };
            let mut snapshot = HashMap::with_capacity(entries.len());
            for (name, path, entry_identity) in entries {
                snapshot.insert(name, entry_identity);
                if emit_create {
                    events.push(BackendEvent {
                        path: path.to_string_lossy().into_owned(),
                        kind: BackendEventKind::Create,
                        is_dir: Some(entry_identity.kind == KIND_DIR),
                    });
                }
                match entry_identity.kind {
                    KIND_DIR => {
                        let _ = self.add_dir_recursive(&path, emit_create, events);
                    }
                    KIND_FILE => self.add_file_watch(&path, events),
                    _ => {}
                }
            }
            self.dirs.insert(directory.to_path_buf(), DirWatch { fd, snapshot });
            self.dirs_by_fd.insert(fd, directory.to_path_buf());
            Ok(())
        }

        fn remove_dir_tree(&mut self, directory: &Path) {
            let dir_paths: Vec<PathBuf> = self
                .dirs
                .keys()
                .filter(|path| path.starts_with(directory))
                .cloned()
                .collect();
            for path in dir_paths {
                if let Some(watch) = self.dirs.remove(&path) {
                    self.dirs_by_fd.remove(&watch.fd);
                    self.close_watched_fd(watch.fd);
                }
            }
            let file_paths: Vec<PathBuf> = self
                .files
                .keys()
                .filter(|path| path.starts_with(directory))
                .cloned()
                .collect();
            for path in file_paths {
                self.remove_file_watch(&path);
            }
        }

        fn rescan_dir(&mut self, directory: &Path, events: &mut Vec<BackendEvent>) {
            let Some(old_snapshot) = self.dirs.get(directory).map(|watch| watch.snapshot.clone())
            else {
                return;
            };
            let Ok(entries) = self.read_entries(directory) else {
                if directory == self.root {
                    events.push(BackendEvent {
                        path: self.root.to_string_lossy().into_owned(),
                        kind: BackendEventKind::RootChanged,
                        is_dir: None,
                    });
                } else {
                    events.push(BackendEvent {
                        path: directory.to_string_lossy().into_owned(),
                        kind: BackendEventKind::Delete,
                        is_dir: Some(true),
                    });
                    self.remove_dir_tree(directory);
                }
                return;
            };
            let mut next_snapshot = HashMap::with_capacity(entries.len());
            for (name, path, entry_identity) in entries {
                next_snapshot.insert(name.clone(), entry_identity);
                let previous = old_snapshot.get(&name).copied();
                match previous {
                    None => {
                        events.push(BackendEvent {
                            path: path.to_string_lossy().into_owned(),
                            kind: BackendEventKind::Create,
                            is_dir: Some(entry_identity.kind == KIND_DIR),
                        });
                        match entry_identity.kind {
                            KIND_DIR => {
                                let _ = self.add_dir_recursive(&path, true, events);
                            }
                            KIND_FILE => self.add_file_watch(&path, events),
                            _ => {}
                        }
                    }
                    Some(previous) if previous != entry_identity => {
                        let kind_changed = previous.kind != entry_identity.kind;
                        if kind_changed {
                            events.push(BackendEvent {
                                path: path.to_string_lossy().into_owned(),
                                kind: BackendEventKind::Delete,
                                is_dir: Some(previous.kind == KIND_DIR),
                            });
                            events.push(BackendEvent {
                                path: path.to_string_lossy().into_owned(),
                                kind: BackendEventKind::Create,
                                is_dir: Some(entry_identity.kind == KIND_DIR),
                            });
                        } else {
                            events.push(BackendEvent {
                                path: path.to_string_lossy().into_owned(),
                                kind: BackendEventKind::Update,
                                is_dir: Some(entry_identity.kind == KIND_DIR),
                            });
                        }
                        if previous.kind == KIND_DIR {
                            self.remove_dir_tree(&path);
                            if entry_identity.kind == KIND_DIR {
                                let _ = self.add_dir_recursive(&path, kind_changed, events);
                            }
                        } else if previous.kind == KIND_FILE {
                            self.remove_file_watch(&path);
                            if entry_identity.kind == KIND_FILE {
                                self.add_file_watch(&path, events);
                            }
                        }
                    }
                    Some(_) => {}
                }
            }
            for (name, previous) in &old_snapshot {
                if next_snapshot.contains_key(name) {
                    continue;
                }
                let path = directory.join(name);
                events.push(BackendEvent {
                    path: path.to_string_lossy().into_owned(),
                    kind: BackendEventKind::Delete,
                    is_dir: Some(previous.kind == KIND_DIR),
                });
                if previous.kind == KIND_DIR {
                    self.remove_dir_tree(&path);
                } else if previous.kind == KIND_FILE {
                    self.remove_file_watch(&path);
                }
            }
            if let Some(watch) = self.dirs.get_mut(directory) {
                watch.snapshot = next_snapshot;
            }
        }

        fn run(mut self, stop: Arc<AtomicBool>, emit: EmitEvents) {
            let mut events = vec![
                libc::kevent {
                    ident: 0,
                    filter: 0,
                    flags: 0,
                    fflags: 0,
                    data: 0,
                    udata: ptr::null_mut(),
                };
                128
            ];
            while !stop.load(Ordering::SeqCst) {
                let timeout = libc::timespec {
                    tv_sec: 0,
                    tv_nsec: POLL_TIMEOUT_NS,
                };
                let count = unsafe {
                    libc::kevent(
                        self.kq,
                        ptr::null(),
                        0,
                        events.as_mut_ptr(),
                        events.len() as libc::c_int,
                        &timeout,
                    )
                };
                if stop.load(Ordering::SeqCst) {
                    break;
                }
                if count < 0 {
                    let error = io::Error::last_os_error();
                    if error.kind() == io::ErrorKind::Interrupted {
                        continue;
                    }
                    eprintln!("[tavro-rust file-watch] kqueue wait failed: {error}");
                    break;
                }
                if count == 0 {
                    continue;
                }
                let mut output = Vec::new();
                let mut dirty_dirs = Vec::new();
                let mut dirty_seen = HashSet::new();
                let mut root_changed = false;
                for event in events.iter().take(count as usize).copied() {
                    let fd = event.ident as RawFd;
                    let flags = event.fflags;
                    if let Some(dir_path) = self.dirs_by_fd.get(&fd).cloned() {
                        if flags & (libc::NOTE_DELETE | libc::NOTE_REVOKE) != 0
                            && dir_path == self.root
                        {
                            root_changed = true;
                        }
                        if dirty_seen.insert(dir_path.clone()) {
                            dirty_dirs.push(dir_path);
                        }
                    } else if let Some(file_path) = self.files_by_fd.get(&fd).cloned() {
                        if flags & (libc::NOTE_DELETE | libc::NOTE_RENAME | libc::NOTE_REVOKE) != 0
                        {
                            if let Some(parent) = file_path.parent()
                                && dirty_seen.insert(parent.to_path_buf())
                            {
                                dirty_dirs.push(parent.to_path_buf());
                            }
                        } else if flags != 0 {
                            output.push(BackendEvent {
                                path: file_path.to_string_lossy().into_owned(),
                                kind: BackendEventKind::Update,
                                is_dir: Some(false),
                            });
                        }
                    }
                }
                if root_changed {
                    output.push(BackendEvent {
                        path: self.root.to_string_lossy().into_owned(),
                        kind: BackendEventKind::RootChanged,
                        is_dir: None,
                    });
                    if !output.is_empty() {
                        emit(output);
                    }
                    break;
                }
                for dir_path in dirty_dirs {
                    if self.dirs.contains_key(&dir_path) {
                        self.rescan_dir(&dir_path, &mut output);
                    }
                }
                if !output.is_empty() {
                    emit(output);
                }
            }
            self.cleanup();
        }

        fn cleanup(&mut self) {
            let dir_fds: Vec<RawFd> = self.dirs_by_fd.drain().map(|(fd, _)| fd).collect();
            self.dirs.clear();
            for fd in dir_fds {
                self.close_watched_fd(fd);
            }
            let file_fds: Vec<RawFd> = self.files_by_fd.drain().map(|(fd, _)| fd).collect();
            self.files.clear();
            for fd in file_fds {
                self.close_watched_fd(fd);
            }
            self.close_raw_fd(self.wake_read);
            self.wake_read = -1;
            self.close_raw_fd(self.kq);
            self.kq = -1;
        }
    }

    impl Drop for KqueueState {
        fn drop(&mut self) {
            self.cleanup();
        }
    }

    #[cfg(test)]
    mod tests {
        use super::super::FdBudgetLimits;
        use super::*;
        use std::sync::mpsc;
        use std::time::Duration;
        use tempfile::TempDir;

        #[test]
        fn kqueue_fd_budget_stops_watching_and_reports_overflow() {
            let dir = TempDir::new().unwrap();
            for index in 0..8 {
                fs::write(dir.path().join(format!("f{index}.txt")), "x").unwrap();
            }
            let (tx, rx) = mpsc::channel();
            let emit: EmitEvents = Arc::new(move |events| {
                let _ = tx.send(events);
            });
            let budget = Arc::new(FdBudget::new(FdBudgetLimits {
                global: 5,
                per_subscription: 5,
            }));
            let watcher =
                KqueueWatcher::start_with_budget(dir.path(), None, emit, Arc::clone(&budget))
                    .unwrap();
            let batch = rx
                .recv_timeout(Duration::from_secs(2))
                .expect("budget overflow event");
            assert!(
                batch
                    .iter()
                    .any(|event| matches!(event.kind, BackendEventKind::Rescan))
            );
            assert!(budget.peak_used() <= 5);
            assert!(budget.used_global() > 0);
            drop(watcher);
            assert_eq!(budget.used_global(), 0);
        }

        #[test]
        fn fd_exhaustion_errors_are_classified_explicitly() {
            assert!(is_fd_exhaustion(&io::Error::from_raw_os_error(libc::EMFILE)));
            assert!(is_fd_exhaustion(&io::Error::from_raw_os_error(libc::ENFILE)));
            assert!(!is_fd_exhaustion(&io::Error::from_raw_os_error(libc::EACCES)));
        }

        #[test]
        fn kqueue_rejects_start_when_global_budget_is_zero() {
            let dir = TempDir::new().unwrap();
            let emit: EmitEvents = Arc::new(|_| {});
            let budget = Arc::new(FdBudget::new(FdBudgetLimits {
                global: 0,
                per_subscription: 0,
            }));
            let error = KqueueWatcher::start_with_budget(dir.path(), None, emit, budget)
                .map(|_| ())
                .expect_err("zero budget must fail explicitly");
            assert!(error.contains("budget"), "unexpected error: {error}");
        }
    }
}

#[cfg(any(not(target_os = "macos"), test))]
mod snapshot_backend {
    use super::{
        BackendEvent, BackendEventKind, EmitEvents, FileStamp, IgnoreRules, MAX_SNAPSHOT_ENTRIES,
        SNAPSHOT_POLL_INTERVAL,
    };
    use std::collections::HashMap;
    use std::fs;
    use std::path::{Path, PathBuf};
    use std::sync::Arc;
    use std::sync::mpsc::{self, RecvTimeoutError};
    use std::thread::{self, JoinHandle};

    pub(super) struct SnapshotWatcher {
        stop: Option<mpsc::Sender<()>>,
        join: Option<JoinHandle<()>>,
    }

    impl SnapshotWatcher {
        pub(super) fn start(
            root: &Path,
            ignore: Option<Arc<IgnoreRules>>,
            emit: EmitEvents,
            _budget: Arc<super::FdBudget>,
        ) -> Result<Self, String> {
            if !fs::symlink_metadata(root)
                .map(|metadata| metadata.file_type().is_dir())
                .unwrap_or(false)
            {
                return Err(format!(
                    "watcher root is not a directory: {}",
                    root.display()
                ));
            }
            let root = root.to_path_buf();
            let mut initial = HashMap::new();
            let root_text = root.to_string_lossy().into_owned();
            if !collect_snapshot(&root, ignore.as_deref(), &mut initial) {
                return Err("watcher snapshot exceeded the entry limit".to_string());
            }
            let (stop_tx, stop_rx) = mpsc::channel::<()>();
            let join = thread::spawn(move || {
                let mut previous = initial;
                loop {
                    match stop_rx.recv_timeout(SNAPSHOT_POLL_INTERVAL) {
                        Ok(()) | Err(RecvTimeoutError::Disconnected) => break,
                        Err(RecvTimeoutError::Timeout) => {}
                    }
                    if !fs::symlink_metadata(&root)
                        .map(|metadata| metadata.file_type().is_dir())
                        .unwrap_or(false)
                    {
                        emit(vec![BackendEvent {
                            path: root_text.clone(),
                            kind: BackendEventKind::RootChanged,
                            is_dir: None,
                        }]);
                        break;
                    }
                    let mut next = HashMap::new();
                    if !collect_snapshot(&root, ignore.as_deref(), &mut next) {
                        emit(vec![BackendEvent {
                            path: root_text.clone(),
                            kind: BackendEventKind::Rescan,
                            is_dir: None,
                        }]);
                        previous = HashMap::new();
                        continue;
                    }
                    let mut events = Vec::new();
                    for (path, old) in &previous {
                        if !next.contains_key(path) {
                            events.push(BackendEvent {
                                path: path.clone(),
                                kind: BackendEventKind::Delete,
                                is_dir: Some(old.is_dir),
                            });
                        }
                    }
                    for (path, new) in &next {
                        match previous.get(path) {
                            None => events.push(BackendEvent {
                                path: path.clone(),
                                kind: BackendEventKind::Create,
                                is_dir: Some(new.is_dir),
                            }),
                            Some(old) if old != new && !new.is_dir => events.push(BackendEvent {
                                path: path.clone(),
                                kind: BackendEventKind::Update,
                                is_dir: Some(false),
                            }),
                            _ => {}
                        }
                    }
                    previous = next;
                    if !events.is_empty() {
                        emit(events);
                    }
                }
            });
            Ok(Self {
                stop: Some(stop_tx),
                join: Some(join),
            })
        }
    }

    impl Drop for SnapshotWatcher {
        fn drop(&mut self) {
            self.stop.take();
            if let Some(join) = self.join.take() {
                let _ = join.join();
            }
        }
    }

    fn collect_snapshot(
        root: &Path,
        ignore: Option<&IgnoreRules>,
        out: &mut HashMap<String, FileStamp>,
    ) -> bool {
        let mut stack: Vec<PathBuf> = vec![root.to_path_buf()];
        while let Some(directory) = stack.pop() {
            let Ok(entries) = fs::read_dir(&directory) else {
                continue;
            };
            for entry in entries.flatten() {
                let path = entry.path();
                let text = path.to_string_lossy().into_owned();
                if let Some(rules) = ignore
                    && rules.is_ignored(&text)
                {
                    continue;
                }
                if out.len() >= MAX_SNAPSHOT_ENTRIES {
                    return false;
                }
                let Some(stamp) = FileStamp::read(&path) else {
                    continue;
                };
                let is_dir = stamp.is_dir;
                out.insert(text, stamp);
                if is_dir {
                    stack.push(path);
                }
            }
        }
        true
    }

    #[cfg(test)]
    mod tests {
        use super::super::{FdBudget, FdBudgetLimits};
        use super::*;
        use std::time::{Duration, Instant};
        use tempfile::TempDir;

        #[test]
        fn snapshot_does_not_follow_symlinked_directories() {
            let dir = TempDir::new().unwrap();
            let outside = TempDir::new().unwrap();
            fs::write(outside.path().join("secret.txt"), "secret").unwrap();
            fs::write(dir.path().join("regular.txt"), "regular").unwrap();
            #[cfg(unix)]
            {
                std::os::unix::fs::symlink(outside.path(), dir.path().join("escape")).unwrap();
                std::os::unix::fs::symlink(dir.path(), dir.path().join("loop")).unwrap();
            }
            let mut snapshot = HashMap::new();
            assert!(collect_snapshot(dir.path(), None, &mut snapshot));
            let key = |name: &str| directory_key(dir.path(), name);
            assert!(snapshot.contains_key(&key("regular.txt")));
            assert!(!snapshot.keys().any(|path| path.contains("secret.txt")));
            #[cfg(unix)]
            {
                assert_eq!(snapshot.get(&key("escape")).map(|stamp| stamp.is_dir), Some(false));
                assert_eq!(snapshot.get(&key("loop")).map(|stamp| stamp.is_dir), Some(false));
            }
        }

        fn directory_key(root: &Path, name: &str) -> String {
            root.join(name).to_string_lossy().into_owned()
        }

        #[test]
        fn snapshot_watcher_reports_changes_and_stops() {
            let dir = TempDir::new().unwrap();
            let (tx, rx) = mpsc::channel();
            let emit: EmitEvents = Arc::new(move |events| {
                let _ = tx.send(events);
            });
            let budget = Arc::new(FdBudget::new(FdBudgetLimits::detect()));
            let watcher = SnapshotWatcher::start(dir.path(), None, emit, budget).unwrap();
            fs::write(dir.path().join("new.txt"), "x").unwrap();
            let deadline = Instant::now() + Duration::from_secs(2);
            let mut found = false;
            while Instant::now() < deadline {
                if let Ok(events) = rx.recv_timeout(Duration::from_millis(50))
                    && events.iter().any(|event| {
                        matches!(event.kind, BackendEventKind::Create)
                            && event.path.ends_with("new.txt")
                    })
                {
                    found = true;
                    break;
                }
            }
            assert!(found, "snapshot watcher did not report created file");
            drop(watcher);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::TempDir;

    #[test]
    fn ignore_rules_match_names_paths_and_regexes() {
        let opts = WatcherSubscribeOptions {
            ignore: Some(vec!["node_modules".to_string(), ".git".to_string()]),
            ignore_paths: Some(vec!["/tmp/root/private".to_string()]),
            ignore_globs: Some(vec![r"^(?:[^/]+/)*(?:dist)(?:/[\s\S]*)?$".to_string()]),
            ..Default::default()
        };
        let rules = IgnoreRules::new("/tmp/root", &opts).unwrap();
        assert!(rules.is_ignored("/tmp/root/node_modules/pkg/index.js"));
        assert!(rules.is_ignored("/tmp/root/a/.git/config"));
        assert!(rules.is_ignored("/tmp/root/dist/bundle.js"));
        assert!(rules.is_ignored("/tmp/root/private/secret.txt"));
        assert!(!rules.is_ignored("/tmp/root/src/main.rs"));
        assert!(!rules.is_ignored("/tmp/root/src/distribution/main.rs"));
    }

    #[test]
    fn pending_batch_coalesces_and_overflows_bounded_queue() {
        let now = Instant::now();
        let mut batch = PendingBatch::new(Some(3));
        batch.push(
            RawWatchEvent {
                path: "/r/a".to_string(),
                kind: WireKind::Create,
                is_dir_hint: Some(false),
            },
            now,
        );
        batch.push(
            RawWatchEvent {
                path: "/r/a".to_string(),
                kind: WireKind::Update,
                is_dir_hint: Some(false),
            },
            now,
        );
        assert_eq!(batch.events.get("/r/a").map(|event| event.kind), Some(WireKind::Create));
        batch.push(
            RawWatchEvent {
                path: "/r/a".to_string(),
                kind: WireKind::Delete,
                is_dir_hint: None,
            },
            now,
        );
        assert!(batch.events.is_empty());
        assert!(!batch.is_due(now));
        for index in 0..4 {
            batch.push(
                RawWatchEvent {
                    path: format!("/r/file-{index}"),
                    kind: WireKind::Create,
                    is_dir_hint: Some(false),
                },
                now,
            );
        }
        assert!(batch.overflowed);
        assert!(batch.is_due(now));
    }

    #[test]
    fn pending_batch_waits_for_debounce_window() {
        let start = Instant::now();
        let mut batch = PendingBatch::new(None);
        batch.push(
            RawWatchEvent {
                path: "/r/a".to_string(),
                kind: WireKind::Update,
                is_dir_hint: None,
            },
            start,
        );
        assert!(!batch.is_due(start));
        assert!(batch.is_due(start + DEBOUNCE_WINDOW));
    }

    #[test]
    fn ignore_rules_canonicalize_alias_and_relative_slash_paths() {
        let dir = TempDir::new().unwrap();
        let non_canonical_root = dir.path().to_path_buf();
        let canonical_root = fs::canonicalize(&non_canonical_root).unwrap();
        fs::create_dir_all(canonical_root.join("generated/cache")).unwrap();
        let alias_dir = non_canonical_root.join("alias-private");
        fs::create_dir_all(&alias_dir).unwrap();
        let opts = WatcherSubscribeOptions {
            ignore: Some(vec!["generated/cache".to_string()]),
            ignore_paths: Some(vec![alias_dir.to_string_lossy().into_owned()]),
            ..Default::default()
        };
        let rules =
            IgnoreRules::new(&canonical_root.to_string_lossy(), &opts).unwrap();
        let ignored_rel = canonical_root.join("generated/cache/file.ts");
        assert!(rules.is_ignored(&ignored_rel.to_string_lossy()));
        let nested_rel = canonical_root.join("other/generated/cache/file.ts");
        assert!(!rules.is_ignored(&nested_rel.to_string_lossy()));
        let ignored_alias = canonical_root.join("alias-private/secret.txt");
        assert!(rules.is_ignored(&ignored_alias.to_string_lossy()));
    }

    #[test]
    fn shallow_include_rejects_traversal_absolute_and_symlink_escape() {
        let dir = TempDir::new().unwrap();
        let root = dir.path();
        fs::create_dir_all(root.join("sub")).unwrap();
        fs::write(root.join("sub/head"), "ref").unwrap();
        let targets = resolve_shallow_targets(
            root,
            "requested",
            &[
                "sub/head".to_string(),
                "missing.txt".to_string(),
                ".".to_string(),
                String::new(),
            ],
        )
        .unwrap();
        assert_eq!(targets.len(), 2);
        assert!(targets.iter().all(|target| target.starts_with(root)));
        for bad in [
            "../outside",
            "/etc/passwd",
            "sub/../../outside",
            "..\\outside",
            "C:\\Windows",
        ] {
            assert!(
                resolve_shallow_targets(root, "requested", &[bad.to_string()]).is_err(),
                "expected traversal rejection for {bad}"
            );
        }
        #[cfg(unix)]
        {
            let outside = TempDir::new().unwrap();
            fs::write(outside.path().join("secret.txt"), "secret").unwrap();
            std::os::unix::fs::symlink(outside.path(), root.join("link")).unwrap();
            let error = resolve_shallow_targets(
                root,
                "requested",
                &["link/secret.txt".to_string()],
            )
            .expect_err("symlink escape must be rejected");
            assert!(error.contains("escapes"), "unexpected error: {error}");
            let emit: EmitEvents = Arc::new(|_| {});
            let start_error = ShallowWatcher::start(
                &root.to_string_lossy(),
                "requested",
                &["../outside".to_string()],
                emit,
            )
            .map(|_| ())
            .expect_err("traversal include must fail subscribe");
            assert!(start_error.contains("traversal"), "unexpected error: {start_error}");
        }
    }

    #[test]
    fn pending_batch_bounds_order_and_deduplicates_events() {
        let now = Instant::now();
        let mut batch = PendingBatch::new(Some(3));
        for _ in 0..500 {
            batch.push(
                RawWatchEvent {
                    path: "/r/a".to_string(),
                    kind: WireKind::Create,
                    is_dir_hint: Some(false),
                },
                now,
            );
            batch.push(
                RawWatchEvent {
                    path: "/r/a".to_string(),
                    kind: WireKind::Delete,
                    is_dir_hint: None,
                },
                now,
            );
            assert!(batch.order.len() <= batch.max_order_entries());
        }
        assert!(batch.order.len() <= batch.max_order_entries());
        batch.push(
            RawWatchEvent {
                path: "/r/a".to_string(),
                kind: WireKind::Create,
                is_dir_hint: Some(false),
            },
            now,
        );
        let ordered = batch.take_ordered_events();
        assert_eq!(ordered.len(), 1);
        assert_eq!(ordered[0].path, "/r/a");
        assert_eq!(ordered[0].kind, WireKind::Create);
        assert!(batch.order.is_empty());
        assert!(batch.events.is_empty());

        let mut ordered_batch = PendingBatch::new(Some(3));
        for index in 0..3 {
            ordered_batch.push(
                RawWatchEvent {
                    path: format!("/r/{index}"),
                    kind: WireKind::Update,
                    is_dir_hint: None,
                },
                now,
            );
        }
        let events = ordered_batch.take_ordered_events();
        assert_eq!(
            events.iter().map(|event| event.path.as_str()).collect::<Vec<_>>(),
            vec!["/r/0", "/r/1", "/r/2"]
        );
    }

    #[test]
    fn fd_budget_reserves_rlimit_and_enforces_limits() {
        let derived = FdBudgetLimits::from_rlimit(4096, 100);
        assert_eq!(
            derived.global,
            (4096 - FD_BUDGET_RESERVE - 100).min(MAX_GLOBAL_WATCH_FDS)
        );
        assert!(derived.per_subscription >= 64);
        assert!(derived.per_subscription <= derived.global);
        let tiny = FdBudgetLimits::from_rlimit(64, 0);
        assert_eq!(tiny.global, 0);
        assert_eq!(tiny.per_subscription, 0);

        let budget = FdBudget::new(FdBudgetLimits {
            global: 4,
            per_subscription: 3,
        });
        let mut first = 0;
        assert!(budget.try_acquire(&mut first));
        assert!(budget.try_acquire(&mut first));
        assert!(budget.try_acquire(&mut first));
        assert!(!budget.try_acquire(&mut first));
        let mut second = 0;
        assert!(budget.try_acquire(&mut second));
        assert!(!budget.try_acquire(&mut second));
        assert_eq!(budget.peak_used(), 4);
        assert_eq!(budget.used_global(), 4);
        budget.release(&mut first);
        assert_eq!(budget.used_global(), 3);
        assert!(budget.try_acquire(&mut second));
        assert_eq!(budget.used_global(), 4);
        budget.release(&mut first);
        budget.release(&mut first);
        budget.release(&mut second);
        budget.release(&mut second);
        budget.release(&mut second);
        assert_eq!(budget.used_global(), 0);
    }
}
