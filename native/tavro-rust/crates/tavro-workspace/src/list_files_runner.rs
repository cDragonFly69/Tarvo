use crate::path_policy::{
    DEFAULT_MAX_PATH_BYTES, RgLineError, is_windows_absolute_path_like,
    json_serialized_string_bytes, normalize_quick_open_rg_line, should_exclude_quick_open_rel_path,
    should_include_quick_open_path,
};
use serde::{Deserialize, Serialize};
use std::{
    collections::HashSet,
    fs,
    io::{self, BufRead, Read, Write},
    path::Path,
    process::{Child, Command, Stdio},
    sync::{
        Arc, Mutex,
        atomic::{AtomicBool, AtomicU8, Ordering},
        mpsc,
    },
    thread,
    time::Duration,
};

const MAX_REQUEST_LINE_BYTES: usize = 2 * 1024 * 1024;
const STREAM_READ_CHUNK_BYTES: usize = 64 * 1024;
const DEFAULT_TIMEOUT_MS: u64 = 10_000;
const RIPGREP_MISSING_CWD_EXIT_CODE: i32 = 97;

pub const FILE_INVENTORY_MAX_BYTES: usize = 64 * 1024 * 1024;
pub const FILE_INVENTORY_MAX_PATH_BYTES: usize = 64 * 1024;
pub const QUICK_OPEN_RECENT_CANDIDATE_LIMIT: usize = 100;

const STOP_NONE: u8 = 0;
const STOP_TIMED_OUT: u8 = 2;

#[derive(Debug, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum ListFilesSource {
    Rg {
        program: String,
        #[serde(rename = "primaryArgs")]
        primary_args: Vec<String>,
        #[serde(rename = "ignoredPassArgs")]
        ignored_pass_args: Vec<String>,
        #[serde(default = "default_true", rename = "includeIgnored")]
        include_ignored: bool,
        #[serde(default, rename = "waitForCancelOnStdin")]
        wait_for_cancel_on_stdin: bool,
    },
    Stdin,
}

fn default_true() -> bool {
    true
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkspaceListFilesRequest {
    pub root_path: String,
    #[serde(default)]
    pub exclude_path_prefixes: Vec<String>,
    #[serde(default)]
    pub wsl_distro_for_output: Option<String>,
    #[serde(default)]
    pub max_results: Option<usize>,
    #[serde(default)]
    pub max_serialized_bytes: Option<usize>,
    #[serde(default)]
    pub max_inventory_bytes: Option<usize>,
    #[serde(default)]
    pub candidate_paths: Option<Vec<String>>,
    #[serde(default)]
    pub name_filter_tokens: Vec<String>,
    #[serde(default)]
    pub existing_files: Vec<String>,
    #[serde(default)]
    pub existing_serialized_bytes: Option<usize>,
    #[serde(default)]
    pub timeout_ms: Option<u64>,
    pub source: ListFilesSource,
}

#[derive(Debug, Serialize, PartialEq, Eq)]
#[serde(tag = "status", rename_all = "snake_case")]
pub enum WorkspaceListFilesResponse {
    Ok {
        files: Vec<String>,
        #[serde(rename = "serializedBytes")]
        serialized_bytes: usize,
        #[serde(rename = "parseablePathCount")]
        parseable_path_count: u64,
        #[serde(rename = "stoppedEarly")]
        stopped_early: bool,
    },
    Error {
        kind: ListFilesFailureKind,
        message: String,
        #[serde(skip_serializing_if = "Option::is_none")]
        code: Option<String>,
        #[serde(skip_serializing_if = "Option::is_none", rename = "exitCode")]
        exit_code: Option<i32>,
    },
}

#[derive(Debug, Clone, Copy, Serialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum ListFilesFailureKind {
    InvalidRequest,
    MissingCwd,
    Unavailable,
    TransientSpawn,
    SpawnFailed,
    FileInventoryCapacity,
    InvalidUtf8,
    WslBackslash,
    TimedOut,
    Cancelled,
    Killed,
    RgExit,
}

