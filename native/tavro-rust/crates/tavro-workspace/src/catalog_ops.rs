use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, HashMap, HashSet};
use std::fs;
use std::io::{self, BufRead, Write};
use std::path::{Component, Path, PathBuf};
use std::sync::mpsc;
use std::thread;
use std::time::{Duration, Instant, UNIX_EPOCH};
use unicode_normalization::UnicodeNormalization;

const FIELD_SEPARATOR: &str = "\u{0000}";
const MISSING: &str = "-";
const LINKED_WORKTREE_PROBE_CONCURRENCY: usize = 8;
const LOCAL_WORKTREE_PATH_PROBE_CONCURRENCY: usize = 2;
const DEFAULT_PROBE_TIMEOUT_MS: u64 = 2_000;
const ASCII_PADDING: &[u8] = b" \t\x0b\x0c\r";

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum PathPresence {
    Directory,
    Other,
    Missing,
    Unknown,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorktreeRowInput {
    pub path: String,
    pub head: String,
    pub branch: String,
    pub is_bare: bool,
    pub is_main_worktree: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub is_sparse: Option<bool>,
}

#[derive(Debug, Deserialize)]
#[serde(tag = "op", rename_all = "snake_case")]
pub enum CatalogRequest {
    ReadAdminFingerprint {
        #[serde(rename = "repoPath")]
        repo_path: String,
    },
    ProbeWorktreePaths {
        paths: Vec<String>,
        #[serde(rename = "timeoutMs")]
        timeout_ms: Option<u64>,
    },
    ReadGitMarkerSignature {
        #[serde(rename = "repoPath")]
        repo_path: String,
    },
    FindProjectSameRealpath {
        #[serde(rename = "targetPath")]
        target_path: String,
        #[serde(rename = "candidatePaths")]
        candidate_paths: Vec<String>,
        platform: Option<String>,
    },
    CollapseWorktreeRows {
        #[serde(rename = "repoPath")]
        repo_path: String,
        worktrees: Vec<WorktreeRowInput>,
        #[serde(rename = "metaMatchPaths")]
        meta_match_paths: Vec<String>,
        platform: Option<String>,
    },
}

#[derive(Debug, Serialize)]
#[serde(untagged)]
enum CatalogResponse {
    AdminFingerprint {
        ok: bool,
        fingerprint: Option<String>,
    },
    ProbePaths {
        ok: bool,
        results: BTreeMap<String, PathPresence>,
    },
    GitMarkerSignature {
        ok: bool,
        signature: Option<String>,
    },
    SameRealpath {
        ok: bool,
        #[serde(rename = "matchIndex")]
        match_index: Option<usize>,
    },
    CollapsedWorktrees {
        ok: bool,
        worktrees: Vec<WorktreeRowInput>,
    },
    Error {
        ok: bool,
        error: String,
    },
}

pub fn serve_workspace_catalog_ops<R: BufRead, W: Write>(
    reader: R,
    mut writer: W,
) -> io::Result<()> {
    for line_result in reader.lines() {
        let line = line_result?;
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }
        let response = match serde_json::from_str::<CatalogRequest>(trimmed) {
            Ok(req) => handle_catalog_request(req),
            Err(err) => CatalogResponse::Error {
                ok: false,
                error: format!("invalid catalog request: {err}"),
            },
        };
        serde_json::to_writer(&mut writer, &response)?;
        writer.write_all(b"\n")?;
        writer.flush()?;
    }
    Ok(())
}

fn handle_catalog_request(request: CatalogRequest) -> CatalogResponse {
    match request {
        CatalogRequest::ReadAdminFingerprint { repo_path } => CatalogResponse::AdminFingerprint {
            ok: true,
            fingerprint: read_repo_worktree_admin_fingerprint(Path::new(&repo_path)),
        },
        CatalogRequest::ProbeWorktreePaths { paths, timeout_ms } => CatalogResponse::ProbePaths {
            ok: true,
            results: probe_worktree_paths(&paths, timeout_ms.unwrap_or(DEFAULT_PROBE_TIMEOUT_MS)),
        },
        CatalogRequest::ReadGitMarkerSignature { repo_path } => {
            CatalogResponse::GitMarkerSignature {
                ok: true,
                signature: read_git_marker_signature(Path::new(&repo_path)),
            }
        }
        CatalogRequest::FindProjectSameRealpath {
            target_path,
            candidate_paths,
            platform,
        } => {
            let plat = platform.as_deref().unwrap_or(default_platform());
            CatalogResponse::SameRealpath {
                ok: true,
                match_index: find_project_same_realpath(&target_path, &candidate_paths, plat),
            }
        }
        CatalogRequest::CollapseWorktreeRows {
            repo_path,
            worktrees,
            meta_match_paths,
            platform,
        } => {
            let plat = platform.as_deref().unwrap_or(default_platform());
            CatalogResponse::CollapsedWorktrees {
                ok: true,
                worktrees: collapse_worktree_rows(&repo_path, &worktrees, &meta_match_paths, plat),
            }
        }
    }
}

