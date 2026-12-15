use serde::{Deserialize, Serialize};
use std::fs;
use std::io::{self, BufRead, Write};
use std::path::{Component, Path, PathBuf};
use unicode_normalization::UnicodeNormalization;

pub const PATH_ACCESS_DENIED_MESSAGE: &str =
    "Access denied: path resolves outside allowed directories. If this blocks a legitimate workflow, please file a GitHub issue.";

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum SymlinkWhich {
    First,
    Deepest,
}

#[derive(Debug, Deserialize)]
#[serde(tag = "op", rename_all = "snake_case")]
pub enum FileAuthRequest {
    ResolveAuthorizedPath {
        #[serde(rename = "targetPath")]
        target_path: String,
        #[serde(rename = "canonicalizableRoots")]
        canonicalizable_roots: Vec<String>,
        #[serde(rename = "exactRoots")]
        exact_roots: Vec<String>,
        #[serde(rename = "registeredWorktreeRoots")]
        registered_worktree_roots: Vec<String>,
        #[serde(rename = "preserveSymlink")]
        preserve_symlink: Option<bool>,
    },
    IsDescendantOrEqual {
        #[serde(rename = "targetPath")]
        target_path: String,
        #[serde(rename = "basePath")]
        base_path: String,
    },
    FindSymlinkBelowRoot {
        #[serde(rename = "rootPath")]
        root_path: String,
        path: String,
        which: SymlinkWhich,
    },
    CheckAutomaticLoadPath {
        #[serde(rename = "filePath")]
        file_path: String,
        #[serde(rename = "windowsFlavor")]
        windows_flavor: Option<bool>,
    },
    ValidateGitRelativeFilePath {
        #[serde(rename = "worktreePath")]
        worktree_path: String,
        #[serde(rename = "filePath")]
        file_path: String,
    },
    ValidateFullGitObjectId {
        value: String,
        label: String,
    },
}

#[derive(Debug, Serialize)]
#[serde(untagged)]
pub enum FileAuthResponse {
    ResolvedPath {
        ok: bool,
        #[serde(rename = "resolvedPath")]
        resolved_path: String,
    },
    BoolResult {
        ok: bool,
        result: bool,
    },
    SymlinkResult {
        ok: bool,
        symlink: Option<String>,
    },
    AutomaticLoadCheck {
        ok: bool,
        refused: bool,
        #[serde(rename = "isNetworkShare")]
        is_network_share: bool,
    },
    ValidatedPath {
        ok: bool,
        #[serde(rename = "relativePath")]
        relative_path: String,
    },
    ValidatedOid {
        ok: bool,
        value: String,
    },
    Error {
        ok: bool,
        error: String,
    },
}

pub fn serve_workspace_file_auth<R: BufRead, W: Write>(
    reader: R,
    mut writer: W,
) -> io::Result<()> {
    for line_result in reader.lines() {
        let line = line_result?;
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }
        let response = match serde_json::from_str::<FileAuthRequest>(trimmed) {
            Ok(req) => handle_file_auth_request(req),
            Err(err) => FileAuthResponse::Error {
                ok: false,
                error: format!("invalid file-auth request: {err}"),
            },
        };
        serde_json::to_writer(&mut writer, &response)?;
        writer.write_all(b"\n")?;
        writer.flush()?;
    }
    Ok(())
}