impl WorkspaceListFilesResponse {
    fn failure(kind: ListFilesFailureKind, message: impl Into<String>) -> Self {
        Self::Error {
            kind,
            message: message.into(),
            code: None,
            exit_code: None,
        }
    }

    fn failure_with_code(
        kind: ListFilesFailureKind,
        message: impl Into<String>,
        code: impl Into<String>,
    ) -> Self {
        Self::Error {
            kind,
            message: message.into(),
            code: Some(code.into()),
            exit_code: None,
        }
    }
}

struct FileInventoryBudget {
    max_bytes: usize,
    retained_bytes: usize,
    serialized_bytes: usize,
}

impl FileInventoryBudget {
    fn new(max_bytes: usize) -> Self {
        Self {
            max_bytes,
            retained_bytes: 0,
            serialized_bytes: 2,
        }
    }

    fn record(&mut self, path: &str) -> Result<(), WorkspaceListFilesResponse> {
        let retained = path.encode_utf16().count().saturating_mul(2).saturating_add(64);
        let serialized = json_serialized_string_bytes(path).saturating_add(1);
        if path.len() > FILE_INVENTORY_MAX_PATH_BYTES
            || self.retained_bytes.saturating_add(retained) > self.max_bytes
            || self.serialized_bytes.saturating_add(serialized) > self.max_bytes
        {
            return Err(WorkspaceListFilesResponse::failure(
                ListFilesFailureKind::FileInventoryCapacity,
                "File inventory is too large to retain safely. Use a filtered search.",
            ));
        }
        self.retained_bytes += retained;
        self.serialized_bytes += serialized;
        Ok(())
    }
}

struct ListAccumulator<'a> {
    root_path: &'a str,
    exclude_path_prefixes: &'a [String],
    wsl_distro_for_output: Option<&'a str>,
    candidate_set: Option<HashSet<String>>,
    name_filter_tokens: &'a [String],
    max_results: Option<usize>,
    max_serialized_bytes: Option<usize>,
    inventory_budget: Option<FileInventoryBudget>,
    files: Vec<String>,
    seen: HashSet<String>,
    serialized_bytes: usize,
    parseable_path_count: u64,
    stopped_early: bool,
}

impl<'a> ListAccumulator<'a> {
    fn new(
        request: &'a WorkspaceListFilesRequest,
        candidate_set: Option<HashSet<String>>,
    ) -> Result<Self, WorkspaceListFilesResponse> {
        let use_inventory_budget =
            request.max_results.is_none() && request.max_serialized_bytes.is_none();
        let mut inventory_budget = if use_inventory_budget {
            Some(FileInventoryBudget::new(
                request
                    .max_inventory_bytes
                    .unwrap_or(FILE_INVENTORY_MAX_BYTES),
            ))
        } else {
            None
        };
        let mut files = Vec::with_capacity(request.existing_files.len());
        let mut seen = HashSet::with_capacity(request.existing_files.len());
        let mut serialized_bytes = request.existing_serialized_bytes.unwrap_or(2);
        let compute_serialized = request.existing_serialized_bytes.is_none();
        for path in &request.existing_files {
            if seen.insert(path.clone()) {
                if let Some(budget) = inventory_budget.as_mut() {
                    budget.record(path)?;
                }
                if compute_serialized {
                    let next = json_serialized_string_bytes(path)
                        + usize::from(!files.is_empty());
                    serialized_bytes += next;
                }
                files.push(path.clone());
            }
        }
        Ok(Self {
            root_path: &request.root_path,
            exclude_path_prefixes: &request.exclude_path_prefixes,
            wsl_distro_for_output: request.wsl_distro_for_output.as_deref(),
            candidate_set,
            name_filter_tokens: &request.name_filter_tokens,
            max_results: request.max_results,
            max_serialized_bytes: request.max_serialized_bytes,
            inventory_budget,
            files,
            seen,
            serialized_bytes,
            parseable_path_count: 0,
            stopped_early: false,
        })
    }

