use crate::{
    path_policy::{
        DEFAULT_MAX_PATH_BYTES, RgLineError, normalize_quick_open_rg_line,
        should_exclude_quick_open_rel_path, should_include_quick_open_path,
    },
    quick_open_ranker::{QUICK_OPEN_QUERY_MAX_BYTES, QuickOpenPathRanker},
};
use serde::{Deserialize, Serialize};
use std::{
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

const MAX_REQUEST_LINE_BYTES: usize = 1024 * 1024;
const STREAM_READ_CHUNK_BYTES: usize = 64 * 1024;
const DEFAULT_TIMEOUT_MS: u64 = 10_000;
const RIPGREP_MISSING_CWD_EXIT_CODE: i32 = 97;

const STOP_NONE: u8 = 0;
const STOP_CANCELLED: u8 = 1;
const STOP_TIMED_OUT: u8 = 2;

#[derive(Debug, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum PathSearchSource {
    Rg {
        program: String,
        args: Vec<String>,
        #[serde(default, rename = "waitForCancelOnStdin")]
        wait_for_cancel_on_stdin: bool,
    },
    Stdin,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkspacePathSearchRequest {
    pub root_path: String,
    pub query: String,
    pub limit: usize,
    #[serde(default)]
    pub exclude_path_prefixes: Vec<String>,
    #[serde(default)]
    pub wsl_distro_for_output: Option<String>,
    #[serde(default)]
    pub max_path_bytes: Option<usize>,
    #[serde(default)]
    pub timeout_ms: Option<u64>,
    pub source: PathSearchSource,
}

#[derive(Debug, Serialize, PartialEq, Eq)]
#[serde(tag = "status", rename_all = "snake_case")]
pub enum WorkspacePathSearchResponse {
    Ok {
        paths: Vec<String>,
        #[serde(rename = "totalCount")]
        total_count: u64,
        truncated: bool,
    },
    Error {
        kind: FailureKind,
        message: String,
        #[serde(skip_serializing_if = "Option::is_none")]
        code: Option<String>,
        #[serde(skip_serializing_if = "Option::is_none", rename = "exitCode")]
        exit_code: Option<i32>,
    },
}

#[derive(Debug, Clone, Copy, Serialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum FailureKind {
    InvalidRequest,
    MissingCwd,
    Unavailable,
    TransientSpawn,
    SpawnFailed,
    PathTooLarge,
    InvalidUtf8,
    WslBackslash,
    TimedOut,
    Cancelled,
    Killed,
    RgExit,
}

impl WorkspacePathSearchResponse {
    fn failure(kind: FailureKind, message: impl Into<String>) -> Self {
        Self::Error {
            kind,
            message: message.into(),
            code: None,
            exit_code: None,
        }
    }