fn handle_file_auth_request(req: FileAuthRequest) -> FileAuthResponse {
    match req {
        FileAuthRequest::ResolveAuthorizedPath {
            target_path,
            canonicalizable_roots,
            exact_roots,
            registered_worktree_roots,
            preserve_symlink,
        } => match resolve_authorized_path(
            &target_path,
            &canonicalizable_roots,
            &exact_roots,
            &registered_worktree_roots,
            preserve_symlink.unwrap_or(false),
        ) {
            Ok(resolved_path) => FileAuthResponse::ResolvedPath {
                ok: true,
                resolved_path,
            },
            Err(error) => FileAuthResponse::Error { ok: false, error },
        },
        FileAuthRequest::IsDescendantOrEqual {
            target_path,
            base_path,
        } => FileAuthResponse::BoolResult {
            ok: true,
            result: is_descendant_or_equal(&target_path, &base_path),
        },
        FileAuthRequest::FindSymlinkBelowRoot {
            root_path,
            path,
            which,
        } => match find_symlink_below_root(&root_path, &path, which) {
            Ok(symlink) => FileAuthResponse::SymlinkResult { ok: true, symlink },
            Err(err) => FileAuthResponse::Error {
                ok: false,
                error: err.to_string(),
            },
        },
        FileAuthRequest::CheckAutomaticLoadPath {
            file_path,
            windows_flavor,
        } => {
            let win = windows_flavor.unwrap_or(cfg!(windows));
            FileAuthResponse::AutomaticLoadCheck {
                ok: true,
                refused: is_refused_automatic_load_path(&file_path, win),
                is_network_share: is_network_share_path(&file_path, win),
            }
        }
        FileAuthRequest::ValidateGitRelativeFilePath {
            worktree_path,
            file_path,
        } => match validate_git_relative_file_path(&worktree_path, &file_path) {
            Ok(relative_path) => FileAuthResponse::ValidatedPath {
                ok: true,
                relative_path,
            },
            Err(error) => FileAuthResponse::Error { ok: false, error },
        },
        FileAuthRequest::ValidateFullGitObjectId { value, label } => {
            match validate_full_git_object_id(&value, &label) {
                Ok(validated) => FileAuthResponse::ValidatedOid {
                    ok: true,
                    value: validated,
                },
                Err(error) => FileAuthResponse::Error { ok: false, error },
            }
        }
    }
}

/// Lexical path normalization (resolves `.` and `..` without touching disk), matching Node's `path.resolve` on already-absolute paths.
pub fn normalize_lexical_path(path: &Path) -> PathBuf {
    let mut stack: Vec<Component<'_>> = Vec::new();
    for comp in path.components() {
        match comp {
            Component::CurDir => {}
            Component::ParentDir => match stack.last() {
                Some(Component::Normal(_)) => {
                    stack.pop();
                }
                Some(Component::RootDir | Component::Prefix(_)) => {}
                _ => stack.push(comp),
            },
            _ => stack.push(comp),
        }
    }
    if stack.is_empty() {
        PathBuf::from(".")
    } else {
        stack.iter().collect()
    }
}

pub fn resolve_against_cwd(path_str: &str) -> Result<PathBuf, String> {
    let p = Path::new(path_str);
    if p.is_absolute() {
        Ok(normalize_lexical_path(p))
    } else {
        let cwd = std::env::current_dir().map_err(|e| e.to_string())?;
        Ok(normalize_lexical_path(&cwd.join(p)))
    }
}

pub fn is_descendant_or_equal_exact(resolved_target: &str, resolved_base: &str) -> bool {
    if resolved_target == resolved_base {
        return true;
    }
    let target = Path::new(resolved_target);
    let base = Path::new(resolved_base);
    let mut target_comps = target.components();
    for base_comp in base.components() {
        match target_comps.next() {
            Some(tc) if tc == base_comp => {}
            _ => return false,
        }
    }
    true
}

pub fn is_descendant_or_equal(resolved_target: &str, resolved_base: &str) -> bool {
    if is_descendant_or_equal_exact(resolved_target, resolved_base) {
        return true;
    }
    if let Some(ancestor) = folded_containment_ancestor(resolved_target, resolved_base) {
        return is_same_filesystem_object(&ancestor, Path::new(resolved_base));
    }
    false
}

fn has_non_ascii(value: &str) -> bool {
    value.bytes().any(|b| b > 0x7f)
}

