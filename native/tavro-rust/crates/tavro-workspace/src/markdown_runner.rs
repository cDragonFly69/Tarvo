use crate::path_policy::{join_search_root, normalize_relative_path};
use icu_collator::{Collator, options::CollatorOptions};
use icu_locale::locale;
use serde::{Deserialize, Serialize};
use std::{
    cmp::Ordering as CmpOrdering,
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
const DEFAULT_TIMEOUT_MS: u64 = 15_000;
const MAX_STDERR_BYTES: usize = 4096;
const RIPGREP_MISSING_CWD_EXIT_CODE: i32 = 97;

pub const MARKDOWN_DOCUMENT_LISTING_MAX_DOCUMENTS: usize = 20_000;
pub const MARKDOWN_DOCUMENT_LISTING_MAX_METADATA_BYTES: usize = 8 * 1024 * 1024;
pub const MARKDOWN_DOCUMENT_LISTING_MAX_PATH_BYTES: usize = 64 * 1024;
const MARKDOWN_DOCUMENT_RETAINED_OVERHEAD_BYTES: usize = 256;

const STOP_NONE: u8 = 0;
const STOP_CANCELLED: u8 = 1;
const STOP_TIMED_OUT: u8 = 2;

#[derive(Debug, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum MarkdownListSource {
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
pub struct WorkspaceListMarkdownRequest {
    pub root_path: String,
    #[serde(default)]
    pub wsl_distro_for_output: Option<String>,
    #[serde(default = "default_true")]
    pub allow_partial_listing: bool,
    #[serde(default)]
    pub max_documents: Option<usize>,
    #[serde(default)]
    pub max_metadata_bytes: Option<usize>,
    #[serde(default)]
    pub max_path_bytes: Option<usize>,
    #[serde(default)]
    pub timeout_ms: Option<u64>,
    pub source: MarkdownListSource,
}

fn default_true() -> bool {
    true
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct MarkdownDocumentEntry {
    pub file_path: String,
    pub relative_path: String,
    pub basename: String,
    pub name: String,
}

#[derive(Debug, Serialize, PartialEq, Eq)]
#[serde(tag = "status", rename_all = "snake_case")]
pub enum WorkspaceListMarkdownResponse {
    Ok {
        documents: Vec<MarkdownDocumentEntry>,
    },
    Error {
        kind: MarkdownFailureKind,
        message: String,
        #[serde(skip_serializing_if = "Option::is_none")]
        code: Option<String>,
        #[serde(skip_serializing_if = "Option::is_none", rename = "exitCode")]
        exit_code: Option<i32>,
    },
}

#[derive(Debug, Clone, Copy, Serialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum MarkdownFailureKind {
    InvalidRequest,
    MissingCwd,
    Unavailable,
    TransientSpawn,
    SpawnFailed,
    CapacityExceeded,
    InvalidUtf8,
    WslBackslash,
    InvalidPath,
    IncompletePath,
    TimedOut,
    Cancelled,
    Killed,
    RgExit,
}

impl WorkspaceListMarkdownResponse {
    fn failure(kind: MarkdownFailureKind, message: impl Into<String>) -> Self {
        Self::Error {
            kind,
            message: message.into(),
            code: None,
            exit_code: None,
        }
    }

    fn failure_with_code(
        kind: MarkdownFailureKind,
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

fn clamp_limit(requested: Option<usize>, maximum: usize) -> usize {
    match requested {
        Some(v) if v > 0 => v.min(maximum),
        _ => maximum,
    }
}

/// Match Node's `posix.extname(basename)`: returns the suffix from the last `.` (excluding leading dot).
fn posix_extname(basename: &str) -> &str {
    let bytes = basename.as_bytes();
    let mut start_dot: Option<usize> = None;
    let mut start_part = 0;
    for (i, &b) in bytes.iter().enumerate() {
        if b == b'/' {
            start_part = i + 1;
            start_dot = None;
        } else if b == b'.' {
            start_dot = Some(i);
        }
    }
    match start_dot {
        Some(dot) if dot > start_part => &basename[dot..],
        _ => "",
    }
}

fn is_markdown_extension(ext: &str) -> bool {
    ext.eq_ignore_ascii_case(".md")
        || ext.eq_ignore_ascii_case(".mdx")
        || ext.eq_ignore_ascii_case(".markdown")
}

struct MarkdownCollector<'a> {
    root_path: &'a str,
    windows_output: bool,
    max_documents: usize,
    max_metadata_bytes: usize,
    max_path_bytes: usize,
    metadata_bytes: usize,
    documents: Vec<MarkdownDocumentEntry>,
}

impl<'a> MarkdownCollector<'a> {
    fn new(request: &'a WorkspaceListMarkdownRequest) -> Self {
        Self {
            root_path: &request.root_path,
            windows_output: request.wsl_distro_for_output.is_some(),
            max_documents: clamp_limit(
                request.max_documents,
                MARKDOWN_DOCUMENT_LISTING_MAX_DOCUMENTS,
            ),
            max_metadata_bytes: clamp_limit(
                request.max_metadata_bytes,
                MARKDOWN_DOCUMENT_LISTING_MAX_METADATA_BYTES,
            ),
            max_path_bytes: clamp_limit(
                request.max_path_bytes,
                MARKDOWN_DOCUMENT_LISTING_MAX_PATH_BYTES,
            ),
            metadata_bytes: 0,
            documents: Vec::new(),
        }
    }

    fn process_raw_path(&mut self, raw: &[u8]) -> Result<(), WorkspaceListMarkdownResponse> {
        if raw.len() > self.max_path_bytes {
            return Err(WorkspaceListMarkdownResponse::failure(
                MarkdownFailureKind::CapacityExceeded,
                "Workspace is too large for Markdown link completion.",
            ));
        }
        let path = std::str::from_utf8(raw).map_err(|_| {
            WorkspaceListMarkdownResponse::failure(
                MarkdownFailureKind::InvalidUtf8,
                "rg emitted invalid UTF-8 filename bytes",
            )
        })?;
        if self.windows_output && path.contains('\\') {
            return Err(WorkspaceListMarkdownResponse::failure(
                MarkdownFailureKind::WslBackslash,
                "Unsupported filename in search output: path contains backslash",
            ));
        }
        if !path.starts_with("./") || path.split('/').any(|seg| seg == "..") {
            return Err(WorkspaceListMarkdownResponse::failure(
                MarkdownFailureKind::InvalidPath,
                "Invalid path in Markdown document listing",
            ));
        }
        let ext = posix_extname(path);
        if !is_markdown_extension(ext) {
            return Ok(());
        }
        let normalized_rel = normalize_relative_path(&path[2..], Some(self.root_path));
        if normalized_rel.split('/').any(|seg| seg == "..") {
            return Ok(());
        }
        let basename = match normalized_rel.rfind('/') {
            Some(pos) => &normalized_rel[pos + 1..],
            None => &normalized_rel,
        };
        let base_ext = posix_extname(basename);
        if !is_markdown_extension(base_ext) {
            return Ok(());
        }
        let name = if base_ext.is_empty() {
            basename.to_owned()
        } else {
            basename[..basename.len() - base_ext.len()].to_owned()
        };
        let file_path = join_search_root(self.root_path, &normalized_rel);
        if file_path.len() > self.max_path_bytes || normalized_rel.len() > self.max_path_bytes {
            return Err(WorkspaceListMarkdownResponse::failure(
                MarkdownFailureKind::CapacityExceeded,
                "Workspace is too large for Markdown link completion.",
            ));
        }
        let retained = (file_path.encode_utf16().count()
            + normalized_rel.encode_utf16().count()
            + basename.encode_utf16().count()
            + name.encode_utf16().count())
        .saturating_mul(2)
        .saturating_add(MARKDOWN_DOCUMENT_RETAINED_OVERHEAD_BYTES);
        if self.documents.len() >= self.max_documents
            || self.metadata_bytes.saturating_add(retained) > self.max_metadata_bytes
        {
            return Err(WorkspaceListMarkdownResponse::failure(
                MarkdownFailureKind::CapacityExceeded,
                "Workspace is too large for Markdown link completion.",
            ));
        }
        self.metadata_bytes += retained;
        self.documents.push(MarkdownDocumentEntry {
            file_path,
            basename: basename.to_owned(),
            relative_path: normalized_rel,
            name,
        });
        Ok(())
    }

    fn finalize(mut self) -> WorkspaceListMarkdownResponse {
        if let Ok(collator) = Collator::try_new(locale!("en").into(), CollatorOptions::default()) {
            self.documents.sort_by(|a, b| {
                let ord = collator.compare(&a.relative_path, &b.relative_path);
                if ord == CmpOrdering::Equal {
                    a.relative_path
                        .encode_utf16()
                        .cmp(b.relative_path.encode_utf16())
                } else {
                    ord
                }
            });
        } else {
            self.documents
                .sort_by(|a, b| a.relative_path.cmp(&b.relative_path));
        }
        WorkspaceListMarkdownResponse::Ok {
            documents: self.documents,
        }
    }
}

pub fn serve_workspace_list_markdown<R, W>(mut reader: R, mut writer: W) -> io::Result<()>
where
    R: BufRead + Send + 'static,
    W: Write,
{
    let response = match read_request_line(&mut reader) {
        Ok(request) => execute_workspace_list_markdown(request, reader),
        Err(response) => response,
    };
    serde_json::to_writer(&mut writer, &response)?;
    writer.write_all(b"\n")?;
    writer.flush()
}

fn read_request_line<R: BufRead>(
    reader: &mut R,
) -> Result<WorkspaceListMarkdownRequest, WorkspaceListMarkdownResponse> {
    let mut line = Vec::new();
    let mut total = 0_usize;
    loop {
        let available = reader.fill_buf().map_err(|error| {
            WorkspaceListMarkdownResponse::failure(
                MarkdownFailureKind::InvalidRequest,
                format!("failed reading workspace list-markdown request: {error}"),
            )
        })?;
        if available.is_empty() {
            break;
        }
        if let Some(pos) = memchr::memchr(b'\n', available) {
            total += pos;
            if total > MAX_REQUEST_LINE_BYTES {
                return Err(WorkspaceListMarkdownResponse::failure(
                    MarkdownFailureKind::InvalidRequest,
                    "workspace list-markdown request header exceeded 1 MiB limit",
                ));
            }
            line.extend_from_slice(&available[..pos]);
            reader.consume(pos + 1);
            break;
        }
        total += available.len();
        if total > MAX_REQUEST_LINE_BYTES {
            return Err(WorkspaceListMarkdownResponse::failure(
                MarkdownFailureKind::InvalidRequest,
                "workspace list-markdown request header exceeded 1 MiB limit",
            ));
        }
        line.extend_from_slice(available);
        let len = available.len();
        reader.consume(len);
    }

    if line.is_empty() {
        return Err(WorkspaceListMarkdownResponse::failure(
            MarkdownFailureKind::InvalidRequest,
            "missing workspace list-markdown JSON request header",
        ));
    }
    serde_json::from_slice(&line).map_err(|error| {
        WorkspaceListMarkdownResponse::failure(
            MarkdownFailureKind::InvalidRequest,
            format!("invalid workspace list-markdown request JSON: {error}"),
        )
    })
}

pub fn execute_workspace_list_markdown<R: BufRead + Send + 'static>(
    request: WorkspaceListMarkdownRequest,
    stdin_reader: R,
) -> WorkspaceListMarkdownResponse {
    if request.root_path.is_empty() || request.root_path.as_bytes().contains(&0) {
        return WorkspaceListMarkdownResponse::failure(
            MarkdownFailureKind::InvalidRequest,
            "rootPath must be non-empty without NUL bytes",
        );
    }
    let mut collector = MarkdownCollector::new(&request);
    match &request.source {
        MarkdownListSource::Stdin => {
            if let Err(err) = consume_nul_stream(stdin_reader, &mut collector) {
                return err;
            }
            collector.finalize()
        }
        MarkdownListSource::Rg {
            program,
            args,
            wait_for_cancel_on_stdin,
        } => {
            if program.is_empty() || program.as_bytes().contains(&0) {
                return WorkspaceListMarkdownResponse::failure(
                    MarkdownFailureKind::InvalidRequest,
                    "rg program path must be non-empty without NUL bytes",
                );
            }
            if !is_cwd_usable(&request.root_path) {
                return WorkspaceListMarkdownResponse::failure(
                    MarkdownFailureKind::MissingCwd,
                    format!("Search root is not reachable: {}", request.root_path),
                );
            }
            run_rg_markdown(
                program,
                args,
                *wait_for_cancel_on_stdin,
                stdin_reader,
                &request,
                collector,
            )
        }
    }
}

fn consume_nul_stream<R: Read>(
    mut reader: R,
    collector: &mut MarkdownCollector<'_>,
) -> Result<(), WorkspaceListMarkdownResponse> {
    let mut chunk = vec![0_u8; STREAM_READ_CHUNK_BYTES];
    let mut pending: Vec<u8> = Vec::with_capacity(4096);
    loop {
        let bytes_read = reader.read(&mut chunk).map_err(|error| {
            WorkspaceListMarkdownResponse::failure(
                MarkdownFailureKind::RgExit,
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
            if pending.is_empty() {
                collector.process_raw_path(&slice[start..end])?;
            } else {
                pending.extend_from_slice(&slice[start..end]);
                let res = collector.process_raw_path(&pending);
                pending.clear();
                res?;
            }
            start = end + 1;
        }
        if start < slice.len() {
            pending.extend_from_slice(&slice[start..]);
            if pending.len() > collector.max_path_bytes {
                return Err(WorkspaceListMarkdownResponse::failure(
                    MarkdownFailureKind::CapacityExceeded,
                    "Workspace is too large for Markdown link completion.",
                ));
            }
        }
    }

    if !pending.is_empty() {
        return Err(WorkspaceListMarkdownResponse::failure(
            MarkdownFailureKind::IncompletePath,
            "Incomplete path in Markdown document listing",
        ));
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

fn classify_spawn_error(error: &io::Error, root_path: &str) -> WorkspaceListMarkdownResponse {
    if let Some(code) = transient_errno_code(error) {
        return WorkspaceListMarkdownResponse::failure_with_code(
            MarkdownFailureKind::TransientSpawn,
            format!("rg could not start ({code}); try again"),
            code,
        );
    }
    if error.kind() == io::ErrorKind::NotFound {
        if is_cwd_usable(root_path) {
            return WorkspaceListMarkdownResponse::failure(
                MarkdownFailureKind::Unavailable,
                "Bundled ripgrep binary is unavailable",
            );
        }
        return WorkspaceListMarkdownResponse::failure(
            MarkdownFailureKind::MissingCwd,
            format!("Search root is not reachable: {root_path}"),
        );
    }
    WorkspaceListMarkdownResponse::failure(
        MarkdownFailureKind::SpawnFailed,
        format!("rg failed to start: {error}"),
    )
}

fn run_rg_markdown<R: BufRead + Send + 'static>(
    program: &str,
    args: &[String],
    wait_for_cancel_on_stdin: bool,
    mut stdin_reader: R,
    request: &WorkspaceListMarkdownRequest,
    mut collector: MarkdownCollector<'_>,
) -> WorkspaceListMarkdownResponse {
    let timeout_ms = request.timeout_ms.unwrap_or(DEFAULT_TIMEOUT_MS);
    let mut child = match Command::new(program)
        .args(args)
        .current_dir(&request.root_path)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
    {
        Ok(child) => child,
        Err(error) => return classify_spawn_error(&error, &request.root_path),
    };

    let stdout = match child.stdout.take() {
        Some(stdout) => stdout,
        None => {
            let _ = child.kill();
            let _ = child.wait();
            return WorkspaceListMarkdownResponse::failure(
                MarkdownFailureKind::SpawnFailed,
                "rg stdout pipe unavailable",
            );
        }
    };
    let stderr = child.stderr.take();
    let stderr_handle = thread::spawn(move || {
        let mut buf = Vec::new();
        if let Some(mut reader) = stderr {
            let mut chunk = [0_u8; 4096];
            loop {
                match reader.read(&mut chunk) {
                    Ok(0) | Err(_) => break,
                    Ok(n) => {
                        if buf.len() < MAX_STDERR_BYTES {
                            let take = (MAX_STDERR_BYTES - buf.len()).min(n);
                            buf.extend_from_slice(&chunk[..take]);
                        }
                    }
                }
            }
        }
        String::from_utf8_lossy(&buf).trim().to_owned()
    });

    let shared_child: Arc<Mutex<Child>> = Arc::new(Mutex::new(child));
    let done = Arc::new(AtomicBool::new(false));
    let stop_reason = Arc::new(AtomicU8::new(STOP_NONE));
    let (done_tx, done_rx) = mpsc::channel::<()>();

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

    let stream_result = consume_nul_stream(stdout, &mut collector);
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

    let stderr_text = stderr_handle.join().unwrap_or_default();

    let reason = stop_reason.load(Ordering::Acquire);
    if reason == STOP_CANCELLED {
        return WorkspaceListMarkdownResponse::failure(
            MarkdownFailureKind::Cancelled,
            "Markdown document listing was cancelled",
        );
    }
    if reason == STOP_TIMED_OUT {
        return WorkspaceListMarkdownResponse::failure(
            MarkdownFailureKind::TimedOut,
            "Markdown document listing timed out",
        );
    }
    if let Err(err) = stream_result {
        return err;
    }

    if let Some(status) = exit_status {
        #[cfg(unix)]
        {
            use std::os::unix::process::ExitStatusExt;
            if let Some(sig) = status.signal() {
                return WorkspaceListMarkdownResponse::failure(
                    MarkdownFailureKind::Killed,
                    format!("Markdown document listing failed (signal {sig}): {stderr_text}"),
                );
            }
        }
        if let Some(code) = status.code() {
            if code == RIPGREP_MISSING_CWD_EXIT_CODE {
                return WorkspaceListMarkdownResponse::failure(
                    MarkdownFailureKind::MissingCwd,
                    format!("Search root is not reachable: {}", request.root_path),
                );
            }
            if code == 0
                || code == 1
                || (code == 2 && request.allow_partial_listing && !collector.documents.is_empty())
            {
                return collector.finalize();
            }
            return WorkspaceListMarkdownResponse::Error {
                kind: MarkdownFailureKind::RgExit,
                message: format!("Markdown document listing failed ({code}): {stderr_text}"),
                code: None,
                exit_code: Some(code),
            };
        }
    }

    WorkspaceListMarkdownResponse::failure(
        MarkdownFailureKind::RgExit,
        format!("Markdown document listing failed (unknown): {stderr_text}"),
    )
}