    fn failure_with_code(
        kind: FailureKind,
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

pub fn serve_workspace_search_paths<R, W>(mut reader: R, mut writer: W) -> io::Result<()>
where
    R: BufRead + Send + 'static,
    W: Write,
{
    let response = match read_request_line(&mut reader) {
        Ok(request) => execute_workspace_search_paths(request, reader),
        Err(response) => response,
    };
    serde_json::to_writer(&mut writer, &response)?;
    writer.write_all(b"\n")?;
    writer.flush()
}

fn read_request_line<R: BufRead>(
    reader: &mut R,
) -> Result<WorkspacePathSearchRequest, WorkspacePathSearchResponse> {
    let mut line = Vec::new();
    let mut total = 0_usize;
    loop {
        let available = reader.fill_buf().map_err(|error| {
            WorkspacePathSearchResponse::failure(
                FailureKind::InvalidRequest,
                format!("failed reading workspace search request: {error}"),
            )
        })?;
        if available.is_empty() {
            break;
        }
        if let Some(pos) = memchr::memchr(b'\n', available) {
            if total + pos > MAX_REQUEST_LINE_BYTES {
                return Err(WorkspacePathSearchResponse::failure(
                    FailureKind::InvalidRequest,
                    "workspace search request exceeds 1 MiB limit",
                ));
            }
            line.extend_from_slice(&available[..pos]);
            reader.consume(pos + 1);
            break;
        }
        if total + available.len() > MAX_REQUEST_LINE_BYTES {
            return Err(WorkspacePathSearchResponse::failure(
                FailureKind::InvalidRequest,
                "workspace search request exceeds 1 MiB limit",
            ));
        }
        let len = available.len();
        line.extend_from_slice(available);
        total += len;
        reader.consume(len);
    }
    if line.is_empty() {
        return Err(WorkspacePathSearchResponse::failure(
            FailureKind::InvalidRequest,
            "missing workspace search request",
        ));
    }
    serde_json::from_slice(&line).map_err(|error| {
        WorkspacePathSearchResponse::failure(
            FailureKind::InvalidRequest,
            format!("invalid workspace search request: {error}"),
        )
    })
}

pub fn execute_workspace_search_paths<R: BufRead + Send + 'static>(
    request: WorkspacePathSearchRequest,
    stdin_reader: R,
) -> WorkspacePathSearchResponse {
    if request.root_path.is_empty() || request.root_path.as_bytes().contains(&0) {
        return WorkspacePathSearchResponse::failure(
            FailureKind::InvalidRequest,
            "rootPath must be a non-empty path without NUL bytes",
        );
    }
    if request.limit == 0
        || request.query.trim().is_empty()
        || request.query.len() > QUICK_OPEN_QUERY_MAX_BYTES
    {
        return WorkspacePathSearchResponse::Ok {
            paths: Vec::new(),
            total_count: 0,
            truncated: false,
        };
    }

    let max_path_bytes = request.max_path_bytes.unwrap_or(DEFAULT_MAX_PATH_BYTES);
    match request.source {
        PathSearchSource::Stdin => run_stdin_stream(
            stdin_reader,
            &request.root_path,
            &request.query,
            request.limit,
            &request.exclude_path_prefixes,
            request.wsl_distro_for_output.as_deref(),
            max_path_bytes,
        ),
        PathSearchSource::Rg {
            program,
            args,
            wait_for_cancel_on_stdin,
        } => run_rg_search(
            &program,
            &args,
            wait_for_cancel_on_stdin,
            stdin_reader,
            &request.root_path,
            &request.query,
            request.limit,
            &request.exclude_path_prefixes,
            request.wsl_distro_for_output.as_deref(),
            max_path_bytes,
            request.timeout_ms.unwrap_or(DEFAULT_TIMEOUT_MS),
        ),
    }
}

struct StreamContext<'a> {
    root_path: &'a str,
    exclude_path_prefixes: &'a [String],
    wsl_distro_for_output: Option<&'a str>,
    max_path_bytes: usize,
    ranker: QuickOpenPathRanker,
    parseable_path_count: u64,
}

impl<'a> StreamContext<'a> {
    fn new(
        root_path: &'a str,
        query: &str,
        limit: usize,
        exclude_path_prefixes: &'a [String],
        wsl_distro_for_output: Option<&'a str>,
        max_path_bytes: usize,
    ) -> Self {
        Self {
            root_path,
            exclude_path_prefixes,
            wsl_distro_for_output,
            max_path_bytes,
            ranker: QuickOpenPathRanker::new(query, limit),
            parseable_path_count: 0,
        }
    }

    fn process_record(&mut self, bytes: &[u8]) -> Result<(), WorkspacePathSearchResponse> {
        let raw_line = std::str::from_utf8(bytes).map_err(|_| {
            WorkspacePathSearchResponse::failure(
                FailureKind::InvalidUtf8,
                "File listing contains a filename that is not valid UTF-8",
            )
        })?;
        let rel_path = normalize_quick_open_rg_line(
            raw_line,
            self.root_path,
            self.wsl_distro_for_output,
        )
        .map_err(|error| match error {
            RgLineError::WslBackslash => WorkspacePathSearchResponse::failure(
                FailureKind::WslBackslash,
                "WSL filenames containing a backslash cannot be opened through Windows paths",
            ),
        })?;
        let Some(rel_path) = rel_path else {
            return Ok(());
        };
        self.parseable_path_count += 1;
        if should_include_quick_open_path(&rel_path)
            && !should_exclude_quick_open_rel_path(&rel_path, self.exclude_path_prefixes)
        {
            self.ranker.consider(&rel_path);
        }
        Ok(())
    }
}