fn folded_containment_ancestor(resolved_target: &str, resolved_base: &str) -> Option<PathBuf> {
    if !has_non_ascii(resolved_target) || !has_non_ascii(resolved_base) {
        return None;
    }
    let folded_base: String = resolved_base.nfc().collect();
    let folded_target: String = resolved_target.nfc().collect();
    if !is_descendant_or_equal_exact(&folded_target, &folded_base) {
        return None;
    }
    let base_count = Path::new(&folded_base).components().count();
    let target_count = Path::new(&folded_target).components().count();
    let depth = target_count.saturating_sub(base_count);
    let mut ancestor = PathBuf::from(resolved_target);
    for _ in 0..depth {
        ancestor = ancestor.parent()?.to_path_buf();
    }
    Some(ancestor)
}

#[cfg(unix)]
fn is_same_filesystem_object(path_a: &Path, path_b: &Path) -> bool {
    use std::os::unix::fs::MetadataExt;
    let (Ok(meta_a), Ok(meta_b)) = (fs::metadata(path_a), fs::metadata(path_b)) else {
        return false;
    };
    meta_a.ino() != 0 && meta_a.dev() == meta_b.dev() && meta_a.ino() == meta_b.ino()
}

#[cfg(not(unix))]
fn is_same_filesystem_object(path_a: &Path, path_b: &Path) -> bool {
    let (Ok(real_a), Ok(real_b)) = (fs::canonicalize(path_a), fs::canonicalize(path_b)) else {
        return false;
    };
    real_a == real_b
}

pub fn is_enoent(err: &io::Error) -> bool {
    err.kind() == io::ErrorKind::NotFound
}

pub fn is_path_absent_error(err: &io::Error) -> bool {
    is_enoent(err) || err.raw_os_error() == Some(libc::ENOTDIR)
}

/// Parse `\\wsl.localhost\<distro>\<linux_path>` or `\\wsl$\<distro>\<linux_path>`.
pub fn parse_wsl_unc_path(path: &str) -> Option<(String, String)> {
    let normalized = path.replace('/', "\\");
    let rest = normalized.strip_prefix("\\\\")?;
    let mut parts = rest.splitn(3, '\\');
    let host = parts.next()?;
    if !host.eq_ignore_ascii_case("wsl.localhost") && !host.eq_ignore_ascii_case("wsl$") {
        return None;
    }
    let distro = parts.next()?;
    if distro.is_empty() {
        return None;
    }
    let tail = parts.next().unwrap_or("");
    let linux_path = if tail.is_empty() {
        "/".to_string()
    } else {
        format!("/{}", tail.replace('\\', "/"))
    };
    Some((distro.to_string(), linux_path))
}

pub fn wsl_unc_drive_fs_path(path: &str, is_windows: bool) -> Option<String> {
    if !is_windows {
        return None;
    }
    let (_distro, linux_path) = parse_wsl_unc_path(path)?;
    crate::path_policy::to_windows_wsl_drive_path(&linux_path)
}

pub fn windows_fs_path(path: &str, is_windows: bool) -> String {
    wsl_unc_drive_fs_path(path, is_windows).unwrap_or_else(|| path.to_string())
}

pub fn realpath_across_wsl_drive_mount(path: &str) -> io::Result<String> {
    let fs_target = windows_fs_path(path, cfg!(windows));
    let real = fs::canonicalize(&fs_target)?;
    let real_str = strip_win_verbatim_prefix(&real);
    if cfg!(windows)
        && let Some((distro, _)) = parse_wsl_unc_path(path)
        && wsl_unc_drive_fs_path(path, true).is_some()
        && let Some((drive, tail)) = split_windows_drive_path(&real_str)
    {
        let prefix = if path.replace('/', "\\").to_ascii_lowercase().starts_with("\\\\wsl$\\") {
            format!("\\\\wsl$\\{distro}")
        } else {
            format!("\\\\wsl.localhost\\{distro}")
        };
        let tail_part = if tail.is_empty() {
            String::new()
        } else {
            format!("\\{}", tail.replace('/', "\\"))
        };
        return Ok(format!(
            "{prefix}\\mnt\\{}{tail_part}",
            drive.to_ascii_lowercase()
        ));
    }
    Ok(real_str)
}

