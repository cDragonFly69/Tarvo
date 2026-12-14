use crate::path_safety::{
    is_enoent, is_path_absent_error, resolve_authorized_path, windows_fs_path,
};
use icu_collator::{Collator, options::CollatorOptions};
use icu_locale::locale;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::cmp::Ordering;
use std::fs::{self, File, OpenOptions};
use std::io::{self, BufRead, Read, Write};
use std::path::Path;
use std::time::UNIX_EPOCH;

pub const MAX_TEXT_FILE_SIZE: usize = 50 * 1024 * 1024;
pub const MAX_PREVIEWABLE_BINARY_SIZE: usize = 50 * 1024 * 1024;
pub const BINARY_PROBE_BYTES: usize = 8192;
pub const MAX_RANGE_LENGTH: usize = 512 * 1024;
const READ_CHUNK_BYTES: usize = 1024 * 1024;
pub const NOT_A_REGULAR_FILE_MESSAGE: &str = "Not a regular file";
const NEW_IPYNB_CONTENT: &str = r#"{
  "cells": [
    {
      "cell_type": "code",
      "execution_count": null,
      "metadata": {},
      "outputs": [],
      "source": []
    }
  ],
  "metadata": {},
  "nbformat": 4,
  "nbformat_minor": 5
}
"#;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DirEntryOutput {
    pub name: String,
    pub is_directory: bool,
    pub is_symlink: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalFileContentOutput {
    pub content: String,
    pub is_binary: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub is_image: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub mime_type: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub file_identity: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FileRangeChunkOutput {
    pub content_base64: String,
    pub bytes_read: usize,
    pub eof: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StatOutput {
    pub size: u64,
    pub is_directory: bool,
    pub mtime: f64,
    pub ctime: f64,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TextWritePreconditionInput {
    pub expected_signature: String,
    #[serde(default)]
    pub allow_missing: bool,
    #[serde(default)]
    pub require_lossless_utf8: bool,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BytesWritePreconditionInput {
    pub expected_sha256: Option<String>,
    #[serde(default)]
    pub allow_missing: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FileWriteResultOutput {
    pub ok: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub unchanged: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub disk_conflict: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(tag = "op", rename_all = "snake_case")]
pub enum FileIoRequest {
    ReadFile {
        #[serde(rename = "filePath")]
        file_path: String,
        #[serde(rename = "includeLocalLogMetadata", default)]
        include_local_log_metadata: bool,
        #[serde(rename = "imageBySignature", default)]
        image_by_signature: bool,
    },
    ReadFileChunk {
        #[serde(rename = "filePath")]
        file_path: String,
        offset: u64,
        length: usize,
    },
    ReadDir {
        #[serde(rename = "dirPath")]
        dir_path: String,
        #[serde(rename = "followSymlinks", default)]
        follow_symlinks: bool,
        #[serde(rename = "canonicalizableRoots", default)]
        canonicalizable_roots: Vec<String>,
        #[serde(rename = "exactRoots", default)]
        exact_roots: Vec<String>,
        #[serde(rename = "registeredWorktreeRoots", default)]
        registered_worktree_roots: Vec<String>,
        #[serde(rename = "allowAnySymlinkTarget", default)]
        allow_any_symlink_target: bool,
    },
    Stat {
        #[serde(rename = "filePath")]
        file_path: String,
    },
    PathExists {
        #[serde(rename = "filePath")]
        file_path: String,
    },
    PathsExist {
        #[serde(rename = "filePaths")]
        file_paths: Vec<String>,
    },
    WriteFile {
        #[serde(rename = "filePath")]
        file_path: String,
        content: String,
        #[serde(rename = "diskPrecondition")]
        disk_precondition: Option<TextWritePreconditionInput>,
    },
    WriteFileBytes {
        #[serde(rename = "filePath")]
        file_path: String,
        #[serde(rename = "bytesBase64")]
        bytes_base64: String,
        #[serde(rename = "diskPrecondition")]
        disk_precondition: BytesWritePreconditionInput,
    },
    CreateFile {
        #[serde(rename = "filePath")]
        file_path: String,
    },
    CreateDir {
        #[serde(rename = "dirPath")]
        dir_path: String,
    },
    DeletePath {
        #[serde(rename = "targetPath")]
        target_path: String,
        #[serde(default)]
        recursive: bool,
    },
    CopyFile {
        #[serde(rename = "sourcePath")]
        source_path: String,
        #[serde(rename = "destinationPath")]
        destination_path: String,
    },
}

#[derive(Debug, Serialize)]
#[serde(untagged)]
pub enum FileIoResponse {
    FileContent {
        ok: bool,
        file: LocalFileContentOutput,
    },
    FileChunk {
        ok: bool,
        chunk: FileRangeChunkOutput,
    },
    DirEntries {
        ok: bool,
        entries: Vec<DirEntryOutput>,
    },
    Stat {
        ok: bool,
        stat: StatOutput,
    },
    PathExists {
        ok: bool,
        exists: bool,
    },
    PathsExist {
        ok: bool,
        results: Vec<bool>,
    },
    WriteResult {
        ok: bool,
        result: FileWriteResultOutput,
    },
    Empty {
        ok: bool,
    },
    Error {
        ok: bool,
        error: String,
        #[serde(skip_serializing_if = "Option::is_none")]
        code: Option<String>,
    },
}

pub fn serve_workspace_file_io<R: BufRead, W: Write>(reader: R, mut writer: W) -> io::Result<()> {
    for line_result in reader.lines() {
        let line = line_result?;
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }
        let response = match serde_json::from_str::<FileIoRequest>(trimmed) {
            Ok(req) => handle_file_io_request(req),
            Err(err) => FileIoResponse::Error {
                ok: false,
                error: format!("invalid file-io request: {err}"),
                code: None,
            },
        };
        serde_json::to_writer(&mut writer, &response)?;
        writer.write_all(b"\n")?;
        writer.flush()?;
    }
    Ok(())
}

fn error_code_from_io(err: &io::Error) -> Option<String> {
    if is_enoent(err) {
        return Some("ENOENT".to_string());
    }
    if err.kind() == io::ErrorKind::AlreadyExists {
        return Some("EEXIST".to_string());
    }
    if err.kind() == io::ErrorKind::PermissionDenied {
        return Some("EACCES".to_string());
    }
    #[cfg(unix)]
    if let Some(raw) = err.raw_os_error() {
        if raw == libc::ENOTDIR {
            return Some("ENOTDIR".to_string());
        }
        if raw == libc::EXDEV {
            return Some("EXDEV".to_string());
        }
    }
    None
}

fn err_response(msg: impl Into<String>, code: Option<String>) -> FileIoResponse {
    FileIoResponse::Error {
        ok: false,
        error: msg.into(),
        code,
    }
}

fn io_err_response(err: io::Error) -> FileIoResponse {
    let code = error_code_from_io(&err);
    err_response(err.to_string(), code)
}

fn handle_file_io_request(req: FileIoRequest) -> FileIoResponse {
    match req {
        FileIoRequest::ReadFile {
            file_path,
            include_local_log_metadata,
            image_by_signature,
        } => {
            let res = if include_local_log_metadata {
                read_local_log_snapshot(&file_path)
            } else {
                read_local_file_content(&file_path, image_by_signature)
            };
            match res {
                Ok(file) => FileIoResponse::FileContent { ok: true, file },
                Err(err) => io_err_response(err),
            }
        }
        FileIoRequest::ReadFileChunk {
            file_path,
            offset,
            length,
        } => match read_local_file_range(&file_path, offset, length) {
            Ok(chunk) => FileIoResponse::FileChunk { ok: true, chunk },
            Err(err) => io_err_response(err),
        },
        FileIoRequest::ReadDir {
            dir_path,
            follow_symlinks,
            canonicalizable_roots,
            exact_roots,
            registered_worktree_roots,
            allow_any_symlink_target,
        } => match read_dir_classified(
            &dir_path,
            follow_symlinks,
            &canonicalizable_roots,
            &exact_roots,
            &registered_worktree_roots,
            allow_any_symlink_target,
        ) {
            Ok(entries) => FileIoResponse::DirEntries { ok: true, entries },
            Err(err) => io_err_response(err),
        },
        FileIoRequest::Stat { file_path } => match stat_path(&file_path) {
            Ok(stat) => FileIoResponse::Stat { ok: true, stat },
            Err(err) => io_err_response(err),
        },
        FileIoRequest::PathExists { file_path } => match path_exists(&file_path) {
            Ok(exists) => FileIoResponse::PathExists { ok: true, exists },
            Err(err) => io_err_response(err),
        },
        FileIoRequest::PathsExist { file_paths } => match paths_exist(&file_paths) {
            Ok(results) => FileIoResponse::PathsExist { ok: true, results },
            Err(err) => io_err_response(err),
        },
        FileIoRequest::WriteFile {
            file_path,
            content,
            disk_precondition,
        } => match write_local_text_file(&file_path, &content, disk_precondition.as_ref()) {
            Ok(result) => FileIoResponse::WriteResult { ok: true, result },
            Err(err) => io_err_response(err),
        },
        FileIoRequest::WriteFileBytes {
            file_path,
            bytes_base64,
            disk_precondition,
        } => match decode_base64(&bytes_base64) {
            Ok(bytes) => match write_local_file_bytes(&file_path, &bytes, &disk_precondition) {
                Ok(result) => FileIoResponse::WriteResult { ok: true, result },
                Err(err) => io_err_response(err),
            },
            Err(msg) => err_response(msg, None),
        },
        FileIoRequest::CreateFile { file_path } => match create_local_file(&file_path) {
            Ok(()) => FileIoResponse::Empty { ok: true },
            Err(err) => io_err_response(err),
        },
        FileIoRequest::CreateDir { dir_path } => match create_local_dir(&dir_path) {
            Ok(()) => FileIoResponse::Empty { ok: true },
            Err(err) => io_err_response(err),
        },
        FileIoRequest::DeletePath {
            target_path,
            recursive,
        } => match delete_local_path(&target_path, recursive) {
            Ok(()) => FileIoResponse::Empty { ok: true },
            Err(err) => io_err_response(err),
        },
        FileIoRequest::CopyFile {
            source_path,
            destination_path,
        } => match copy_local_file(&source_path, &destination_path) {
            Ok(()) => FileIoResponse::Empty { ok: true },
            Err(err) => io_err_response(err),
        },
    }
}

pub fn open_local_regular_file(file_path: &str) -> io::Result<(File, fs::Metadata)> {
    let fs_path = windows_fs_path(file_path, cfg!(windows));
    let mut opts = OpenOptions::new();
    opts.read(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        opts.custom_flags(libc::O_NONBLOCK);
    }
    let file = opts.open(&fs_path)?;
    let meta = file.metadata()?;
    if !meta.is_file() {
        return Err(io::Error::new(
            io::ErrorKind::InvalidInput,
            NOT_A_REGULAR_FILE_MESSAGE,
        ));
    }
    Ok((file, meta))
}

pub fn assert_local_write_target_is_regular_file(file_path: &str) -> io::Result<()> {
    let fs_path = windows_fs_path(file_path, cfg!(windows));
    let mut opts = OpenOptions::new();
    opts.write(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        opts.custom_flags(libc::O_NONBLOCK);
    }
    match opts.open(&fs_path) {
        Ok(file) => {
            if !file.metadata()?.is_file() {
                return Err(io::Error::new(
                    io::ErrorKind::InvalidInput,
                    NOT_A_REGULAR_FILE_MESSAGE,
                ));
            }
            Ok(())
        }
        Err(err) if is_enoent(&err) => Ok(()),
        Err(err) => Err(err),
    }
}

fn file_too_large_error(size: usize, limit: usize) -> io::Error {
    let size_mb = (size as f64) / 1024.0 / 1024.0;
    let limit_mb = limit / 1024 / 1024;
    io::Error::new(
        io::ErrorKind::InvalidInput,
        format!("File too large: {size_mb:.1}MB exceeds {limit_mb}MB limit"),
    )
}

#[cfg(unix)]
fn read_at_exact_offset(file: &File, buf: &mut [u8], offset: u64) -> io::Result<usize> {
    use std::os::unix::fs::FileExt;
    loop {
        match file.read_at(buf, offset) {
            Ok(n) => return Ok(n),
            Err(err) if err.kind() == io::ErrorKind::Interrupted => continue,
            Err(err) => return Err(err),
        }
    }
}

#[cfg(not(unix))]
fn read_at_exact_offset(file: &File, buf: &mut [u8], offset: u64) -> io::Result<usize> {
    use std::io::{Seek, SeekFrom};
    let mut f = file.try_clone()?;
    f.seek(SeekFrom::Start(offset))?;
    loop {
        match f.read(buf) {
            Ok(n) => return Ok(n),
            Err(err) if err.kind() == io::ErrorKind::Interrupted => continue,
            Err(err) => return Err(err),
        }
    }
}

pub fn read_local_file_bounded(
    file: &File,
    limit: usize,
    expected_size: usize,
) -> io::Result<Vec<u8>> {
    let mut out = Vec::new();
    let mut chunk_size = expected_size.min(limit).saturating_add(1);
    loop {
        let start = out.len();
        let remaining_cap = limit + 1 - start;
        let to_read = chunk_size.min(remaining_cap);
        out.resize(start + to_read, 0);
        let read_bytes = read_at_exact_offset(file, &mut out[start..], start as u64)?;
        out.truncate(start + read_bytes);
        if out.len() > limit {
            return Err(file_too_large_error(out.len(), limit));
        }
        if read_bytes == 0 {
            return Ok(out);
        }
        chunk_size = if read_bytes < to_read {
            1
        } else {
            READ_CHUNK_BYTES
        };
    }
}

fn read_local_file_prefix(file: &File, bytes: usize) -> io::Result<Vec<u8>> {
    let mut buf = vec![0u8; bytes];
    let n = read_at_exact_offset(file, &mut buf, 0)?;
    buf.truncate(n);
    Ok(buf)
}

pub fn is_binary_buffer(bytes: &[u8]) -> bool {
    let len = bytes.len().min(BINARY_PROBE_BYTES);
    bytes[..len].contains(&0)
}

fn file_preview_extension(file_path: &str) -> String {
    let sep_idx = file_path.rfind(['/', '\\']).map(|i| i + 1).unwrap_or(0);
    let name = &file_path[sep_idx..];
    match name.rfind('.') {
        Some(dot) if dot > 0 => name[dot..].to_ascii_lowercase(),
        _ => String::new(),
    }
}

fn image_and_pdf_mime_type(ext: &str) -> Option<&'static str> {
    match ext {
        ".png" => Some("image/png"),
        ".jpg" | ".jpeg" => Some("image/jpeg"),
        ".gif" => Some("image/gif"),
        ".svg" => Some("image/svg+xml"),
        ".webp" => Some("image/webp"),
        ".bmp" => Some("image/bmp"),
        ".ico" => Some("image/x-icon"),
        ".avif" => Some("image/avif"),
        ".pdf" => Some("application/pdf"),
        _ => None,
    }
}

pub fn detect_image_file_signature(bytes: &[u8]) -> Option<&'static str> {
    if bytes.starts_with(&[0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]) {
        return Some("image/png");
    }
    if bytes.starts_with(&[0xFF, 0xD8, 0xFF]) {
        return Some("image/jpeg");
    }
    if bytes.starts_with(b"GIF87a") || bytes.starts_with(b"GIF89a") {
        return Some("image/gif");
    }
    if bytes.len() >= 12 && bytes.starts_with(b"RIFF") && &bytes[8..12] == b"WEBP" {
        return Some("image/webp");
    }
    None
}

pub fn read_local_file_content(
    file_path: &str,
    image_by_signature: bool,
) -> io::Result<LocalFileContentOutput> {
    let (file, meta) = open_local_regular_file(file_path)?;
    let ext = file_preview_extension(file_path);
    let mime_type: Option<String> = if let Some(m) = image_and_pdf_mime_type(&ext) {
        Some(m.to_string())
    } else if image_by_signature && ext.is_empty() {
        let prefix = read_local_file_prefix(&file, 12)?;
        detect_image_file_signature(&prefix).map(str::to_string)
    } else {
        None
    };

    let size_limit = if mime_type.is_some() {
        MAX_PREVIEWABLE_BINARY_SIZE
    } else {
        MAX_TEXT_FILE_SIZE
    };

    let size = meta.len() as usize;
    if meta.len() > size_limit as u64 {
        return Err(file_too_large_error(size, size_limit));
    }

    if let Some(mime) = mime_type {
        let bytes = read_local_file_bounded(&file, size_limit, size)?;
        return Ok(LocalFileContentOutput {
            content: encode_base64(&bytes),
            is_binary: true,
            is_image: Some(true),
            mime_type: Some(mime),
            file_identity: None,
        });
    }

    if size > BINARY_PROBE_BYTES {
        let prefix = read_local_file_prefix(&file, BINARY_PROBE_BYTES)?;
        if is_binary_buffer(&prefix) {
            return Ok(LocalFileContentOutput {
                content: String::new(),
                is_binary: true,
                is_image: None,
                mime_type: None,
                file_identity: None,
            });
        }
    }

    let bytes = read_local_file_bounded(&file, size_limit, size)?;
    if is_binary_buffer(&bytes) {
        return Ok(LocalFileContentOutput {
            content: String::new(),
            is_binary: true,
            is_image: None,
            mime_type: None,
            file_identity: None,
        });
    }

    Ok(LocalFileContentOutput {
        content: String::from_utf8_lossy(&bytes).into_owned(),
        is_binary: false,
        is_image: None,
        mime_type: None,
        file_identity: None,
    })
}

pub fn read_local_log_snapshot(file_path: &str) -> io::Result<LocalFileContentOutput> {
    let (file, meta) = open_local_regular_file(file_path)?;
    let size = meta.len() as usize;
    if meta.len() > MAX_TEXT_FILE_SIZE as u64 {
        return Err(file_too_large_error(size, MAX_TEXT_FILE_SIZE));
    }
    let bytes = read_local_file_bounded(&file, MAX_TEXT_FILE_SIZE, size)?;
    if is_binary_buffer(&bytes) {
        return Ok(LocalFileContentOutput {
            content: String::new(),
            is_binary: true,
            is_image: None,
            mime_type: None,
            file_identity: None,
        });
    }
    let identity = local_log_file_identity(&meta);
    Ok(LocalFileContentOutput {
        content: String::from_utf8_lossy(&bytes).into_owned(),
        is_binary: false,
        is_image: None,
        mime_type: None,
        file_identity: Some(identity),
    })
}

fn local_log_file_identity(meta: &fs::Metadata) -> String {
    let mtime_ms = meta
        .modified()
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_secs_f64() * 1000.0)
        .unwrap_or(0.0);
    #[cfg(unix)]
    {
        use std::os::unix::fs::MetadataExt;
        format!("{}:{}:{}:{mtime_ms}", meta.dev(), meta.ino(), meta.len())
    }
    #[cfg(not(unix))]
    {
        format!("0:0:{}:{mtime_ms}", meta.len())
    }
}

pub fn read_local_file_range(
    file_path: &str,
    offset: u64,
    length: usize,
) -> io::Result<FileRangeChunkOutput> {
    if !(1..=MAX_RANGE_LENGTH).contains(&length) {
        return Err(io::Error::new(
            io::ErrorKind::InvalidInput,
            "Invalid file read range",
        ));
    }
    let (file, meta) = open_local_regular_file(file_path)?;
    let size = meta.len();
    let available = size.saturating_sub(offset) as usize;
    let to_read = length.min(available);
    let mut buf = vec![0u8; to_read];
    let bytes_read = if to_read > 0 {
        read_at_exact_offset(&file, &mut buf, offset)?
    } else {
        0
    };
    buf.truncate(bytes_read);
    Ok(FileRangeChunkOutput {
        content_base64: encode_base64(&buf),
        bytes_read,
        eof: offset.saturating_add(bytes_read as u64) >= size,
    })
}

pub fn read_dir_classified(
    dir_path: &str,
    follow_symlinks: bool,
    canonicalizable_roots: &[String],
    exact_roots: &[String],
    registered_worktree_roots: &[String],
    allow_any_symlink_target: bool,
) -> io::Result<Vec<DirEntryOutput>> {
    let fs_dir = windows_fs_path(dir_path, cfg!(windows));
    let mut entries = Vec::new();
    for entry_res in fs::read_dir(&fs_dir)? {
        let entry = entry_res?;
        let name = entry.file_name().to_string_lossy().into_owned();
        let file_type = entry.file_type()?;
        let is_symlink = file_type.is_symlink();
        let mut is_directory = !is_symlink && file_type.is_dir();

        if is_symlink && follow_symlinks {
            let child_path = Path::new(dir_path).join(&name);
            let child_str = child_path.to_string_lossy().into_owned();
            let authorized = if allow_any_symlink_target {
                Ok(child_str)
            } else {
                resolve_authorized_path(
                    &child_str,
                    canonicalizable_roots,
                    exact_roots,
                    registered_worktree_roots,
                    false,
                )
            };
            if let Ok(auth_path) = authorized {
                let target_fs = windows_fs_path(&auth_path, cfg!(windows));
                if let Ok(meta) = fs::metadata(&target_fs) {
                    is_directory = meta.is_dir();
                }
            }
        }

        entries.push(DirEntryOutput {
            name,
            is_directory,
            is_symlink,
        });
    }
    sort_dir_entries(&mut entries);
    Ok(entries)
}

fn sort_dir_entries(entries: &mut [DirEntryOutput]) {
    let collator = Collator::try_new(locale!("en-u-kn-true").into(), CollatorOptions::default()).ok();

    entries.sort_by(|a, b| {
        if a.is_directory != b.is_directory {
            return if a.is_directory {
                Ordering::Less
            } else {
                Ordering::Greater
            };
        }
        if let Some(ref c) = collator {
            let primary = c.compare(&a.name, &b.name);
            if primary != Ordering::Equal {
                return primary;
            }
        }
        a.name.encode_utf16().cmp(b.name.encode_utf16())
    });
}

pub fn stat_path(file_path: &str) -> io::Result<StatOutput> {
    let fs_path = windows_fs_path(file_path, cfg!(windows));
    let meta = fs::metadata(&fs_path)?;
    #[cfg(unix)]
    let (mtime, ctime) = {
        use std::os::unix::fs::MetadataExt;
        (
            meta.mtime() as f64 * 1000.0 + (meta.mtime_nsec() as f64 / 1_000_000.0),
            meta.ctime() as f64 * 1000.0 + (meta.ctime_nsec() as f64 / 1_000_000.0),
        )
    };
    #[cfg(not(unix))]
    let (mtime, ctime) = {
        let m = meta
            .modified()
            .ok()
            .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
            .map(|d| d.as_secs_f64() * 1000.0)
            .unwrap_or(0.0);
        (m, m)
    };
    Ok(StatOutput {
        size: meta.len(),
        is_directory: meta.is_dir(),
        mtime,
        ctime,
    })
}

pub fn path_exists(file_path: &str) -> io::Result<bool> {
    let fs_path = windows_fs_path(file_path, cfg!(windows));
    match fs::metadata(&fs_path) {
        Ok(_) => Ok(true),
        Err(err) if is_path_absent_error(&err) => Ok(false),
        Err(err) => Err(err),
    }
}

pub fn paths_exist(file_paths: &[String]) -> io::Result<Vec<bool>> {
    file_paths.iter().map(|p| path_exists(p)).collect()
}

pub fn disk_baseline_signature(content: &str) -> String {
    let mut hash_a: u32 = 2166136261;
    let mut hash_b: u32 = 84696351;
    let mut length: usize = 0;
    for code in content.encode_utf16() {
        let code_u32 = u32::from(code);
        hash_a ^= code_u32;
        hash_a = hash_a.wrapping_mul(16777619);
        hash_b = (hash_b ^ code_u32).wrapping_mul(1099511627);
        length += 1;
    }
    format!("{hash_a:x}-{hash_b:x}-{length:x}")
}

fn parse_disk_baseline_signature_length(sig: &str) -> Option<usize> {
    let mut parts = sig.split('-');
    let a = parts.next()?;
    let b = parts.next()?;
    let len_hex = parts.next()?;
    if parts.next().is_some()
        || !(1..=8).contains(&a.len())
        || !(1..=8).contains(&b.len())
        || !(1..=13).contains(&len_hex.len())
        || !a.bytes().all(|c| c.is_ascii_hexdigit() && !c.is_ascii_uppercase())
        || !b.bytes().all(|c| c.is_ascii_hexdigit() && !c.is_ascii_uppercase())
        || !len_hex.bytes().all(|c| c.is_ascii_hexdigit() && !c.is_ascii_uppercase())
    {
        return None;
    }
    usize::from_str_radix(len_hex, 16).ok()
}

pub fn write_local_text_file(
    file_path: &str,
    content: &str,
    precondition: Option<&TextWritePreconditionInput>,
) -> io::Result<FileWriteResultOutput> {
    let fs_path = windows_fs_path(file_path, cfg!(windows));
    match fs::symlink_metadata(&fs_path) {
        Ok(meta) if meta.is_dir() => {
            return Err(io::Error::new(
                io::ErrorKind::InvalidInput,
                "Cannot write to a directory",
            ));
        }
        Ok(_) => {}
        Err(err) if is_enoent(&err) => {}
        Err(err) => return Err(err),
    }

    let Some(pre) = precondition else {
        assert_local_write_target_is_regular_file(&fs_path)?;
        fs::write(&fs_path, content.as_bytes())?;
        return Ok(FileWriteResultOutput {
            ok: true,
            unchanged: None,
            disk_conflict: None,
        });
    };

    match open_local_regular_file(&fs_path) {
        Ok((file, meta)) => {
            let written = content.as_bytes();
            let expected_len = parse_disk_baseline_signature_length(&pre.expected_signature);
            let baseline_fits = expected_len
                .map(|len| meta.len() >= len as u64 && meta.len() <= (len as u64).saturating_mul(3))
                .unwrap_or(false);
            if !baseline_fits && meta.len() != written.len() as u64 {
                return Ok(FileWriteResultOutput {
                    ok: false,
                    unchanged: None,
                    disk_conflict: Some("changed".to_string()),
                });
            }
            let max_read = expected_len
                .filter(|_| baseline_fits)
                .map(|l| l.saturating_mul(3))
                .unwrap_or(0)
                .max(written.len());
            let disk_bytes = match read_local_file_bounded(&file, max_read, meta.len() as usize) {
                Ok(b) => b,
                Err(_) => {
                    return Ok(FileWriteResultOutput {
                        ok: false,
                        unchanged: None,
                        disk_conflict: Some("changed".to_string()),
                    });
                }
            };
            if disk_bytes == written {
                return Ok(FileWriteResultOutput {
                    ok: true,
                    unchanged: Some(true),
                    disk_conflict: None,
                });
            }
            if !baseline_fits {
                return Ok(FileWriteResultOutput {
                    ok: false,
                    unchanged: None,
                    disk_conflict: Some("changed".to_string()),
                });
            }
            let valid_utf8 = std::str::from_utf8(&disk_bytes);
            let disk_text = match valid_utf8 {
                Ok(s) => std::borrow::Cow::Borrowed(s),
                Err(_) => String::from_utf8_lossy(&disk_bytes),
            };
            if disk_baseline_signature(&disk_text) != pre.expected_signature {
                return Ok(FileWriteResultOutput {
                    ok: false,
                    unchanged: None,
                    disk_conflict: Some("changed".to_string()),
                });
            }
            if pre.require_lossless_utf8 && valid_utf8.is_err() {
                return Ok(FileWriteResultOutput {
                    ok: false,
                    unchanged: None,
                    disk_conflict: Some("not-utf8".to_string()),
                });
            }
        }
        Err(err) if is_enoent(&err) => {
            if !pre.allow_missing {
                return Ok(FileWriteResultOutput {
                    ok: false,
                    unchanged: None,
                    disk_conflict: Some("missing".to_string()),
                });
            }
        }
        Err(err) => return Err(err),
    }

    assert_local_write_target_is_regular_file(&fs_path)?;
    fs::write(&fs_path, content.as_bytes())?;
    Ok(FileWriteResultOutput {
        ok: true,
        unchanged: None,
        disk_conflict: None,
    })
}

pub fn write_local_file_bytes(
    file_path: &str,
    bytes: &[u8],
    precondition: &BytesWritePreconditionInput,
) -> io::Result<FileWriteResultOutput> {
    let fs_path = windows_fs_path(file_path, cfg!(windows));
    let target = match fs::canonicalize(&fs_path) {
        Ok(p) => p,
        Err(err) if is_enoent(&err) => Path::new(&fs_path).to_path_buf(),
        Err(err) => return Err(err),
    };
    let target_str = target.to_string_lossy().into_owned();

    if let Some(ref expected_sha) = precondition.expected_sha256 {
        match sha256_of_file(&target) {
            Ok(None) => {
                if !precondition.allow_missing {
                    return Ok(FileWriteResultOutput {
                        ok: false,
                        unchanged: None,
                        disk_conflict: Some("missing".to_string()),
                    });
                }
            }
            Ok(Some(current)) if &current != expected_sha => {
                return Ok(FileWriteResultOutput {
                    ok: false,
                    unchanged: None,
                    disk_conflict: Some("changed".to_string()),
                });
            }
            Ok(Some(_)) => {}
            Err(err) => return Err(err),
        }
    }

    assert_local_write_target_is_regular_file(&target_str)?;
    let perms = fs::metadata(&target).ok().map(|m| m.permissions());
    let parent = target.parent().unwrap_or_else(|| Path::new("."));
    let base_name = target
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_else(|| "file".to_string());
    let unique = std::time::SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    let temp = parent.join(format!(".{base_name}.tavro-save-{}-{unique}", std::process::id()));

    let write_res = (|| -> io::Result<()> {
        fs::write(&temp, bytes)?;
        if let Some(p) = perms {
            fs::set_permissions(&temp, p)?;
        }
        fs::rename(&temp, &target)?;
        Ok(())
    })();

    if write_res.is_err() {
        let _ = fs::remove_file(&temp);
    }
    write_res?;

    Ok(FileWriteResultOutput {
        ok: true,
        unchanged: None,
        disk_conflict: None,
    })
}

fn sha256_of_file(path: &Path) -> io::Result<Option<String>> {
    let mut file = match File::open(path) {
        Ok(f) => f,
        Err(err) if is_enoent(&err) => return Ok(None),
        Err(err) => return Err(err),
    };
    let mut hasher = Sha256::new();
    let mut buf = [0u8; 64 * 1024];
    loop {
        let n = file.read(&mut buf)?;
        if n == 0 {
            break;
        }
        hasher.update(&buf[..n]);
    }
    let digest = hasher.finalize();
    Ok(Some(format!("{digest:x}")))
}

pub fn create_local_file(file_path: &str) -> io::Result<()> {
    let fs_path = windows_fs_path(file_path, cfg!(windows));
    let p = Path::new(&fs_path);
    let name = p
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_default();
    if let Some(parent) = p.parent() {
        fs::create_dir_all(parent)?;
    }
    let content = if name.to_ascii_lowercase().ends_with(".ipynb") {
        NEW_IPYNB_CONTENT
    } else {
        ""
    };
    match OpenOptions::new().write(true).create_new(true).open(p) {
        Ok(mut f) => f.write_all(content.as_bytes()),
        Err(err) if err.kind() == io::ErrorKind::AlreadyExists => Err(io::Error::new(
            io::ErrorKind::AlreadyExists,
            format!("A file or folder named '{name}' already exists in this location"),
        )),
        Err(err) if err.kind() == io::ErrorKind::PermissionDenied => Err(io::Error::new(
            io::ErrorKind::PermissionDenied,
            format!("Permission denied: unable to create '{name}'"),
        )),
        Err(err) => Err(err),
    }
}

pub fn create_local_dir(dir_path: &str) -> io::Result<()> {
    let fs_path = windows_fs_path(dir_path, cfg!(windows));
    let p = Path::new(&fs_path);
    let name = p
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_default();
    match fs::symlink_metadata(p) {
        Ok(_) => {
            return Err(io::Error::new(
                io::ErrorKind::AlreadyExists,
                format!("A file or folder named '{name}' already exists in this location"),
            ));
        }
        Err(err) if is_enoent(&err) => {}
        Err(err) => return Err(err),
    }
    fs::create_dir_all(p)
}

pub fn delete_local_path(target_path: &str, recursive: bool) -> io::Result<()> {
    let fs_path = windows_fs_path(target_path, cfg!(windows));
    let p = Path::new(&fs_path);
    match fs::symlink_metadata(p) {
        Ok(meta) => {
            if meta.is_dir() {
                if recursive {
                    fs::remove_dir_all(p)
                } else {
                    fs::remove_dir(p)
                }
            } else {
                fs::remove_file(p)
            }
        }
        Err(err) if is_enoent(&err) => Ok(()),
        Err(err) => Err(err),
    }
}

pub fn copy_local_file(source_path: &str, destination_path: &str) -> io::Result<()> {
    let src_fs = windows_fs_path(source_path, cfg!(windows));
    let dst_fs = windows_fs_path(destination_path, cfg!(windows));
    let dst = Path::new(&dst_fs);
    if let Some(parent) = dst.parent() {
        fs::create_dir_all(parent)?;
    }
    let mut src_file = File::open(&src_fs)?;
    let mut dst_file = OpenOptions::new().write(true).create_new(true).open(dst)?;
    io::copy(&mut src_file, &mut dst_file)?;
    Ok(())
}

const B64_TABLE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

pub fn encode_base64(input: &[u8]) -> String {
    let mut out = String::with_capacity(input.len().div_ceil(3) * 4);
    for chunk in input.chunks(3) {
        let b0 = chunk[0];
        let b1 = chunk.get(1).copied().unwrap_or(0);
        let b2 = chunk.get(2).copied().unwrap_or(0);
        let n = ((b0 as u32) << 16) | ((b1 as u32) << 8) | (b2 as u32);
        out.push(B64_TABLE[((n >> 18) & 0x3F) as usize] as char);
        out.push(B64_TABLE[((n >> 12) & 0x3F) as usize] as char);
        out.push(if chunk.len() > 1 {
            B64_TABLE[((n >> 6) & 0x3F) as usize] as char
        } else {
            '='
        });
        out.push(if chunk.len() > 2 {
            B64_TABLE[(n & 0x3F) as usize] as char
        } else {
            '='
        });
    }
    out
}

pub fn decode_base64(input: &str) -> Result<Vec<u8>, String> {
    let bytes: Vec<u8> = input
        .bytes()
        .filter(|b| !b.is_ascii_whitespace())
        .collect();
    if !bytes.len().is_multiple_of(4) {
        return Err("Invalid base64 length".to_string());
    }
    let mut out = Vec::with_capacity((bytes.len() / 4) * 3);
    for chunk in bytes.as_chunks::<4>().0 {
        let mut vals = [0u8; 4];
        let mut pad = 0;
        for (i, &b) in chunk.iter().enumerate() {
            if b == b'=' {
                pad += 1;
                vals[i] = 0;
            } else {
                vals[i] = match b {
                    b'A'..=b'Z' => b - b'A',
                    b'a'..=b'z' => b - b'a' + 26,
                    b'0'..=b'9' => b - b'0' + 52,
                    b'+' => 62,
                    b'/' => 63,
                    _ => return Err(format!("Invalid base64 byte: {b}")),
                };
            }
        }
        let n = ((vals[0] as u32) << 18)
            | ((vals[1] as u32) << 12)
            | ((vals[2] as u32) << 6)
            | (vals[3] as u32);
        out.push((n >> 16) as u8);
        if pad < 2 {
            out.push((n >> 8) as u8);
        }
        if pad < 1 {
            out.push(n as u8);
        }
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn read_file_enforces_binary_probe_and_image_detection() -> io::Result<()> {
        let dir = tempfile::tempdir()?;
        let txt = dir.path().join("hello.txt");
        fs::write(&txt, b"hello world\n")?;
        let out = read_local_file_content(&txt.to_string_lossy(), false)?;
        assert!(!out.is_binary);
        assert_eq!(out.content, "hello world\n");

        let bin = dir.path().join("data.bin");
        fs::write(&bin, b"abc\0def")?;
        let bin_out = read_local_file_content(&bin.to_string_lossy(), false)?;
        assert!(bin_out.is_binary);
        assert_eq!(bin_out.content, "");

        let png = dir.path().join("noext");
        fs::write(&png, b"\x89PNG\r\n\x1a\nrest")?;
        let png_out = read_local_file_content(&png.to_string_lossy(), true)?;
        assert!(png_out.is_binary);
        assert_eq!(png_out.is_image, Some(true));
        assert_eq!(png_out.mime_type.as_deref(), Some("image/png"));
        assert_eq!(decode_base64(&png_out.content).unwrap(), b"\x89PNG\r\n\x1a\nrest");
        Ok(())
    }

    #[test]
    fn write_precondition_and_bytes_replace_detect_conflicts() -> io::Result<()> {
        let dir = tempfile::tempdir()?;
        let path = dir.path().join("doc.txt");
        fs::write(&path, "initial")?;
        let sig = disk_baseline_signature("initial");

        let ok = write_local_text_file(
            &path.to_string_lossy(),
            "updated",
            Some(&TextWritePreconditionInput {
                expected_signature: sig.clone(),
                allow_missing: false,
                require_lossless_utf8: false,
            }),
        )?;
        assert!(ok.ok);
        assert_eq!(fs::read_to_string(&path)?, "updated");

        let conflict = write_local_text_file(
            &path.to_string_lossy(),
            "stale",
            Some(&TextWritePreconditionInput {
                expected_signature: sig,
                allow_missing: false,
                require_lossless_utf8: false,
            }),
        )?;
        assert!(!conflict.ok);
        assert_eq!(conflict.disk_conflict.as_deref(), Some("changed"));

        let bytes_path = dir.path().join("bytes.bin");
        fs::write(&bytes_path, b"v1")?;
        let sha = sha256_of_file(&bytes_path)?.unwrap();
        let bytes_ok = write_local_file_bytes(
            &bytes_path.to_string_lossy(),
            b"v2",
            &BytesWritePreconditionInput {
                expected_sha256: Some(sha),
                allow_missing: false,
            },
        )?;
        assert!(bytes_ok.ok);
        assert_eq!(fs::read(&bytes_path)?, b"v2");
        Ok(())
    }

    #[test]
    fn read_dir_sorts_directories_first_and_natural_numeric() -> io::Result<()> {
        let dir = tempfile::tempdir()?;
        fs::create_dir(dir.path().join("b_dir"))?;
        fs::create_dir(dir.path().join("a_dir"))?;
        fs::write(dir.path().join("file100.txt"), b"")?;
        fs::write(dir.path().join("file99.txt"), b"")?;

        let entries = read_dir_classified(
            &dir.path().to_string_lossy(),
            false,
            &[],
            &[],
            &[],
            false,
        )?;
        let names: Vec<&str> = entries.iter().map(|e| e.name.as_str()).collect();
        assert_eq!(names, vec!["a_dir", "b_dir", "file99.txt", "file100.txt"]);
        Ok(())
    }
}