fn consume_nul_stream<R: Read>(
    mut stream: R,
    ctx: &mut StreamContext<'_>,
) -> Result<(), WorkspacePathSearchResponse> {
    let mut chunk = vec![0_u8; STREAM_READ_CHUNK_BYTES];
    let mut pending: Vec<u8> = Vec::new();

    loop {
        let read = match stream.read(&mut chunk) {
            Ok(0) => break,
            Ok(n) => n,
            Err(error) if error.kind() == io::ErrorKind::Interrupted => continue,
            Err(error) => {
                return Err(WorkspacePathSearchResponse::failure(
                    FailureKind::RgExit,
                    format!("failed reading file listing stream: {error}"),
                ));
            }
        };
        let slice = &chunk[..read];
        let mut cursor = 0_usize;
        while cursor < slice.len() {
            let delim = memchr::memchr(0, &slice[cursor..]).map(|offset| cursor + offset);
            let end = delim.unwrap_or(slice.len());
            let segment = &slice[cursor..end];
            if pending.len() + segment.len() > ctx.max_path_bytes {
                pending.clear();
                return Err(WorkspacePathSearchResponse::failure(
                    FailureKind::PathTooLarge,
                    "Quick Open file path exceeds the listing limit",
                ));
            }
            if let Some(delim_idx) = delim {
                if pending.is_empty() {
                    ctx.process_record(segment)?;
                } else {
                    pending.extend_from_slice(segment);
                    ctx.process_record(&pending)?;
                    pending.clear();
                }
                cursor = delim_idx + 1;
            } else {
                pending.extend_from_slice(segment);
                break;
            }
        }
    }

    if !pending.is_empty() {
        ctx.process_record(&pending)?;
    }
    Ok(())
}

fn run_stdin_stream<R: BufRead>(
    stdin_reader: R,
    root_path: &str,
    query: &str,
    limit: usize,
    exclude_path_prefixes: &[String],
    wsl_distro_for_output: Option<&str>,
    max_path_bytes: usize,
) -> WorkspacePathSearchResponse {
    let mut ctx = StreamContext::new(
        root_path,
        query,
        limit,
        exclude_path_prefixes,
        wsl_distro_for_output,
        max_path_bytes,
    );
    if let Err(failure) = consume_nul_stream(stdin_reader, &mut ctx) {
        return failure;
    }
    let (paths, total_count) = ctx.ranker.finish();
    WorkspacePathSearchResponse::Ok {
        paths,
        total_count,
        truncated: total_count > limit as u64,
    }
}

fn is_cwd_usable(root_path: &str) -> bool {
    fs::metadata(Path::new(root_path)).is_ok_and(|meta| meta.is_dir())
}

fn transient_errno_code(error: &io::Error) -> Option<&'static str> {
    #[cfg(unix)]
    {
        match error.raw_os_error() {
            Some(11) | Some(35) => Some("EAGAIN"), // EAGAIN on Linux (11) / macOS (35)
            Some(24) => Some("EMFILE"),
            Some(23) => Some("ENFILE"),
            Some(12) => Some("ENOMEM"),
            Some(26) => Some("ETXTBSY"),
            _ => None,
        }
    }
    #[cfg(not(unix))]
    {
        match error.kind() {
            io::ErrorKind::WouldBlock => Some("EAGAIN"),
            io::ErrorKind::OutOfMemory => Some("ENOMEM"),
            _ => None,
        }
    }
}

fn classify_spawn_error(error: &io::Error, root_path: &str) -> WorkspacePathSearchResponse {
    if let Some(code) = transient_errno_code(error) {
        return WorkspacePathSearchResponse::failure_with_code(
            FailureKind::TransientSpawn,
            format!("rg failed to start ({code})"),
            code,
        );
    }
    if !is_cwd_usable(root_path) {
        return WorkspacePathSearchResponse::failure(
            FailureKind::MissingCwd,
            format!("Search root is not reachable: {root_path}"),
        );
    }
    if matches!(
        error.kind(),
        io::ErrorKind::NotFound | io::ErrorKind::PermissionDenied
    ) || error.raw_os_error() == Some(8)
    {
        return WorkspacePathSearchResponse::failure(
            FailureKind::Unavailable,
            "ripgrep is unavailable",
        );
    }
    WorkspacePathSearchResponse::failure(
        FailureKind::SpawnFailed,
        format!("rg failed to start ({error})"),
    )
}