fn strip_win_verbatim_prefix(path: &Path) -> String {
    let s = path.to_string_lossy();
    if cfg!(windows) {
        if let Some(unc) = s.strip_prefix("\\\\?\\UNC\\") {
            return format!("\\\\{unc}");
        }
        if let Some(drive) = s.strip_prefix("\\\\?\\") {
            return drive.to_string();
        }
    }
    s.into_owned()
}

fn split_windows_drive_path(path: &str) -> Option<(char, &str)> {
    let bytes = path.as_bytes();
    if bytes.len() >= 2 && bytes[0].is_ascii_alphabetic() && bytes[1] == b':' {
        let rest = path[2..].trim_start_matches(['\\', '/']);
        return Some((bytes[0] as char, rest));
    }
    None
}

pub fn is_windows_reserved_device_name(file_path: &str, windows_flavor: bool) -> bool {
    if !windows_flavor {
        return false;
    }
    let normalized = file_path.replace('/', "\\");
    let base = normalized.rsplit('\\').next().unwrap_or(&normalized);
    let trimmed = base.trim_end_matches(['.', ' ']);
    let stem = trimmed.split(['.', ':']).next().unwrap_or("");
    let stem = stem.trim_end_matches(' ');
    let lower = stem.to_ascii_lowercase();
    if matches!(
        lower.as_str(),
        "con" | "prn" | "aux" | "nul" | "conin$" | "conout$" | "clock$"
    ) {
        return true;
    }
    if let Some(rest) = lower.strip_prefix("com").or_else(|| lower.strip_prefix("lpt")) {
        let mut chars = rest.chars();
        if let (Some(ch), None) = (chars.next(), chars.next()) {
            return ch.is_ascii_digit() || matches!(ch, '\u{00B9}' | '\u{00B2}' | '\u{00B3}');
        }
    }
    false
}

pub fn is_device_namespace_path(file_path: &str, windows_flavor: bool) -> bool {
    if !windows_flavor {
        return false;
    }
    let normalized = file_path.replace('/', "\\");
    normalized.starts_with("\\\\?\\") || normalized.starts_with("\\\\.\\")
}

pub fn is_network_share_path(file_path: &str, windows_flavor: bool) -> bool {
    if !windows_flavor || is_device_namespace_path(file_path, true) {
        return false;
    }
    let normalized = file_path.replace('/', "\\");
    normalized.starts_with("\\\\") && parse_wsl_unc_path(&normalized).is_none()
}

pub fn is_refused_automatic_load_path(file_path: &str, windows_flavor: bool) -> bool {
    is_device_namespace_path(file_path, windows_flavor)
        || is_windows_reserved_device_name(file_path, windows_flavor)
}

pub fn find_symlink_below_root(
    root_path: &str,
    target_path: &str,
    which: SymlinkWhich,
) -> io::Result<Option<String>> {
    let root = resolve_against_cwd(root_path).map_err(io::Error::other)?;
    let target = resolve_against_cwd(target_path).map_err(io::Error::other)?;
    let root_str = root.to_string_lossy();
    let target_str = target.to_string_lossy();
    if root == target || !is_descendant_or_equal_exact(&target_str, &root_str) {
        return Ok(None);
    }
    let rel = target
        .strip_prefix(&root)
        .map_err(io::Error::other)?;
    let mut current = root.clone();
    let mut found: Option<String> = None;
    for comp in rel.components() {
        current.push(comp);
        let fs_path = windows_fs_path(&current.to_string_lossy(), cfg!(windows));
        let meta = fs::symlink_metadata(&fs_path)?;
        if meta.file_type().is_symlink() {
            let current_str = current.to_string_lossy().into_owned();
            found = Some(current_str);
            if which == SymlinkWhich::First {
                return Ok(found);
            }
        }
    }
    Ok(found)
}