fn default_platform() -> &'static str {
    if cfg!(target_os = "macos") {
        "darwin"
    } else if cfg!(target_os = "windows") {
        "win32"
    } else {
        "linux"
    }
}

fn is_missing_io_error(err: &io::Error) -> bool {
    err.kind() == io::ErrorKind::NotFound || err.raw_os_error() == Some(libc_enotdir())
}

#[cfg(unix)]
fn libc_enotdir() -> i32 {
    20 // ENOTDIR on macOS & Linux
}

#[cfg(not(unix))]
fn libc_enotdir() -> i32 {
    267 // ERROR_DIRECTORY on Windows
}

/// Match `parseGitdirMarkerPayload` in `gitdir-marker-payload.ts`.
pub fn parse_gitdir_marker_payload(content: &str) -> Option<String> {
    let first_line = content.split('\n').next()?;
    let lower = first_line.get(..7)?;
    if !lower.eq_ignore_ascii_case("gitdir:") {
        return None;
    }
    let payload = &first_line.as_bytes()[7..];
    let mut start = 0;
    let mut end = payload.len();
    while start < end && ASCII_PADDING.contains(&payload[start]) {
        start += 1;
    }
    while end > start && ASCII_PADDING.contains(&payload[end - 1]) {
        end -= 1;
    }
    if start == end {
        return None;
    }
    std::str::from_utf8(&payload[start..end])
        .ok()
        .map(|s| s.to_string())
}

fn resolve_metadata_path(base: &Path, raw: &str) -> Option<PathBuf> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return None;
    }
    let candidate = Path::new(trimmed);
    if candidate.is_absolute() {
        Some(candidate.to_path_buf())
    } else {
        Some(normalize_lexical_path(&base.join(candidate)))
    }
}

fn normalize_lexical_path(path: &Path) -> PathBuf {
    let mut out = PathBuf::new();
    for comp in path.components() {
        match comp {
            Component::CurDir => {}
            Component::ParentDir => {
                if !out.pop() {
                    out.push(comp);
                }
            }
            _ => out.push(comp),
        }
    }
    out
}

fn read_git_admin_file(path: &Path) -> Result<Option<String>, io::Error> {
    match fs::read_to_string(path) {
        Ok(text) => Ok(Some(text)),
        Err(err) if is_missing_io_error(&err) => Ok(None),
        Err(err) => Err(err),
    }
}

pub fn resolve_git_common_directory(repo_path: &Path) -> Option<PathBuf> {
    let dot_git = repo_path.join(".git");
    let git_dir: Option<PathBuf> = match fs::metadata(&dot_git) {
        Ok(meta) if meta.is_dir() => Some(dot_git),
        Ok(meta) if meta.is_file() => {
            let content = read_git_admin_file(&dot_git).ok().flatten()?;
            let marker = parse_gitdir_marker_payload(&content)?;
            resolve_metadata_path(repo_path, &marker)
        }
        Ok(_) => None,
        Err(err) if is_missing_io_error(&err) => {
            if read_git_admin_file(&repo_path.join("HEAD"))
                .ok()
                .flatten()
                .is_some()
            {
                Some(repo_path.to_path_buf())
            } else {
                None
            }
        }
        Err(_) => return None,
    };

    let git_dir = git_dir?;
    let commondir = read_git_admin_file(&git_dir.join("commondir")).ok().flatten();
    if let Some(raw) = commondir {
        let trimmed = raw.trim();
        if !trimmed.is_empty() {
            return resolve_metadata_path(&git_dir, trimmed);
        }
    }
    Some(git_dir)
}