#[allow(clippy::too_many_arguments)]
fn run_rg_search<R: BufRead + Send + 'static>(
    program: &str,
    args: &[String],
    wait_for_cancel_on_stdin: bool,
    mut stdin_reader: R,
    root_path: &str,
    query: &str,
    limit: usize,
    exclude_path_prefixes: &[String],
    wsl_distro_for_output: Option<&str>,
    max_path_bytes: usize,
    timeout_ms: u64,
) -> WorkspacePathSearchResponse {
    if program.is_empty() || program.as_bytes().contains(&0) {
        return WorkspacePathSearchResponse::failure(
            FailureKind::InvalidRequest,
            "rg program path must be non-empty without NUL bytes",
        );
    }
    if !is_cwd_usable(root_path) {
        return WorkspacePathSearchResponse::failure(
            FailureKind::MissingCwd,
            format!("Search root is not reachable: {root_path}"),
        );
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
        Err(error) => return classify_spawn_error(&error, root_path),
    };

    let stdout = match child.stdout.take() {
        Some(stdout) => stdout,
        None => {
            let _ = child.kill();
            let _ = child.wait();
            return WorkspacePathSearchResponse::failure(
                FailureKind::SpawnFailed,
                "rg stdout pipe unavailable",
            );
        }
    };

    let shared_child: Arc<Mutex<Child>> = Arc::new(Mutex::new(child));
    let done = Arc::new(AtomicBool::new(false));
    let stop_reason = Arc::new(AtomicU8::new(STOP_NONE));
    let (done_tx, done_rx) = mpsc::channel::<()>();

    // Timeout watchdog kills rg if scan exceeds timeout_ms.
    let timeout_child = Arc::clone(&shared_child);
    let timeout_done = Arc::clone(&done);
    let timeout_reason = Arc::clone(&stop_reason);
    let timeout_handle = thread::spawn(move || {
        if timeout_ms == 0 {
            return;
        }
        if done_rx
            .recv_timeout(Duration::from_millis(timeout_ms))
            .is_err()
            && !timeout_done.load(Ordering::Acquire)
        {
            let _ = timeout_reason.compare_exchange(
                STOP_NONE,
                STOP_TIMED_OUT,
                Ordering::AcqRel,
                Ordering::Acquire,
            );
            if let Ok(mut guard) = timeout_child.lock() {
                let _ = guard.kill();
            }
        }
    });

    // Optional stdin-EOF cancel watcher: host closes/destroys stdin on AbortSignal.
    if wait_for_cancel_on_stdin {
        let cancel_child = Arc::clone(&shared_child);
        let cancel_done = Arc::clone(&done);
        let cancel_reason = Arc::clone(&stop_reason);
        thread::spawn(move || {
            let mut byte = [0_u8; 1];
            let _ = stdin_reader.read(&mut byte);
            if !cancel_done.load(Ordering::Acquire) {
                let _ = cancel_reason.compare_exchange(
                    STOP_NONE,
                    STOP_CANCELLED,
                    Ordering::AcqRel,
                    Ordering::Acquire,
                );
                if let Ok(mut guard) = cancel_child.lock() {
                    let _ = guard.kill();
                }
            }
        });
    }

    let mut ctx = StreamContext::new(
        root_path,
        query,
        limit,
        exclude_path_prefixes,
        wsl_distro_for_output,
        max_path_bytes,
    );
    let stream_result = consume_nul_stream(stdout, &mut ctx);
    if stream_result.is_err()
        && let Ok(mut guard) = shared_child.lock()
    {
        let _ = guard.kill();
    }

    let exit_status = crate::wait_for_rg(|| {
        shared_child
            .lock()
            .map_err(|_| io::Error::other("rg lock poisoned"))?
            .try_wait()
    });
    done.store(true, Ordering::Release);
    let _ = done_tx.send(());
    let _ = timeout_handle.join();

    let reason = stop_reason.load(Ordering::Acquire);
    if reason == STOP_CANCELLED {
        return WorkspacePathSearchResponse::failure(
            FailureKind::Cancelled,
            "File listing was cancelled",
        );
    }
    if reason == STOP_TIMED_OUT {
        return WorkspacePathSearchResponse::failure(
            FailureKind::TimedOut,
            "rg file-path search timed out",
        );
    }
    if let Err(failure) = stream_result {
        return failure;
    }

    if let Some(status) = exit_status {
        #[cfg(unix)]
        {
            use std::os::unix::process::ExitStatusExt;
            if let Some(sig) = status.signal() {
                return WorkspacePathSearchResponse::failure(
                    FailureKind::Killed,
                    format!("rg killed by signal {sig}"),
                );
            }
        }
        if let Some(code) = status.code() {
            if code == RIPGREP_MISSING_CWD_EXIT_CODE {
                return WorkspacePathSearchResponse::failure(
                    FailureKind::MissingCwd,
                    format!("Search root is not reachable: {root_path}"),
                );
            }
            if code == 0 || code == 1 || (code == 2 && ctx.parseable_path_count > 0) {
                let (paths, total_count) = ctx.ranker.finish();
                return WorkspacePathSearchResponse::Ok {
                    paths,
                    total_count,
                    truncated: total_count > limit as u64,
                };
            }
            return WorkspacePathSearchResponse::Error {
                kind: FailureKind::RgExit,
                message: format!("rg exited with code {code}"),
                code: None,
                exit_code: Some(code),
            };
        }
    }

    WorkspacePathSearchResponse::failure(FailureKind::RgExit, "rg exited without status code")
}
