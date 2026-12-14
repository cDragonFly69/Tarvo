use crate::watcher_ops::{
    RootPathRewriter, WatcherSubscribeOptions, with_macos_protected_watch_exclusions,
};
use regex::Regex;
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::fs;
use std::io::{self, BufRead, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{self, RecvTimeoutError, SyncSender, TrySendError};
use std::sync::Arc;
use std::thread::{self, JoinHandle};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

pub const MAX_FILE_WATCH_SUBSCRIPTIONS: usize = 64;
const EVENT_QUEUE_CAPACITY: usize = 1024;
const DEFAULT_MAX_PENDING_EVENTS: usize = 5_000;
const MAX_PENDING_EVENTS_HARD: usize = 20_000;
const DEBOUNCE_WINDOW: Duration = Duration::from_millis(20);
const OVERFLOW_COALESCE_WINDOW: Duration = Duration::from_millis(200);
const LOOP_TICK: Duration = Duration::from_millis(5);
const SHALLOW_POLL_INTERVAL: Duration = Duration::from_millis(50);
#[cfg(not(target_os = "macos"))]
const SNAPSHOT_POLL_INTERVAL: Duration = Duration::from_millis(100);
const CANARY_INTERVAL: Duration = Duration::from_secs(10);
const CANARY_TIMEOUT: Duration = Duration::from_secs(5);
#[cfg(not(target_os = "macos"))]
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

impl IgnoreRules {
    fn new(
        root: &str,
        opts: &WatcherSubscribeOptions,
    ) -> Result<Self, String> {
        let mut names = HashSet::new();
        let mut ignore_paths = Vec::new();
        for value in opts.ignore.as_deref().unwrap_or(&[]) {
            let trimmed = value.trim();
            if trimmed.is_empty() {
                continue;
            }
            if Path::new(trimmed).is_absolute() || trimmed.contains('/') || trimmed.contains('\\') {
                ignore_paths.push(PathBuf::from(trimmed));
            } else {
                names.insert(trimmed.to_string());
            }
        }
        for value in opts.ignore_paths.as_deref().unwrap_or(&[]) {
            if !value.is_empty() {
                ignore_paths.push(PathBuf::from(value));
            }
        }
        let mut globs = Vec::new();
        for pattern in opts.ignore_globs.as_deref().unwrap_or(&[]) {
            let compiled = Regex::new(pattern)
                .map_err(|error| format!("invalid ignoreGlobs pattern: {error}"))?;
            globs.push(compiled);
        }
        Ok(Self {
            root: PathBuf::from(root),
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
        let metadata = fs::metadata(path).ok()?;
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
    ) -> Result<Self, String> {
        #[cfg(target_os = "macos")]
        {
            Ok(Self {
                _inner: kqueue_backend::KqueueWatcher::start(root, ignore, emit)?,
            })
        }
        #[cfg(not(target_os = "macos"))]
        {
            Ok(Self {
                _inner: snapshot_backend::SnapshotWatcher::start(root, ignore, emit)?,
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
        let root_metadata = fs::metadata(&root_path)
            .map_err(|error| format!("cannot access watcher root {requested_dir}: {error}"))?;
        if !root_metadata.is_dir() {
            return Err(format!("Shallow watcher root is not a directory: {requested_dir}"));
        }
        let mut targets = Vec::new();
        let mut seen = HashSet::new();
        for relative in include {
            let mut path = root_path.clone();
            let mut had_segment = false;
            for segment in relative
                .split(['/', '\\'])
                .filter(|segment| !segment.is_empty())
            {
                path.push(segment);
                had_segment = true;
            }
            if had_segment {
                let key = path.to_string_lossy().into_owned();
                if seen.insert(key) {
                    targets.push(path);
                }
            }
        }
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
                let root_missing = match fs::metadata(&watch_root_owned) {
                    Ok(metadata) => !metadata.is_dir(),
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
            self.order.push(event.path.clone());
            self.events.insert(event.path.clone(), event);
        }
        if self.events.len() > self.limit {
            self.mark_overflow();
        }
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
        let order = std::mem::take(&mut self.pending.order);
        let events = std::mem::take(&mut self.pending.events);
        self.pending.first_at = None;
        let include_directory_metadata = self.delivery.include_directory_metadata;
        let mut wire = Vec::with_capacity(order.len());
        for key in order {
            let Some(event) = events.get(&key) else {
                continue;
            };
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
    subscriptions: HashMap<u64, Subscription>,
    canary: Option<CanaryState>,
    shutdown: bool,
}

impl FileWatchService {
    fn new(tx: SyncSender<ServiceInput>) -> Self {
        let canary = start_canary(tx.clone());
        Self {
            tx,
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
        let watcher = RecursiveWatcher::start(Path::new(&watch_root), Some(ignore), emit)?;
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

fn start_canary(tx: SyncSender<ServiceInput>) -> Option<CanaryState> {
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
    let watcher = match RecursiveWatcher::start(&dir, None, emit) {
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
    use super::{BackendEvent, BackendEventKind, EmitEvents, IgnoreRules};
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

        fn close_fd(&self, fd: RawFd) {
            if fd >= 0 {
                unsafe {
                    libc::close(fd);
                }
            }
        }

        fn is_ignored(&self, path: &Path) -> bool {
            if let Some(rules) = &self.ignore {
                return rules.is_ignored(&path.to_string_lossy());
            }
            false
        }

        fn read_entries(&self, directory: &Path) -> io::Result<Vec<(OsString, PathBuf, EntryIdentity)>> {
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

        fn add_file_watch(&mut self, path: &Path) {
            if self.files.contains_key(path) {
                return;
            }
            let Ok(fd) = open_event_fd(path, false) else {
                return;
            };
            if let Err(error) = self.register_fd(fd, FILE_FFLAGS) {
                eprintln!(
                    "[tavro-rust file-watch] failed to watch {}: {error}",
                    path.display()
                );
                self.close_fd(fd);
                return;
            }
            self.files.insert(path.to_path_buf(), FileWatch { fd });
            self.files_by_fd.insert(fd, path.to_path_buf());
        }

        fn remove_file_watch(&mut self, path: &Path) {
            if let Some(watch) = self.files.remove(path) {
                self.files_by_fd.remove(&watch.fd);
                self.close_fd(watch.fd);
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
            let fd = open_event_fd(directory, true).map_err(|error| {
                format!(
                    "failed to open watcher root {}: {error}",
                    directory.display()
                )
            })?;
            if let Err(error) = self.register_fd(fd, DIR_FFLAGS) {
                self.close_fd(fd);
                return Err(format!(
                    "failed to watch directory {}: {error}",
                    directory.display()
                ));
            }
            let entries = self.read_entries(directory).unwrap_or_default();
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
                    KIND_FILE => self.add_file_watch(&path),
                    _ => {}
                }
            }
            self.dirs.insert(
                directory.to_path_buf(),
                DirWatch { fd, snapshot },
            );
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
                    self.close_fd(watch.fd);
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
                            KIND_FILE => self.add_file_watch(&path),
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
                                self.add_file_watch(&path);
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
                        if flags & (libc::NOTE_DELETE | libc::NOTE_REVOKE) != 0 && dir_path == self.root {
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
                self.close_fd(fd);
            }
            let file_fds: Vec<RawFd> = self.files_by_fd.drain().map(|(fd, _)| fd).collect();
            self.files.clear();
            for fd in file_fds {
                self.close_fd(fd);
            }
            self.close_fd(self.wake_read);
            self.wake_read = -1;
            self.close_fd(self.kq);
            self.kq = -1;
        }
    }
}

#[cfg(not(target_os = "macos"))]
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
        ) -> Result<Self, String> {
            if !fs::metadata(root).map(|m| m.is_dir()).unwrap_or(false) {
                return Err(format!(
                    "watcher root is not a directory: {}",
                    root.display()
                ));
            }
            let mut initial = HashMap::new();
            let root_text = root.to_string_lossy().into_owned();
            if !collect_snapshot(root, ignore.as_deref(), &mut initial) {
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
                    if !fs::metadata(root).map(|m| m.is_dir()).unwrap_or(false) {
                        emit(vec![BackendEvent {
                            path: root_text.clone(),
                            kind: BackendEventKind::RootChanged,
                            is_dir: None,
                        }]);
                        break;
                    }
                    let mut next = HashMap::new();
                    if !collect_snapshot(root, ignore.as_deref(), &mut next) {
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
}

#[cfg(test)]
mod tests {
    use super::*;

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
}