fn is_safe_ref_name(ref_name: &str) -> bool {
    if Path::new(ref_name).is_absolute() {
        return false;
    }
    let mut segments = ref_name.split(['/', '\\']);
    let Some(first) = segments.next() else {
        return false;
    };
    if first != "refs" {
        return false;
    }
    let mut count = 0;
    for seg in segments {
        if seg.is_empty() || seg == "." || seg == ".." {
            return false;
        }
        count += 1;
    }
    count > 0
}

fn read_trimmed_file(path: &Path) -> Result<Option<String>, io::Error> {
    match fs::read_to_string(path) {
        Ok(content) => {
            let trimmed = content.trim();
            if trimmed.is_empty() {
                Ok(None)
            } else {
                Ok(Some(trimmed.to_string()))
            }
        }
        Err(err) if is_missing_io_error(&err) => Ok(None),
        Err(err) => Err(err),
    }
}

fn system_time_to_ms(t: std::time::SystemTime) -> f64 {
    match t.duration_since(UNIX_EPOCH) {
        Ok(d) => d.as_secs_f64() * 1000.0,
        Err(e) => -(e.duration().as_secs_f64() * 1000.0),
    }
}

fn format_js_number(val: f64) -> String {
    if val.fract() == 0.0 && val.abs() < (i64::MAX as f64) {
        format!("{}", val as i64)
    } else {
        format!("{val}")
    }
}

fn read_file_stamp(path: &Path) -> Result<String, io::Error> {
    match fs::metadata(path) {
        Ok(meta) => {
            let mtime_ms = meta
                .modified()
                .map(system_time_to_ms)
                .unwrap_or(0.0);
            Ok(format!("{}:{}", format_js_number(mtime_ms), meta.len()))
        }
        Err(err) if is_missing_io_error(&err) => Ok(MISSING.to_string()),
        Err(err) => Err(err),
    }
}

fn read_existence_stamp(path: &Path) -> Result<String, io::Error> {
    match fs::metadata(path) {
        Ok(_) => Ok("1".to_string()),
        Err(err) if is_missing_io_error(&err) => Ok(MISSING.to_string()),
        Err(err) => Err(err),
    }
}

fn read_head_stamp(common_dir: &Path, head_dir: &Path) -> Result<String, io::Error> {
    let Some(head) = read_trimmed_file(&head_dir.join("HEAD"))? else {
        return Ok(MISSING.to_string());
    };
    if let Some(rest) = head.strip_prefix("ref:") {
        let ref_name = rest.trim();
        if !ref_name.is_empty() && is_safe_ref_name(ref_name) {
            let tip = match read_trimmed_file(&head_dir.join(ref_name))? {
                Some(t) => Some(t),
                None => read_trimmed_file(&common_dir.join(ref_name))?,
            };
            return Ok(format!(
                "{}{}{}",
                head,
                FIELD_SEPARATOR,
                tip.unwrap_or_else(|| MISSING.to_string())
            ));
        }
    }
    Ok(head)
}

fn read_linked_worktree_names(admin_dir: &Path) -> Result<Vec<String>, io::Error> {
    match fs::read_dir(admin_dir) {
        Ok(entries) => {
            let mut names = Vec::new();
            for entry in entries {
                let entry = entry?;
                if entry.file_type().map(|ft| ft.is_dir()).unwrap_or(false)
                    && let Some(name) = entry.file_name().to_str()
                {
                    names.push(name.to_string());
                }
            }
            names.sort();
            Ok(names)
        }
        Err(err) if is_missing_io_error(&err) => Ok(Vec::new()),
        Err(err) => Err(err),
    }
}

fn read_linked_worktree_stamp(
    common_dir: &Path,
    admin_dir: &Path,
    name: &str,
) -> Result<String, io::Error> {
    let entry_dir = admin_dir.join(name);
    let gitdir_target = read_trimmed_file(&entry_dir.join("gitdir"))?;
    let head = read_head_stamp(common_dir, &entry_dir)?;
    let locked = read_file_stamp(&entry_dir.join("locked"))?;
    let worktree_exists = match &gitdir_target {
        Some(target) => {
            let parent = Path::new(target).parent().unwrap_or_else(|| Path::new(""));
            read_existence_stamp(parent)?
        }
        None => MISSING.to_string(),
    };
    Ok([
        name,
        gitdir_target.as_deref().unwrap_or(MISSING),
        &head,
        &locked,
        &worktree_exists,
    ]
    .join(FIELD_SEPARATOR))
}

