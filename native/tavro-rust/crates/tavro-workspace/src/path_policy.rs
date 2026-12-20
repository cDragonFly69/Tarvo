use std::borrow::Cow;

pub const DEFAULT_MAX_PATH_BYTES: usize = 64 * 1024;

const HIDDEN_DIR_BLOCKLIST: &[&str] = &[
    ".git",
    ".next",
    ".nuxt",
    ".cache",
    ".stably",
    ".vscode",
    ".idea",
    ".yarn",
    ".pnpm-store",
    ".terraform",
    ".docker",
    ".husky",
    ".npm",
    ".npm-global",
    ".gvfs",
];

const HIDDEN_PATH_BLOCKLIST: &[&str] = &[".local/share"];
const NON_DOTTED_PRUNE: &str = "node_modules";

pub fn is_windows_absolute_path_like(path: &str) -> bool {
    let bytes = path.as_bytes();
    if bytes.len() >= 3
        && bytes[0].is_ascii_alphabetic()
        && bytes[1] == b':'
        && (bytes[2] == b'/' || bytes[2] == b'\\')
    {
        return true;
    }
    path.starts_with("\\\\") || path.starts_with("//")
}

fn starts_with_windows_drive(path: &str) -> bool {
    let bytes = path.as_bytes();
    bytes.len() >= 3
        && bytes[0].is_ascii_alphabetic()
        && bytes[1] == b':'
        && (bytes[2] == b'/' || bytes[2] == b'\\')
}

pub fn to_windows_wsl_drive_path(linux_path: &str) -> Option<String> {
    let rest = linux_path.strip_prefix("/mnt/")?;
    let mut chars = rest.chars();
    let drive = chars.next()?;
    if !drive.is_ascii_lowercase() {
        return None;
    }
    let tail = chars.as_str();
    if !tail.is_empty() && !tail.starts_with('/') {
        return None;
    }
    // Match JS regex `/^\/mnt\/([a-z])(\/.*)?$/`: `.` excludes line terminators.
    if tail
        .chars()
        .any(|c| matches!(c, '\r' | '\n' | '\u{2028}' | '\u{2029}'))
    {
        return None;
    }
    let drive_upper = drive.to_ascii_uppercase();
    if tail.is_empty() {
        Some(format!("{drive_upper}:\\"))
    } else {
        Some(format!("{drive_upper}:{}", tail.replace('/', "\\")))
    }
}

pub fn to_windows_wsl_unc_path(linux_path: &str, distro: &str) -> String {
    if linux_path == "/" {
        format!("\\\\wsl.localhost\\{distro}\\")
    } else {
        format!("\\\\wsl.localhost\\{distro}{}", linux_path.replace('/', "\\"))
    }
}

pub fn to_windows_wsl_path(linux_path: &str, distro: &str) -> String {
    to_windows_wsl_drive_path(linux_path)
        .unwrap_or_else(|| to_windows_wsl_unc_path(linux_path, distro))
}

fn is_parent_relative_path(rel_path: &str) -> bool {
    rel_path == ".." || rel_path.starts_with("../")
}

fn has_parent_traversal_segment(rel_path: &str) -> bool {
    rel_path.split('/').any(|segment| segment == "..")
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum RgLineError {
    WslBackslash,
}

pub fn normalize_quick_open_rg_line<'a>(
    raw_line: &'a str,
    root_path: &str,
    wsl_distro_for_output: Option<&str>,
) -> Result<Option<Cow<'a, str>>, RgLineError> {
    if let Some(distro) = wsl_distro_for_output {
        if raw_line.contains('\\') {
            return Err(RgLineError::WslBackslash);
        }
        if raw_line.is_empty() {
            return Ok(None);
        }
        let translated: Cow<'a, str> = if raw_line.starts_with('/') {
            Cow::Owned(to_windows_wsl_path(raw_line, distro))
        } else {
            Cow::Borrowed(raw_line)
        };
        let is_absolute = translated.as_ref() != raw_line
            || raw_line.starts_with('/')
            || starts_with_windows_drive(raw_line)
            || raw_line.starts_with("\\\\");
        return Ok(normalize_with_mode(translated, root_path, is_absolute));
    }

    if raw_line.is_empty() {
        return Ok(None);
    }
    let is_absolute = raw_line.starts_with('/')
        || starts_with_windows_drive(raw_line)
        || raw_line.starts_with("\\\\");
    Ok(normalize_with_mode(
        Cow::Borrowed(raw_line),
        root_path,
        is_absolute,
    ))
}