    fn is_budget_full(&self) -> bool {
        if let Some(max_res) = self.max_results
            && self.files.len() >= max_res
        {
            return true;
        }
        if let Some(max_bytes) = self.max_serialized_bytes
            && self.serialized_bytes >= max_bytes
        {
            return true;
        }
        false
    }

    fn process_raw_line(&mut self, raw: &[u8]) -> Result<bool, WorkspaceListFilesResponse> {
        let raw_line = std::str::from_utf8(raw).map_err(|_| {
            WorkspaceListFilesResponse::failure(
                ListFilesFailureKind::InvalidUtf8,
                "rg emitted invalid UTF-8 filename bytes",
            )
        })?;
        let rel_opt =
            normalize_quick_open_rg_line(raw_line, self.root_path, self.wsl_distro_for_output)
                .map_err(|err| match err {
                    RgLineError::WslBackslash => WorkspaceListFilesResponse::failure(
                        ListFilesFailureKind::WslBackslash,
                        "Unsupported filename in search output: path contains backslash",
                    ),
                })?;
        let Some(rel_path) = rel_opt else {
            return Ok(false);
        };
        let rel = rel_path.as_ref();
        self.parseable_path_count += 1;

        if !should_include_quick_open_path(rel)
            || should_exclude_quick_open_rel_path(rel, self.exclude_path_prefixes)
        {
            return Ok(false);
        }
        if let Some(candidates) = &self.candidate_set
            && !candidates.contains(rel)
        {
            return Ok(false);
        }
        if !self.name_filter_tokens.is_empty() {
            let haystack = rel.to_lowercase();
            if !self
                .name_filter_tokens
                .iter()
                .all(|token| haystack.contains(token.as_str()))
            {
                return Ok(false);
            }
        }
        if self.seen.contains(rel) {
            return Ok(false);
        }
        if let Some(max_res) = self.max_results
            && self.files.len() >= max_res
        {
            self.stopped_early = true;
            return Ok(true);
        }
        if let Some(max_bytes) = self.max_serialized_bytes {
            let next_bytes =
                json_serialized_string_bytes(rel) + usize::from(!self.files.is_empty());
            if self.serialized_bytes + next_bytes > max_bytes {
                self.stopped_early = true;
                return Ok(true);
            }
            self.serialized_bytes += next_bytes;
        }
        if let Some(budget) = self.inventory_budget.as_mut() {
            budget.record(rel)?;
        }
        let owned = rel_path.into_owned();
        self.seen.insert(owned.clone());
        self.files.push(owned);
        if let Some(max_res) = self.max_results
            && self.files.len() >= max_res
        {
            self.stopped_early = true;
            return Ok(true);
        }
        Ok(false)
    }

    fn finalize(mut self) -> WorkspaceListFilesResponse {
        if let Some(max_res) = self.max_results
            && self.files.len() > max_res
        {
            self.files.truncate(max_res);
        }
        if let Some(max_bytes) = self.max_serialized_bytes {
            let mut bounded = Vec::with_capacity(self.files.len());
            let mut bytes = 2;
            for path in self.files {
                let next = json_serialized_string_bytes(&path) + usize::from(!bounded.is_empty());
                if bytes + next > max_bytes {
                    break;
                }
                bytes += next;
                bounded.push(path);
            }
            self.files = bounded;
            self.serialized_bytes = bytes;
        }
        WorkspaceListFilesResponse::Ok {
            files: self.files,
            serialized_bytes: self.serialized_bytes,
            parseable_path_count: self.parseable_path_count,
            stopped_early: self.stopped_early,
        }
    }
}