fn is_path_allowed(
    target_path: &str,
    canonicalizable_roots: &[String],
    exact_roots: &[String],
) -> bool {
    if exact_roots
        .iter()
        .any(|root| is_descendant_or_equal_exact(target_path, root))
    {
        return true;
    }
    canonicalizable_roots
        .iter()
        .any(|root| is_descendant_or_equal(target_path, root))
}

fn is_path_allowed_including_registered_worktrees(
    target_path: &str,
    canonical_source_path: Option<&str>,
    canonicalizable_roots: &[String],
    exact_roots: &[String],
    registered_worktree_roots: &[String],
) -> bool {
    if is_path_allowed(target_path, canonicalizable_roots, exact_roots) {
        return true;
    }
    if registered_worktree_roots
        .iter()
        .any(|root| is_descendant_or_equal(target_path, root))
    {
        return true;
    }
    if let Some(source) = canonical_source_path {
        if is_allowed_by_canonical_roots(target_path, source, canonicalizable_roots) {
            return true;
        }
        if is_allowed_by_canonical_roots(target_path, source, registered_worktree_roots) {
            return true;
        }
    }
    false
}

fn is_allowed_by_canonical_roots(
    target_path: &str,
    source_path: &str,
    roots: &[String],
) -> bool {
    for root in roots {
        let Ok(resolved_root) = resolve_against_cwd(root) else {
            continue;
        };
        let resolved_root_str = resolved_root.to_string_lossy();
        if !is_descendant_or_equal(source_path, &resolved_root_str) {
            continue;
        }
        let canonical_root = match realpath_across_wsl_drive_mount(&resolved_root_str) {
            Ok(real) => real,
            Err(err) if is_enoent(&err) => resolved_root_str.into_owned(),
            Err(_) => continue,
        };
        if is_descendant_or_equal(target_path, &canonical_root) {
            return true;
        }
    }
    false
}

fn is_symlink(path: &Path) -> io::Result<bool> {
    let fs_path = windows_fs_path(&path.to_string_lossy(), cfg!(windows));
    match fs::symlink_metadata(&fs_path) {
        Ok(meta) => Ok(meta.file_type().is_symlink()),
        Err(err) if is_enoent(&err) => Ok(false),
        Err(err) => Err(err),
    }
}

fn resolve_authorized_missing_path(
    resolved_target: &Path,
    canonicalizable_roots: &[String],
    exact_roots: &[String],
    registered_worktree_roots: &[String],
) -> Result<String, String> {
    let resolved_target_str = resolved_target.to_string_lossy();
    let mut existing_ancestor = resolved_target.to_path_buf();
    let mut missing_segments: Vec<std::ffi::OsString> = Vec::new();

    loop {
        let ancestor_str = existing_ancestor.to_string_lossy().into_owned();
        match realpath_across_wsl_drive_mount(&ancestor_str) {
            Ok(real_ancestor) => {
                let mut candidate = PathBuf::from(&real_ancestor);
                for seg in &missing_segments {
                    candidate.push(seg);
                }
                let candidate_str = normalize_lexical_path(&candidate)
                    .to_string_lossy()
                    .into_owned();
                if !is_path_allowed_including_registered_worktrees(
                    &candidate_str,
                    Some(&resolved_target_str),
                    canonicalizable_roots,
                    exact_roots,
                    registered_worktree_roots,
                ) {
                    return Err(PATH_ACCESS_DENIED_MESSAGE.to_string());
                }
                return Ok(candidate_str);
            }
            Err(err) if is_enoent(&err) => {
                if is_symlink(&existing_ancestor).map_err(|e| e.to_string())? {
                    return Err(PATH_ACCESS_DENIED_MESSAGE.to_string());
                }
                let Some(parent) = existing_ancestor.parent() else {
                    return Err(err.to_string());
                };
                if parent == existing_ancestor {
                    return Err(err.to_string());
                }
                if let Some(name) = existing_ancestor.file_name() {
                    missing_segments.insert(0, name.to_os_string());
                }
                existing_ancestor = parent.to_path_buf();
            }
            Err(err) => return Err(err.to_string()),
        }
    }
}