fn normalize_with_mode<'a>(
    line: Cow<'a, str>,
    root_path: &str,
    is_absolute: bool,
) -> Option<Cow<'a, str>> {
    if !is_absolute {
        if line == "." {
            return None;
        }
        let rel = match line {
            Cow::Borrowed(s) => Cow::Borrowed(s.strip_prefix("./").unwrap_or(s)),
            Cow::Owned(s) => {
                if let Some(stripped) = s.strip_prefix("./") {
                    Cow::Owned(stripped.to_owned())
                } else {
                    Cow::Owned(s)
                }
            }
        };
        if rel.is_empty()
            || rel.starts_with('/')
            || is_parent_relative_path(&rel)
            || has_parent_traversal_segment(&rel)
        {
            return None;
        }
        return Some(rel);
    }

    let windows_path = is_windows_absolute_path_like(root_path);
    let normalized: Cow<'a, str> = if windows_path && line.contains('\\') {
        Cow::Owned(line.replace('\\', "/"))
    } else {
        line
    };
    let root: Cow<'_, str> = if windows_path && root_path.contains('\\') {
        Cow::Owned(root_path.replace('\\', "/"))
    } else {
        Cow::Borrowed(root_path)
    };
    let trimmed_root = root.trim_end_matches('/');
    if !normalized.starts_with(trimmed_root) {
        return None;
    }
    let remainder = &normalized[trimmed_root.len()..];
    let rel = remainder.strip_prefix('/')?;
    if rel.is_empty()
        || rel.starts_with('/')
        || is_parent_relative_path(rel)
        || has_parent_traversal_segment(rel)
    {
        return None;
    }
    Some(Cow::Owned(rel.to_owned()))
}

fn contains_blocked_rel_path(path: &str, blocked_path: &str) -> bool {
    if path == blocked_path {
        return true;
    }
    if path.starts_with(blocked_path) && path.as_bytes().get(blocked_path.len()) == Some(&b'/') {
        return true;
    }
    if path.ends_with(blocked_path)
        && path.len() > blocked_path.len()
        && path.as_bytes()[path.len() - blocked_path.len() - 1] == b'/'
    {
        return true;
    }
    let bytes = path.as_bytes();
    let needle = blocked_path.as_bytes();
    let mut start = 0;
    while let Some(pos) = path[start..].find(blocked_path) {
        let abs = start + pos;
        let before_ok = abs > 0 && bytes[abs - 1] == b'/';
        let after_ok = abs + needle.len() < bytes.len() && bytes[abs + needle.len()] == b'/';
        if before_ok && after_ok {
            return true;
        }
        start = abs + 1;
    }
    false
}

pub fn should_include_quick_open_path(path: &str) -> bool {
    for blocked in HIDDEN_PATH_BLOCKLIST {
        if contains_blocked_rel_path(path, blocked) {
            return false;
        }
    }
    for segment in path.split('/') {
        if segment == NON_DOTTED_PRUNE || HIDDEN_DIR_BLOCKLIST.contains(&segment) {
            return false;
        }
    }
    true
}

pub fn should_exclude_quick_open_rel_path(rel_path: &str, exclude_path_prefixes: &[String]) -> bool {
    for prefix in exclude_path_prefixes {
        if rel_path == prefix {
            return true;
        }
        if rel_path.len() > prefix.len()
            && rel_path.as_bytes()[prefix.len()] == b'/'
            && rel_path.starts_with(prefix.as_str())
        {
            return true;
        }
    }
    false
}