pub fn serve_workspace_list_files<R, W>(mut reader: R, mut writer: W) -> io::Result<()>
where
    R: BufRead + Send + 'static,
    W: Write,
{
    let response = match read_request_line(&mut reader) {
        Ok(request) => execute_workspace_list_files(request, reader),
        Err(response) => response,
    };
    serde_json::to_writer(&mut writer, &response)?;
    writer.write_all(b"\n")?;
    writer.flush()
}

fn read_request_line<R: BufRead>(
    reader: &mut R,
) -> Result<WorkspaceListFilesRequest, WorkspaceListFilesResponse> {
    let mut line = Vec::new();
    let mut total = 0_usize;
    loop {
        let available = reader.fill_buf().map_err(|error| {
            WorkspaceListFilesResponse::failure(
                ListFilesFailureKind::InvalidRequest,
                format!("failed reading workspace list-files request: {error}"),
            )
        })?;
        if available.is_empty() {
            break;
        }
        if let Some(pos) = memchr::memchr(b'\n', available) {
            total += pos;
            if total > MAX_REQUEST_LINE_BYTES {
                return Err(WorkspaceListFilesResponse::failure(
                    ListFilesFailureKind::InvalidRequest,
                    "workspace list-files request header exceeded 2 MiB limit",
                ));
            }
            line.extend_from_slice(&available[..pos]);
            reader.consume(pos + 1);
            break;
        }
        total += available.len();
        if total > MAX_REQUEST_LINE_BYTES {
            return Err(WorkspaceListFilesResponse::failure(
                ListFilesFailureKind::InvalidRequest,
                "workspace list-files request header exceeded 2 MiB limit",
            ));
        }
        line.extend_from_slice(available);
        let len = available.len();
        reader.consume(len);
    }

    if line.is_empty() {
        return Err(WorkspaceListFilesResponse::failure(
            ListFilesFailureKind::InvalidRequest,
            "missing workspace list-files JSON request header",
        ));
    }
    serde_json::from_slice(&line).map_err(|error| {
        WorkspaceListFilesResponse::failure(
            ListFilesFailureKind::InvalidRequest,
            format!("invalid workspace list-files request JSON: {error}"),
        )
    })
}

fn build_candidate_set(
    paths: &[String],
) -> Result<HashSet<String>, WorkspaceListFilesResponse> {
    if paths.len() > QUICK_OPEN_RECENT_CANDIDATE_LIMIT {
        return Err(WorkspaceListFilesResponse::failure(
            ListFilesFailureKind::InvalidRequest,
            "Too many Quick Open recent candidates.",
        ));
    }
    let mut set = HashSet::with_capacity(paths.len());
    for path in paths {
        if path.len() > DEFAULT_MAX_PATH_BYTES {
            return Err(WorkspaceListFilesResponse::failure(
                ListFilesFailureKind::InvalidRequest,
                "Quick Open recent candidate path is too large.",
            ));
        }
        if path.is_empty()
            || path.contains('\0')
            || path.starts_with('/')
            || is_windows_absolute_path_like(path)
            || path.split('/').any(|seg| seg == "..")
        {
            continue;
        }
        set.insert(path.clone());
    }
    Ok(set)
}