pub fn resolve_authorized_path(
    target_path: &str,
    canonicalizable_roots: &[String],
    exact_roots: &[String],
    registered_worktree_roots: &[String],
    preserve_symlink: bool,
) -> Result<String, String> {
    let resolved_target = resolve_against_cwd(target_path)?;
    let resolved_target_str = resolved_target.to_string_lossy().into_owned();

    if !is_path_allowed_including_registered_worktrees(
        &resolved_target_str,
        None,
        canonicalizable_roots,
        exact_roots,
        registered_worktree_roots,
    ) {
        return Err(PATH_ACCESS_DENIED_MESSAGE.to_string());
    }

    if preserve_symlink {
        let parent = resolved_target
            .parent()
            .unwrap_or(&resolved_target)
            .to_path_buf();
        let parent_str = parent.to_string_lossy().into_owned();
        let real_parent = match realpath_across_wsl_drive_mount(&parent_str) {
            Ok(real) => real,
            Err(err) if is_enoent(&err) => {
                return resolve_authorized_missing_path(
                    &resolved_target,
                    canonicalizable_roots,
                    exact_roots,
                    registered_worktree_roots,
                );
            }
            Err(err) => return Err(err.to_string()),
        };
        let mut candidate = PathBuf::from(real_parent);
        if let Some(base) = resolved_target.file_name() {
            candidate.push(base);
        }
        let candidate_str = normalize_lexical_path(&candidate)
            .to_string_lossy()
            .into_owned();
        if !is_path_allowed_including_registered_worktrees(
            &candidate_str,
            Some(&resolved_target_str),
            canonicalizable_roots,
            exact_roots,
            registered_worktree_roots,
        ) {
            return Err(PATH_ACCESS_DENIED_MESSAGE.to_string());
        }
        return Ok(candidate_str);
    }

    match realpath_across_wsl_drive_mount(&resolved_target_str) {
        Ok(real_str) => {
            let real_resolved = normalize_lexical_path(Path::new(&real_str))
                .to_string_lossy()
                .into_owned();
            if !is_path_allowed_including_registered_worktrees(
                &real_resolved,
                Some(&resolved_target_str),
                canonicalizable_roots,
                exact_roots,
                registered_worktree_roots,
            ) {
                return Err(PATH_ACCESS_DENIED_MESSAGE.to_string());
            }
            Ok(real_resolved)
        }
        Err(err) if is_enoent(&err) => resolve_authorized_missing_path(
            &resolved_target,
            canonicalizable_roots,
            exact_roots,
            registered_worktree_roots,
        ),
        Err(err) => Err(err.to_string()),
    }
}

pub fn validate_git_relative_file_path(
    worktree_path: &str,
    file_path: &str,
) -> Result<String, String> {
    if file_path.is_empty()
        || file_path.contains('\0')
        || Path::new(file_path).is_absolute()
    {
        return Err("Access denied: invalid git file path".to_string());
    }
    let resolved_worktree = resolve_against_cwd(worktree_path)?;
    let resolved_file = normalize_lexical_path(&resolved_worktree.join(file_path));
    let wt_str = resolved_worktree.to_string_lossy();
    let file_str = resolved_file.to_string_lossy();
    if !is_descendant_or_equal(&file_str, &wt_str) {
        return Err("Access denied: git file path escapes the selected worktree".to_string());
    }
    let rel = resolved_file
        .strip_prefix(&resolved_worktree)
        .map_err(|_| "Access denied: invalid git file path".to_string())?;
    let rel_str = rel.to_string_lossy().into_owned();
    if rel_str.is_empty() {
        return Err("Access denied: invalid git file path".to_string());
    }
    Ok(rel_str)
}