/// Fingerprint local Git admin state without a subprocess; None requires a real scan.
pub fn read_repo_worktree_admin_fingerprint(repo_path: &Path) -> Option<String> {
    let common_dir = resolve_git_common_directory(repo_path)?;
    let admin_dir = common_dir.join("worktrees");
    let names = read_linked_worktree_names(&admin_dir).ok()?;

    let main_head = read_head_stamp(&common_dir, &common_dir).ok()?;
    let main_exists = read_existence_stamp(repo_path).ok()?;
    let packed_refs = read_file_stamp(&common_dir.join("packed-refs")).ok()?;
    let reftable = read_file_stamp(&common_dir.join("reftable")).ok()?;

    let linked: Vec<String> = if names.len() <= 2 {
        names
            .iter()
            .map(|name| read_linked_worktree_stamp(&common_dir, &admin_dir, name))
            .collect::<Result<Vec<_>, _>>()
            .ok()?
    } else {
        let worker_count = names.len().min(LINKED_WORKTREE_PROBE_CONCURRENCY);
        let chunk_size = names.len().div_ceil(worker_count);
        let mut results: Vec<Result<String, io::Error>> = Vec::with_capacity(names.len());
        thread::scope(|scope| {
            let mut handles = Vec::new();
            for chunk in names.chunks(chunk_size) {
                let common = &common_dir;
                let admin = &admin_dir;
                handles.push(scope.spawn(move || {
                    chunk
                        .iter()
                        .map(|name| read_linked_worktree_stamp(common, admin, name))
                        .collect::<Vec<_>>()
                }));
            }
            for handle in handles {
                if let Ok(part) = handle.join() {
                    results.extend(part);
                }
            }
        });
        if results.len() != names.len() {
            return None;
        }
        results.into_iter().collect::<Result<Vec<_>, _>>().ok()?
    };

    let mut parts = Vec::with_capacity(5 + linked.len());
    parts.push(main_head);
    parts.push(main_exists);
    parts.push(packed_refs);
    parts.push(reftable);
    parts.push(names.len().to_string());
    parts.extend(linked);
    Some(parts.join(FIELD_SEPARATOR))
}

/// Probe worktree paths with bounded concurrency and timeout.
pub fn probe_worktree_paths(paths: &[String], timeout_ms: u64) -> BTreeMap<String, PathPresence> {
    let mut unique = Vec::new();
    let mut seen = HashSet::new();
    for p in paths {
        if seen.insert(p.clone()) {
            unique.push(p.clone());
        }
    }
    let mut results = BTreeMap::new();
    if unique.is_empty() {
        return results;
    }
    for p in &unique {
        results.insert(p.clone(), PathPresence::Unknown);
    }

    let deadline = Instant::now() + Duration::from_millis(timeout_ms.max(1));
    let (tx, rx) = mpsc::channel::<(String, PathPresence)>();

    let worker_count = unique.len().min(LOCAL_WORKTREE_PATH_PROBE_CONCURRENCY);
    let chunk_size = unique.len().div_ceil(worker_count);
    for chunk in unique.chunks(chunk_size) {
        let chunk_vec = chunk.to_vec();
        let tx = tx.clone();
        thread::spawn(move || {
            for path in chunk_vec {
                let presence = match fs::metadata(&path) {
                    Ok(meta) => {
                        if meta.is_dir() {
                            PathPresence::Directory
                        } else {
                            PathPresence::Other
                        }
                    }
                    Err(err) if is_missing_io_error(&err) => PathPresence::Missing,
                    Err(_) => PathPresence::Unknown,
                };
                if tx.send((path, presence)).is_err() {
                    break;
                }
            }
        });
    }
    drop(tx);

    let mut received = 0;
    while received < unique.len() {
        let now = Instant::now();
        if now >= deadline {
            break;
        }
        let remaining = deadline.saturating_duration_since(now);
        match rx.recv_timeout(remaining) {
            Ok((path, presence)) => {
                results.insert(path, presence);
                received += 1;
            }
            Err(_) => break,
        }
    }
    results
}