pub fn execute_workspace_list_files<R: BufRead + Send + 'static>(
    request: WorkspaceListFilesRequest,
    stdin_reader: R,
) -> WorkspaceListFilesResponse {
    if request.root_path.is_empty() || request.root_path.as_bytes().contains(&0) {
        return WorkspaceListFilesResponse::failure(
            ListFilesFailureKind::InvalidRequest,
            "rootPath must be non-empty without NUL bytes",
        );
    }
    let candidate_set = match request.candidate_paths.as_deref() {
        Some(paths) => match build_candidate_set(paths) {
            Ok(set) => Some(set),
            Err(err) => return err,
        },
        None => None,
    };
    let mut acc = match ListAccumulator::new(&request, candidate_set) {
        Ok(acc) => acc,
        Err(err) => return err,
    };

    match &request.source {
        ListFilesSource::Stdin => {
            if let Err(err) = consume_nul_stream(stdin_reader, &mut acc) {
                return err;
            }
            acc.finalize()
        }
        ListFilesSource::Rg {
            program,
            primary_args,
            ignored_pass_args,
            include_ignored,
            wait_for_cancel_on_stdin,
        } => {
            if program.is_empty() || program.as_bytes().contains(&0) {
                return WorkspaceListFilesResponse::failure(
                    ListFilesFailureKind::InvalidRequest,
                    "rg program path must be non-empty without NUL bytes",
                );
            }
            let timeout_ms = request.timeout_ms.unwrap_or(DEFAULT_TIMEOUT_MS);
            let active_child: Arc<Mutex<Option<Child>>> = Arc::new(Mutex::new(None));
            let cancelled = Arc::new(AtomicBool::new(false));
            let all_done = Arc::new(AtomicBool::new(false));

            if *wait_for_cancel_on_stdin {
                let cancel_child = Arc::clone(&active_child);
                let cancel_flag = Arc::clone(&cancelled);
                let done_flag = Arc::clone(&all_done);
                let mut reader = stdin_reader;
                thread::spawn(move || {
                    let mut byte = [0_u8; 1];
                    let _ = reader.read(&mut byte);
                    if !done_flag.load(Ordering::Acquire) {
                        cancel_flag.store(true, Ordering::Release);
                        if let Ok(mut guard) = cancel_child.lock()
                            && let Some(child) = guard.as_mut()
                        {
                            let _ = child.kill();
                        }
                    }
                });
            }

            let has_name_filter = !request.name_filter_tokens.is_empty();
            let result = if !*include_ignored {
                run_single_rg_pass(
                    program,
                    primary_args,
                    &request.root_path,
                    timeout_ms,
                    &active_child,
                    &cancelled,
                    &mut acc,
                )
            } else if request.candidate_paths.is_some()
                || (request.max_results.is_none() && request.max_serialized_bytes.is_none())
            {
                run_single_rg_pass(
                    program,
                    ignored_pass_args,
                    &request.root_path,
                    timeout_ms,
                    &active_child,
                    &cancelled,
                    &mut acc,
                )
            } else {
                match run_single_rg_pass(
                    program,
                    primary_args,
                    &request.root_path,
                    timeout_ms,
                    &active_child,
                    &cancelled,
                    &mut acc,
                ) {
                    Err(err) => Err(err),
                    Ok(()) => {
                        if !acc.is_budget_full() {
                            acc.stopped_early = false;
                            match run_single_rg_pass(
                                program,
                                ignored_pass_args,
                                &request.root_path,
                                timeout_ms,
                                &active_child,
                                &cancelled,
                                &mut acc,
                            ) {
                                Ok(()) => Ok(()),
                                Err(err) => {
                                    if should_rethrow_ignored_pass_error(&err, has_name_filter) {
                                        Err(err)
                                    } else {
                                        Ok(())
                                    }
                                }
                            }
                        } else {
                            Ok(())
                        }
                    }
                }
            };

            all_done.store(true, Ordering::Release);
            match result {
                Ok(()) => acc.finalize(),
                Err(err) => err,
            }
        }
    }
}

fn should_rethrow_ignored_pass_error(
    err: &WorkspaceListFilesResponse,
    has_name_filter: bool,
) -> bool {
    if !has_name_filter {
        return true;
    }
    matches!(
        err,
        WorkspaceListFilesResponse::Error {
            kind: ListFilesFailureKind::Cancelled
                | ListFilesFailureKind::Unavailable
                | ListFilesFailureKind::InvalidUtf8
                | ListFilesFailureKind::WslBackslash
                | ListFilesFailureKind::FileInventoryCapacity,
            ..
        }
    )
}