pub fn validate_full_git_object_id(value: &str, label: &str) -> Result<String, String> {
    let valid_len = value.len() == 40 || value.len() == 64;
    if !valid_len || !value.bytes().all(|b| b.is_ascii_hexdigit()) {
        return Err(format!("{label} must be a full git object id"));
    }
    Ok(value.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn detects_windows_reserved_devices_and_network_shares() {
        assert!(is_windows_reserved_device_name("C:\\Users\\me\\NUL.png", true));
        assert!(is_windows_reserved_device_name("C:\\Users\\me\\com1.jpg", true));
        assert!(is_windows_reserved_device_name("C:\\Users\\me\\Lpt9 .gif", true));
        assert!(is_windows_reserved_device_name("C:\\Users\\me\\aux..png", true));
        assert!(is_windows_reserved_device_name("C:\\Users\\me\\NUL:stream.png", true));
        assert!(is_windows_reserved_device_name("C:\\Users\\me\\CONIN$.png", true));
        assert!(is_windows_reserved_device_name("C:\\Users\\me\\com\u{00B9}.png", true));
        assert!(!is_windows_reserved_device_name("C:\\Users\\me\\notes.png", true));
        assert!(!is_windows_reserved_device_name("/tmp/NUL.png", false));

        assert!(is_device_namespace_path("\\\\?\\UNC\\a\\b", true));
        assert!(is_device_namespace_path("//./C:/x", true));
        assert!(is_network_share_path("\\\\server\\share\\x.png", true));
        assert!(is_network_share_path("//server/share/x.png", true));
        assert!(!is_network_share_path("\\\\wsl.localhost\\Ubuntu\\home\\a", true));
        assert!(!is_network_share_path("\\\\wsl$\\Ubuntu\\home\\a", true));
    }

    #[cfg(unix)]
    #[test]
    fn authorizes_and_blocks_symlink_escape_and_dangling_links() -> io::Result<()> {
        use std::os::unix::fs::symlink;

        let dir = tempfile::tempdir()?;
        let base = fs::canonicalize(dir.path())?;
        let root = base.join("root");
        let outside = base.join("outside");
        fs::create_dir_all(&root)?;
        fs::create_dir_all(&outside)?;
        fs::write(root.join("ok.txt"), b"ok")?;
        fs::write(outside.join("secret.txt"), b"secret")?;

        symlink(outside.join("secret.txt"), root.join("escape.txt"))?;
        symlink(outside.join("missing.txt"), root.join("dangling.txt"))?;

        let root_str = root.to_string_lossy().into_owned();
        let roots = vec![root_str.clone()];

        let ok = resolve_authorized_path(
            &root.join("ok.txt").to_string_lossy(),
            &roots,
            &[],
            &[],
            false,
        )
        .expect("inside root should succeed");
        assert_eq!(ok, root.join("ok.txt").to_string_lossy());

        // Symlink escape rejected when following
        let err = resolve_authorized_path(
            &root.join("escape.txt").to_string_lossy(),
            &roots,
            &[],
            &[],
            false,
        )
        .unwrap_err();
        assert!(err.contains("Access denied"));

        // Preserved symlink allows acting on the link entry itself inside root
        let preserved = resolve_authorized_path(
            &root.join("escape.txt").to_string_lossy(),
            &roots,
            &[],
            &[],
            true,
        )
        .expect("preserve_symlink should keep leaf inside root");
        assert_eq!(preserved, root.join("escape.txt").to_string_lossy());

        // Dangling symlink rejected
        let dangling_err = resolve_authorized_path(
            &root.join("dangling.txt").to_string_lossy(),
            &roots,
            &[],
            &[],
            false,
        )
        .unwrap_err();
        assert!(dangling_err.contains("Access denied"));

        // Find symlink below root
        let nested = root.join("sub");
        fs::create_dir_all(&nested)?;
        symlink(&outside, nested.join("link"))?;
        let found = find_symlink_below_root(
            &root_str,
            &nested.join("link").join("secret.txt").to_string_lossy(),
            SymlinkWhich::First,
        )?;
        assert_eq!(found, Some(nested.join("link").to_string_lossy().into_owned()));

        Ok(())
    }
}