/// Read `.git` marker stat signature (`mtimeMs:ctimeMs:ino`).
pub fn read_git_marker_signature(repo_path: &Path) -> Option<String> {
    let meta = fs::metadata(repo_path.join(".git")).ok()?;
    let mtime_ms = meta.modified().map(system_time_to_ms).unwrap_or(0.0);
    #[cfg(unix)]
    let (ctime_ms, ino) = {
        use std::os::unix::fs::MetadataExt;
        let ctime_s = meta.ctime() as f64;
        let ctime_ns = meta.ctime_nsec() as f64;
        (ctime_s * 1000.0 + ctime_ns / 1_000_000.0, meta.ino())
    };
    #[cfg(not(unix))]
    let (ctime_ms, ino) = {
        let created_ms = meta.created().map(system_time_to_ms).unwrap_or(mtime_ms);
        (created_ms, 0u64)
    };
    Some(format!(
        "{}:{}:{}",
        format_js_number(mtime_ms),
        format_js_number(ctime_ms),
        ino
    ))
}

fn normalize_path_for_comparison(path: &str, platform: &str) -> String {
    let nfc: String = path.nfc().collect();
    if platform == "darwin" || platform == "win32" {
        nfc.to_lowercase()
    } else {
        nfc
    }
}

fn realpath_comparison_key(path: &str, platform: &str) -> Option<String> {
    let canonical = fs::canonicalize(path).ok()?;
    let s = canonical.to_string_lossy();
    let stripped = if platform == "win32" && !path.starts_with(r"\\?\") {
        s.strip_prefix(r"\\?\").unwrap_or(&s)
    } else {
        &s
    };
    Some(normalize_path_for_comparison(stripped, platform))
}

pub fn find_project_same_realpath(
    target_path: &str,
    candidate_paths: &[String],
    platform: &str,
) -> Option<usize> {
    if candidate_paths.is_empty() {
        return None;
    }
    let target_key = realpath_comparison_key(target_path, platform)?;
    for (idx, candidate) in candidate_paths.iter().enumerate() {
        if let Some(key) = realpath_comparison_key(candidate, platform)
            && key == target_key
        {
            return Some(idx);
        }
    }
    None
}

fn looks_like_posix_absolute_path(path: &str) -> bool {
    path.starts_with('/') && !path.starts_with("//")
}

fn is_windows_absolute_path_like(path: &str) -> bool {
    let bytes = path.as_bytes();
    (bytes.len() >= 2 && bytes[0].is_ascii_alphabetic() && bytes[1] == b':')
        || path.starts_with("\\\\")
        || path.starts_with("//")
}

fn canonical_worktree_path(path: &str, platform: &str) -> String {
    let resolved = if looks_like_posix_absolute_path(path) {
        normalize_lexical_path(Path::new(path))
            .to_string_lossy()
            .into_owned()
    } else if platform == "win32" || is_windows_absolute_path_like(path) {
        path.replace('/', "\\")
    } else {
        normalize_lexical_path(Path::new(path))
            .to_string_lossy()
            .into_owned()
    };
    let folded = if platform == "darwin" || platform == "win32" {
        resolved.nfc().collect::<String>().to_lowercase()
    } else {
        resolved.nfc().collect::<String>()
    };
    if folded.len() > 1 && (folded.ends_with('/') || folded.ends_with('\\')) {
        folded[..folded.len() - 1].to_string()
    } else {
        folded
    }
}

pub fn collapse_worktree_rows(
    repo_path: &str,
    worktrees: &[WorktreeRowInput],
    meta_match_paths: &[String],
    platform: &str,
) -> Vec<WorktreeRowInput> {
    let meta_set: HashSet<&str> = meta_match_paths.iter().map(String::as_str).collect();
    let rank = |path: &str| -> u8 {
        (if path == repo_path { 2 } else { 0 }) + (if meta_set.contains(path) { 1 } else { 0 })
    };

    let mut ordered_keys: Vec<String> = Vec::with_capacity(worktrees.len());
    let mut by_key: HashMap<String, WorktreeRowInput> = HashMap::with_capacity(worktrees.len());

    for wt in worktrees {
        let key = canonical_worktree_path(&wt.path, platform);
        if let Some(existing) = by_key.get_mut(&key) {
            let (row, peer) = if rank(&wt.path) > rank(&existing.path) {
                (wt.clone(), existing.clone())
            } else {
                (existing.clone(), wt.clone())
            };
            let mut merged = row;
            if merged.branch.is_empty() && !peer.branch.is_empty() {
                merged.head = peer.head;
                merged.branch = peer.branch;
            }
            merged.is_main_worktree = merged.is_main_worktree || peer.is_main_worktree;
            if merged.is_sparse == Some(true) || peer.is_sparse == Some(true) {
                merged.is_sparse = Some(true);
            }
            *existing = merged;
        } else {
            ordered_keys.push(key.clone());
            by_key.insert(key, wt.clone());
        }
    }

    ordered_keys
        .into_iter()
        .filter_map(|k| by_key.remove(&k))
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::TempDir;

    #[test]
    fn parses_gitdir_marker_linearly() {
        assert_eq!(
            parse_gitdir_marker_payload("gitdir:  /tmp/repo/.git/worktrees/a \r\n"),
            Some("/tmp/repo/.git/worktrees/a".to_string())
        );
        assert_eq!(
            parse_gitdir_marker_payload("GITDIR:\t../.git/worktrees/b\nignored"),
            Some("../.git/worktrees/b".to_string())
        );
        assert_eq!(parse_gitdir_marker_payload("not a gitdir"), None);
        assert_eq!(parse_gitdir_marker_payload("gitdir:   \n"), None);
    }

    #[test]
    fn rejects_unsafe_ref_names() {
        assert!(is_safe_ref_name("refs/heads/main"));
        assert!(!is_safe_ref_name("refs/../HEAD"));
        assert!(!is_safe_ref_name("/etc/passwd"));
        assert!(!is_safe_ref_name("HEAD"));
        assert!(!is_safe_ref_name("refs/"));
    }

    #[test]
    fn reads_admin_fingerprint_for_repo_with_linked_worktree() {
        let dir = TempDir::new().unwrap();
        let repo = dir.path().join("repo");
        let dot_git = repo.join(".git");
        let wt_admin = dot_git.join("worktrees").join("feat");
        let wt_checkout = dir.path().join("wt-feat");
        fs::create_dir_all(dot_git.join("refs/heads")).unwrap();
        fs::create_dir_all(&wt_admin).unwrap();
        fs::create_dir_all(&wt_checkout).unwrap();

        fs::write(dot_git.join("HEAD"), "ref: refs/heads/main\n").unwrap();
        fs::write(dot_git.join("refs/heads/main"), "1111111111111111\n").unwrap();
        fs::write(
            wt_admin.join("gitdir"),
            format!("{}/.git\n", wt_checkout.display()),
        )
        .unwrap();
        fs::write(wt_admin.join("HEAD"), "ref: refs/heads/feat\n").unwrap();
        fs::write(dot_git.join("refs/heads/feat"), "2222222222222222\n").unwrap();

        let fp = read_repo_worktree_admin_fingerprint(&repo).unwrap();
        assert!(fp.contains("ref: refs/heads/main"));
        assert!(fp.contains("1111111111111111"));
        assert!(fp.contains("feat"));
        assert!(fp.contains("2222222222222222"));
    }

    #[test]
    fn probes_worktree_paths_classifies_directory_file_missing() {
        let dir = TempDir::new().unwrap();
        let sub = dir.path().join("sub");
        let file = dir.path().join("file.txt");
        let missing = dir.path().join("missing");
        fs::create_dir_all(&sub).unwrap();
        fs::write(&file, "hi").unwrap();

        let paths = vec![
            sub.to_string_lossy().into_owned(),
            file.to_string_lossy().into_owned(),
            missing.to_string_lossy().into_owned(),
        ];
        let res = probe_worktree_paths(&paths, 2000);
        assert_eq!(res[&paths[0]], PathPresence::Directory);
        assert_eq!(res[&paths[1]], PathPresence::Other);
        assert_eq!(res[&paths[2]], PathPresence::Missing);
    }

    #[test]
    fn collapses_path_equal_worktrees_preserving_preferred_spelling() {
        let rows = vec![
            WorktreeRowInput {
                path: "/repo/wt".to_string(),
                head: "abc".to_string(),
                branch: "".to_string(),
                is_bare: false,
                is_main_worktree: false,
                is_sparse: None,
            },
            WorktreeRowInput {
                path: "/REPO/WT".to_string(),
                head: "def".to_string(),
                branch: "main".to_string(),
                is_bare: false,
                is_main_worktree: true,
                is_sparse: Some(true),
            },
        ];
        let collapsed = collapse_worktree_rows(
            "/repo/other",
            &rows,
            &["/repo/wt".to_string()],
            "darwin",
        );
        assert_eq!(collapsed.len(), 1);
        assert_eq!(collapsed[0].path, "/repo/wt");
        assert_eq!(collapsed[0].branch, "main");
        assert!(collapsed[0].is_main_worktree);
        assert_eq!(collapsed[0].is_sparse, Some(true));
    }
}