fn consume_nul_stream<R: Read>(
    mut reader: R,
    acc: &mut ListAccumulator<'_>,
) -> Result<(), WorkspaceListFilesResponse> {
    let mut chunk = vec![0_u8; STREAM_READ_CHUNK_BYTES];
    let mut pending: Vec<u8> = Vec::with_capacity(4096);
    loop {
        let bytes_read = reader.read(&mut chunk).map_err(|error| {
            WorkspaceListFilesResponse::failure(
                ListFilesFailureKind::RgExit,
                format!("failed reading rg output stream: {error}"),
            )
        })?;
        if bytes_read == 0 {
            break;
        }
        let slice = &chunk[..bytes_read];
        let mut start = 0;
        while let Some(rel_nul) = memchr::memchr(0, &slice[start..]) {
            let end = start + rel_nul;
            let stop = if pending.is_empty() {
                acc.process_raw_line(&slice[start..end])?
            } else {
                pending.extend_from_slice(&slice[start..end]);
                let res = acc.process_raw_line(&pending);
                pending.clear();
                res?
            };
            if stop {
                return Ok(());
            }
            start = end + 1;
        }
        if start < slice.len() {
            pending.extend_from_slice(&slice[start..]);
        }
    }

    if !pending.is_empty() {
        let _ = acc.process_raw_line(&pending)?;
    }
    Ok(())
}

fn is_cwd_usable(root_path: &str) -> bool {
    fs::metadata(Path::new(root_path)).is_ok_and(|meta| meta.is_dir())
}

fn transient_errno_code(error: &io::Error) -> Option<&'static str> {
    match error.raw_os_error() {
        #[cfg(unix)]
        Some(11 | 35) => Some("EAGAIN"),
        #[cfg(unix)]
        Some(12) => Some("ENOMEM"),
        #[cfg(unix)]
        Some(23) => Some("ENFILE"),
        #[cfg(unix)]
        Some(24) => Some("EMFILE"),
        _ => None,
    }
}

fn classify_spawn_error(error: &io::Error, root_path: &str) -> WorkspaceListFilesResponse {
    if let Some(code) = transient_errno_code(error) {
        return WorkspaceListFilesResponse::failure_with_code(
            ListFilesFailureKind::TransientSpawn,
            format!("rg could not start ({code}); try again"),
            code,
        );
    }
    if error.kind() == io::ErrorKind::NotFound {
        if is_cwd_usable(root_path) {
            return WorkspaceListFilesResponse::failure(
                ListFilesFailureKind::Unavailable,
                "Bundled ripgrep binary is unavailable",
            );
        }
        return WorkspaceListFilesResponse::failure(
            ListFilesFailureKind::MissingCwd,
            format!("Search root is not reachable: {root_path}"),
        );
    }
    WorkspaceListFilesResponse::failure(
        ListFilesFailureKind::SpawnFailed,
        format!("rg failed to start: {error}"),
    )
}

