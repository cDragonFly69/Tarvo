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
        format!(
            "\\\\wsl.localhost\\{distro}{}",
            linux_path.replace('/', "\\")
        )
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

pub fn should_exclude_quick_open_rel_path(
    rel_path: &str,
    exclude_path_prefixes: &[String],
) -> bool {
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

/// Exact UTF-8 byte length of `JSON.stringify(value)` without allocating.
pub fn json_serialized_string_bytes(value: &str) -> usize {
    let mut total = 2; // surrounding quotes
    for b in value.bytes() {
        total += match b {
            b'"' | b'\\' | 0x08 | 0x0c | b'\n' | b'\r' | b'\t' => 2,
            0x00..=0x1f => 6, // \u00XX
            _ => 1,
        };
    }
    total
}

pub fn normalize_relative_path(path: &str, root_path: Option<&str>) -> String {
    let win_sep = match root_path {
        Some(root) => is_windows_absolute_path_like(root),
        None => true,
    };
    let mut out = String::with_capacity(path.len());
    let mut prev_slash = false;
    for ch in path.chars() {
        let is_sep = ch == '/' || (win_sep && ch == '\\');
        if is_sep {
            if !prev_slash && !out.is_empty() {
                out.push('/');
            }
            prev_slash = true;
        } else {
            out.push(ch);
            prev_slash = false;
        }
    }
    out
}

fn normalize_posix_segments(input: &str, is_abs: bool) -> String {
    let mut stack: Vec<&str> = Vec::new();
    for seg in input.split('/') {
        if seg.is_empty() || seg == "." {
            continue;
        }
        if seg == ".." {
            if let Some(&last) = stack.last()
                && last != ".."
            {
                stack.pop();
                continue;
            }
            if !is_abs {
                stack.push("..");
            }
        } else {
            stack.push(seg);
        }
    }
    if is_abs {
        format!("/{}", stack.join("/"))
    } else if stack.is_empty() {
        ".".to_owned()
    } else {
        stack.join("/")
    }
}

fn split_win32_root(path: &str) -> (String, &str) {
    let bytes = path.as_bytes();
    if bytes.len() >= 2 && bytes[0].is_ascii_alphabetic() && bytes[1] == b':' {
        let drive = &path[..2];
        let rest = &path[2..];
        let rest_trimmed = rest.trim_start_matches(['\\', '/']);
        if rest.starts_with('\\') || rest.starts_with('/') {
            return (format!("{drive}\\"), rest_trimmed);
        }
        return (drive.to_owned(), rest_trimmed);
    }
    if path.starts_with("\\\\") || path.starts_with("//") {
        let after = &path[2..];
        let mut parts = after.split(['\\', '/']).filter(|s| !s.is_empty());
        if let (Some(server), Some(share)) = (parts.next(), parts.next()) {
            let prefix = format!("\\\\{server}\\{share}\\");
            // Find remainder after server + share in original string.
            let mut idx = 2;
            let mut found = 0;
            let mut in_seg = false;
            for (offset, ch) in path[2..].char_indices() {
                let is_sep = ch == '\\' || ch == '/';
                if !is_sep && !in_seg {
                    in_seg = true;
                    found += 1;
                } else if is_sep && in_seg {
                    in_seg = false;
                    if found == 2 {
                        idx = 2 + offset + ch.len_utf8();
                        break;
                    }
                }
                idx = 2 + offset + ch.len_utf8();
            }
            let rest = path[idx..].trim_start_matches(['\\', '/']);
            return (prefix, rest);
        }
    }
    (String::new(), path)
}

fn normalize_win32_path(root_prefix: &str, tail: &str) -> String {
    let is_abs = !root_prefix.is_empty();
    let mut stack: Vec<&str> = Vec::new();
    for seg in tail.split(['\\', '/']) {
        if seg.is_empty() || seg == "." {
            continue;
        }
        if seg == ".." {
            if let Some(&last) = stack.last()
                && last != ".."
            {
                stack.pop();
                continue;
            }
            if !is_abs {
                stack.push("..");
            }
        } else {
            stack.push(seg);
        }
    }
    if is_abs {
        if stack.is_empty() {
            root_prefix.to_owned()
        } else {
            format!("{root_prefix}{}", stack.join("\\"))
        }
    } else if stack.is_empty() {
        ".".to_owned()
    } else {
        stack.join("\\")
    }
}

pub fn resolve_search_result_path(root_path: &str, reported_path: &str) -> String {
    if is_windows_absolute_path_like(root_path) {
        if is_windows_absolute_path_like(reported_path) {
            return reported_path.to_owned();
        }
        let (prefix, root_tail) = split_win32_root(root_path);
        let combined = if root_tail.is_empty() {
            reported_path.to_owned()
        } else {
            format!("{root_tail}\\{reported_path}")
        };
        return normalize_win32_path(&prefix, &combined);
    }
    if reported_path.starts_with('/') {
        return reported_path.to_owned();
    }
    let is_abs = root_path.starts_with('/');
    let combined = format!("{root_path}/{reported_path}");
    normalize_posix_segments(&combined, is_abs)
}

pub fn join_search_root(root_path: &str, relative_path: &str) -> String {
    if is_windows_absolute_path_like(root_path) {
        let (prefix, root_tail) = split_win32_root(root_path);
        let combined = if root_tail.is_empty() {
            relative_path.to_owned()
        } else if relative_path.is_empty() {
            root_tail.to_owned()
        } else {
            format!("{root_tail}\\{relative_path}")
        };
        return normalize_win32_path(&prefix, &combined);
    }
    let is_abs = root_path.starts_with('/');
    let combined = if relative_path.is_empty() {
        root_path.to_owned()
    } else {
        format!("{root_path}/{relative_path}")
    };
    normalize_posix_segments(&combined, is_abs)
}

pub fn relative_to_search_root(root_path: &str, absolute_path: &str) -> String {
    if is_windows_absolute_path_like(root_path) {
        let (from_prefix, from_tail) = split_win32_root(root_path);
        let (to_prefix, to_tail) = split_win32_root(absolute_path);
        if !from_prefix.eq_ignore_ascii_case(&to_prefix) {
            return absolute_path.to_owned();
        }
        let from_norm = normalize_win32_path(&from_prefix, from_tail);
        let to_norm = normalize_win32_path(&to_prefix, to_tail);
        let from_segs: Vec<&str> = from_norm[from_prefix.len()..]
            .split('\\')
            .filter(|s| !s.is_empty())
            .collect();
        let to_segs: Vec<&str> = to_norm[to_prefix.len()..]
            .split('\\')
            .filter(|s| !s.is_empty())
            .collect();
        let mut common = 0;
        while common < from_segs.len()
            && common < to_segs.len()
            && from_segs[common].eq_ignore_ascii_case(to_segs[common])
        {
            common += 1;
        }
        let mut out: Vec<&str> =
            Vec::with_capacity((from_segs.len() - common) + (to_segs.len() - common));
        out.extend(std::iter::repeat_n("..", from_segs.len() - common));
        out.extend_from_slice(&to_segs[common..]);
        return out.join("\\");
    }

    let from_norm = normalize_posix_segments(root_path, root_path.starts_with('/'));
    let to_norm = normalize_posix_segments(absolute_path, absolute_path.starts_with('/'));
    let from_segs: Vec<&str> = from_norm.split('/').filter(|s| !s.is_empty()).collect();
    let to_segs: Vec<&str> = to_norm.split('/').filter(|s| !s.is_empty()).collect();
    let mut common = 0;
    while common < from_segs.len() && common < to_segs.len() && from_segs[common] == to_segs[common]
    {
        common += 1;
    }
    let mut out: Vec<&str> =
        Vec::with_capacity((from_segs.len() - common) + (to_segs.len() - common));
    out.extend(std::iter::repeat_n("..", from_segs.len() - common));
    out.extend_from_slice(&to_segs[common..]);
    out.join("/")
}