fn run_single_rg_pass(
    program: &str,
    args: &[String],
    root_path: &str,
    timeout_ms: u64,
    active_child: &Arc<Mutex<Option<Child>>>,
    cancelled: &Arc<AtomicBool>,
    acc: &mut ListAccumulator<'_>,
) -> Result<(), WorkspaceListFilesResponse> {
    if cancelled.load(Ordering::Acquire) {
        return Err(WorkspaceListFilesResponse::failure(
            ListFilesFailureKind::Cancelled,
            "File listing was cancelled",
        ));
    }
    if !is_cwd_usable(root_path) {
        return Err(WorkspaceListFilesResponse::failure(
            ListFilesFailureKind::MissingCwd,
            format!("Search root is not reachable: {root_path}"),
        ));
    }

    let mut child = match Command::new(program)
        .args(args)
        .current_dir(root_path)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
    {
        Ok(child) => child,
        Err(error) => return Err(classify_spawn_error(&error, root_path)),
    };

    let stdout = match child.stdout.take() {
        Some(stdout) => stdout,
        None => {
            let _ = child.kill();
            let _ = child.wait();
            return Err(WorkspaceListFilesResponse::failure(
                ListFilesFailureKind::SpawnFailed,
                "rg stdout pipe unavailable",
            ));
        }
    };

    {
        if let Ok(mut guard) = active_child.lock() {
            *guard = Some(child);
        }
    }

    if cancelled.load(Ordering::Acquire) {
        if let Ok(mut guard) = active_child.lock()
            && let Some(mut c) = guard.take()
        {
            let _ = c.kill();
            let _ = c.wait();
        }
        return Err(WorkspaceListFilesResponse::failure(
            ListFilesFailureKind::Cancelled,
            "File listing was cancelled",
        ));
    }

    let pass_done = Arc::new(AtomicBool::new(false));
    let stop_reason = Arc::new(AtomicU8::new(STOP_NONE));
    let (done_tx, done_rx) = mpsc::channel::<()>();

    let timeout_child = Arc::clone(active_child);
    let timeout_done = Arc::clone(&pass_done);
    let timeout_reason = Arc::clone(&stop_reason);
    let timeout_handle = thread::spawn(move || {
        if timeout_ms == 0 {
            return;
        }
        if done_rx.recv_timeout(Duration::from_millis(timeout_ms)).is_err()
            && !timeout_done.load(Ordering::Acquire)
        {
            let _ = timeout_reason.compare_exchange(
                STOP_NONE,
                STOP_TIMED_OUT,
                Ordering::AcqRel,
                Ordering::Acquire,
            );
            if let Ok(mut guard) = timeout_child.lock()
                && let Some(c) = guard.as_mut()
            {
                let _ = c.kill();
            }
        }
    });

    let before_count = acc.parseable_path_count;
    let stream_result = consume_nul_stream(stdout, acc);
    let stopped_early = acc.stopped_early;
    let pass_parseable_count = acc.parseable_path_count - before_count;

    if (stream_result.is_err() || stopped_early)
        && let Ok(mut guard) = active_child.lock()
        && let Some(c) = guard.as_mut()
    {
        let _ = c.kill();
    }

    pass_done.store(true, Ordering::Release);
    let _ = done_tx.send(());
    let _ = timeout_handle.join();

    let exit_status = match active_child.lock() {
        Ok(mut guard) => guard.take().and_then(|mut c| c.wait().ok()),
        Err(_) => None,
    };

    if cancelled.load(Ordering::Acquire) {
        return Err(WorkspaceListFilesResponse::failure(
            ListFilesFailureKind::Cancelled,
            "File listing was cancelled",
        ));
    }
    if stop_reason.load(Ordering::Acquire) == STOP_TIMED_OUT {
        return Err(WorkspaceListFilesResponse::failure(
            ListFilesFailureKind::TimedOut,
            "rg list timed out",
        ));
    }
    stream_result?;
    if stopped_early {
        return Ok(());
    }

    if let Some(status) = exit_status {
        #[cfg(unix)]
        {
            use std::os::unix::process::ExitStatusExt;
            if let Some(sig) = status.signal() {
                return Err(WorkspaceListFilesResponse::failure(
                    ListFilesFailureKind::Killed,
                    format!("rg killed by signal {sig}"),
                ));
            }
        }
        if let Some(code) = status.code() {
            if code == RIPGREP_MISSING_CWD_EXIT_CODE {
                return Err(WorkspaceListFilesResponse::failure(
                    ListFilesFailureKind::MissingCwd,
                    format!("Search root is not reachable: {root_path}"),
                ));
            }
            if code == 0 || code == 1 || (code == 2 && pass_parseable_count > 0) {
                return Ok(());
            }
            return Err(WorkspaceListFilesResponse::Error {
                kind: ListFilesFailureKind::RgExit,
                message: format!("rg exited with code {code}"),
                code: None,
                exit_code: Some(code),
            });
        }
    }

    Err(WorkspaceListFilesResponse::failure(
        ListFilesFailureKind::RgExit,
        "rg exited without status code",
    ))
}
