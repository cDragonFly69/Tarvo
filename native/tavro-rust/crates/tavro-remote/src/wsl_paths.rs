//! WSL UNC / Windows drive path parsing, conversion, and `/proc/mounts` filtering.
//!
//! Mirrors `src/shared/file-access/wsl-paths.ts`,
//! `src/main/wsl/filesystem/wsl-unc-drive-fs-path.ts`,
//! `src/main/wsl/filesystem/wsl-share-path-resolution.ts`, and
//! `src/main/wsl/filesystem/wsl-guest-windows-drive-path.ts`.

use crate::text::{is_js_whitespace, js_trim};
use serde::{Deserialize, Serialize};

/// Bound `/proc/mounts` input size to prevent unbounded memory growth.
pub const MAX_PROC_MOUNTS_BYTES: usize = 4 * 1024 * 1024;
pub const MAX_MOUNT_POINTS: usize = 8_192;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WslUncPathInfo {
    pub distro: String,
    pub linux_path: String,
}

fn is_path_sep(byte: u8) -> bool {
    byte == b'/' || byte == b'\\'
}

/// Parse `\\wsl.localhost\<distro>\...` or `\\wsl$\<distro>\...` (either slash, case-insensitive).
pub fn parse_wsl_unc_path(path: &str) -> Option<WslUncPathInfo> {
    let bytes = path.as_bytes();
    if bytes.len() < 7 || !is_path_sep(bytes[0]) || !is_path_sep(bytes[1]) {
        return None;
    }
    let normalized = if path.contains('\\') {
        path.replace('\\', "/")
    } else {
        path.to_string()
    };
    let rest = normalized.strip_prefix("//")?;
    let slash_after_host = rest.find('/')?;
    let host = &rest[..slash_after_host];
    if !host.eq_ignore_ascii_case("wsl.localhost") && !host.eq_ignore_ascii_case("wsl$") {
        return None;
    }
    let after_host = &rest[slash_after_host + 1..];
    if after_host.is_empty() {
        return None;
    }
    let (distro, linux_path) = match after_host.find('/') {
        Some(idx) => {
            if idx == 0 {
                return None;
            }
            (&after_host[..idx], &after_host[idx..])
        }
        None => (after_host, "/"),
    };
    Some(WslUncPathInfo {
        distro: distro.to_string(),
        linux_path: linux_path.to_string(),
    })
}

/// True when a path names a WSL share, including Windows' `\\?\UNC\wsl.localhost\...` spelling.
pub fn is_wsl_share_path(path: &str) -> bool {
    if parse_wsl_unc_path(path).is_some() {
        return true;
    }
    let bytes = path.as_bytes();
    if bytes.len() >= 8
        && is_path_sep(bytes[0])
        && is_path_sep(bytes[1])
        && bytes[2] == b'?'
        && is_path_sep(bytes[3])
        && bytes[4..7].eq_ignore_ascii_case(b"UNC")
        && is_path_sep(bytes[7])
    {
        let stripped = format!("\\\\{}", &path[8..]);
        return parse_wsl_unc_path(&stripped).is_some();
    }
    false
}

/// Convert a lowercase `/mnt/<drive>(/...)?` drvfs path to Windows `C:\...` form.
/// Rejects line terminators (`\r`, `\n`) so stray output lines cannot become drive paths.
pub fn to_windows_wsl_drive_path(linux_path: &str) -> Option<String> {
    if linux_path.contains('\n') || linux_path.contains('\r') {
        return None;
    }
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
    let win_tail = tail.replace('/', "\\");
    if win_tail.is_empty() {
        Some(format!("{}:\\", drive.to_ascii_uppercase()))
    } else {
        Some(format!("{}:{}", drive.to_ascii_uppercase(), win_tail))
    }
}

/// The drive path Windows opens for a UNC path into a distro's drive mount; `None` on non-win32 or other paths.
pub fn wsl_unc_drive_fs_path(path: &str, platform: &str) -> Option<String> {
    if platform != "win32" {
        return None;
    }
    let info = parse_wsl_unc_path(path)?;
    to_windows_wsl_drive_path(&info.linux_path)
}

/// Remap `realpath(drive)` back to the caller's UNC spelling (`\\wsl.localhost\<d>\mnt\<letter>\...`).
/// Preserves off-drive junctions unchanged so allow-list authorization judges them as-is (BUG-010).
pub fn remap_drive_realpath_to_unc(original_unc_path: &str, resolved_drive_path: &str) -> String {
    let Some(prefix) = extract_wsl_unc_prefix(original_unc_path) else {
        return resolved_drive_path.to_string();
    };
    let Some((drive_letter, tail)) = parse_windows_drive_path(resolved_drive_path) else {
        return resolved_drive_path.to_string();
    };
    let normalized_prefix = prefix.replace('/', "\\");
    let normalized_tail = if tail.is_empty() {
        String::new()
    } else {
        format!("\\{}", tail.replace('/', "\\"))
    };
    format!(
        "{}\\mnt\\{}{}",
        normalized_prefix,
        drive_letter.to_ascii_lowercase(),
        normalized_tail
    )
}

fn extract_wsl_unc_prefix(path: &str) -> Option<&str> {
    let bytes = path.as_bytes();
    if bytes.len() < 7 || !is_path_sep(bytes[0]) || !is_path_sep(bytes[1]) {
        return None;
    }
    let rest = &path[2..];
    let host_end = rest.find(['/', '\\'])?;
    let host = &rest[..host_end];
    if !host.eq_ignore_ascii_case("wsl.localhost") && !host.eq_ignore_ascii_case("wsl$") {
        return None;
    }
    let after_host = &rest[host_end + 1..];
    if after_host.is_empty() {
        return None;
    }
    let distro_len = after_host.find(['/', '\\']).unwrap_or(after_host.len());
    if distro_len == 0 {
        return None;
    }
    let total_len = 2 + host_end + 1 + distro_len;
    Some(&path[..total_len])
}

fn parse_windows_drive_path(path: &str) -> Option<(char, &str)> {
    let mut chars = path.chars();
    let letter = chars.next()?;
    if !letter.is_ascii_alphabetic() {
        return None;
    }
    if chars.next()? != ':' {
        return None;
    }
    let rest = chars.as_str();
    if rest.is_empty() {
        return Some((letter, ""));
    }
    if rest.starts_with('/') || rest.starts_with('\\') {
        return Some((letter, &rest[1..]));
    }
    None
}

pub fn to_windows_wsl_unc_path(linux_path: &str, distro: &str) -> String {
    if linux_path == "/" {
        format!("\\\\wsl.localhost\\{distro}\\")
    } else {
        format!(
            "\\\\wsl.localhost\\{}{}",
            distro,
            linux_path.replace('/', "\\")
        )
    }
}

/// Collapse POSIX `.` and `..` segments cleanly so traversal cannot escape `/`.
fn collapse_posix_dot_segments(absolute_posix_path: &str) -> String {
    let mut segments: Vec<&str> = Vec::new();
    for segment in absolute_posix_path.split('/') {
        if segment.is_empty() || segment == "." {
            continue;
        }
        if segment == ".." {
            segments.pop();
            continue;
        }
        segments.push(segment);
    }
    format!("/{}", segments.join("/"))
}

/// Resolve an absolute POSIX base within a repo's WSL distro.
/// Preserves ambiguous multi-slash (`//...`) or non-POSIX paths unchanged.
pub fn resolve_wsl_repo_worktree_base_path(repo_path: &str, base_path: &str) -> String {
    let Some(repo_wsl) = parse_wsl_unc_path(repo_path) else {
        return base_path.to_string();
    };
    if !base_path.starts_with('/') || base_path.starts_with("//") {
        return base_path.to_string();
    }
    let collapsed = collapse_posix_dot_segments(base_path);
    to_windows_wsl_unc_path(&collapsed, &repo_wsl.distro)
}

/// Fold share aliases, distro, and lowercase `/mnt/<drive>` tails; ordinary Linux paths stay case-sensitive.
pub fn fold_wsl_unc_path_case_insensitive_parts(path: &str) -> Option<String> {
    let parsed = parse_wsl_unc_path(path)?;
    let is_drvfs = is_case_insensitive_drvfs_prefix(&parsed.linux_path);
    let linux_path = if is_drvfs {
        parsed.linux_path.to_lowercase()
    } else {
        parsed.linux_path
    };
    let tail = if linux_path == "/" { "" } else { &linux_path };
    Some(format!(
        "//wsl.localhost/{}{}",
        parsed.distro.to_lowercase(),
        tail
    ))
}

fn is_case_insensitive_drvfs_prefix(linux_path: &str) -> bool {
    let Some(rest) = linux_path.strip_prefix("/mnt/") else {
        return false;
    };
    let mut chars = rest.chars();
    let Some(drive) = chars.next() else {
        return false;
    };
    if !drive.is_ascii_alphabetic() {
        return false;
    }
    matches!(chars.next(), None | Some('/'))
}

/// Queue dead-share subdirectories by host (`wsl:<distro>` or `unc:<server>`).
pub fn unc_route_key(cwd: &str) -> Option<String> {
    if !cwd.starts_with("\\\\") {
        return None;
    }
    if let Some(wsl) = parse_wsl_unc_path(cwd) {
        return Some(format!("wsl:{}", js_trim(&wsl.distro).to_lowercase()));
    }
    let rest = &cwd[2..];
    let server = rest.split(['/', '\\']).next().unwrap_or("");
    Some(format!("unc:{}", server.to_lowercase()))
}

/// Decode `/proc/mounts` octal escapes (e.g. `\040` -> space, `\134` -> backslash).
fn decode_mount_field(field: &str) -> String {
    let bytes = field.as_bytes();
    let mut out = String::with_capacity(field.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'\\'
            && i + 3 < bytes.len()
            && (b'0'..=b'7').contains(&bytes[i + 1])
            && (b'0'..=b'7').contains(&bytes[i + 2])
            && (b'0'..=b'7').contains(&bytes[i + 3])
        {
            let value =
                ((bytes[i + 1] - b'0') << 6) | ((bytes[i + 2] - b'0') << 3) | (bytes[i + 3] - b'0');
            out.push(value as char);
            i += 4;
        } else {
            let ch = field[i..].chars().next().unwrap();
            out.push(ch);
            i += ch.len_utf8();
        }
    }
    out
}

/// Parse Windows drive mount points (`drvfs`, `9p`, `virtiofs`) from `/proc/mounts`.
pub fn parse_windows_drive_mount_points(proc_mounts: &str) -> Vec<String> {
    let mut mounts = Vec::new();
    for raw_line in proc_mounts.split('\n') {
        if mounts.len() >= MAX_MOUNT_POINTS {
            break;
        }
        let trimmed = js_trim(raw_line);
        if trimmed.is_empty() {
            continue;
        }
        let mut fields = trimmed.split(is_js_whitespace).filter(|s| !s.is_empty());
        let _device = fields.next();
        let Some(mount_point) = fields.next() else {
            continue;
        };
        let Some(fs_type) = fields.next() else {
            continue;
        };
        if !matches!(fs_type, "drvfs" | "9p" | "virtiofs") {
            continue;
        }
        let decoded = decode_mount_field(mount_point);
        let stripped = decoded.trim_end_matches('/');
        if !stripped.is_empty() {
            mounts.push(stripped.to_string());
        }
    }
    mounts
}

pub fn is_under_windows_drive_mount(dir: &str, mounts: &[String]) -> bool {
    mounts.iter().any(|mount| {
        dir == mount
            || (dir.starts_with(mount.as_str())
                && dir.as_bytes().get(mount.len()) == Some(&b'/'))
    })
}

pub fn without_windows_drive_mount_dirs(path_value: &str, mounts: &[String]) -> String {
    if mounts.is_empty() {
        return path_value.to_string();
    }
    path_value
        .split(':')
        .filter(|dir| !is_under_windows_drive_mount(dir.trim_end_matches('/'), mounts))
        .collect::<Vec<_>>()
        .join(":")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_wsl_unc_and_drive_paths() {
        let unc = r"\\wsl.localhost\Ubuntu\mnt\c\src\app";
        assert_eq!(
            parse_wsl_unc_path(unc),
            Some(WslUncPathInfo {
                distro: "Ubuntu".into(),
                linux_path: "/mnt/c/src/app".into()
            })
        );
        assert_eq!(
            wsl_unc_drive_fs_path(unc, "win32").as_deref(),
            Some(r"C:\src\app")
        );
        assert_eq!(wsl_unc_drive_fs_path(unc, "linux"), None);
        assert_eq!(
            wsl_unc_drive_fs_path(r"\\wsl.localhost\Ubuntu\mnt\c", "win32").as_deref(),
            Some("C:\\")
        );
        assert_eq!(
            to_windows_wsl_drive_path("/mnt/c/bad\nline"),
            None
        );
    }

    #[test]
    fn remaps_drive_realpath_preserving_off_drive_junctions() {
        let unc = r"\\wsl.localhost\Ubuntu\mnt\c\src\app";
        assert_eq!(
            remap_drive_realpath_to_unc(unc, r"D:\real"),
            r"\\wsl.localhost\Ubuntu\mnt\d\real"
        );
        assert_eq!(
            remap_drive_realpath_to_unc(unc, r"\\server\share\app"),
            r"\\server\share\app"
        );
        assert!(is_wsl_share_path(r"\\?\UNC\wsl.localhost\Ubuntu\home\me"));
    }

    #[test]
    fn collapses_dot_segments_without_root_escape() {
        let repo = r"\\wsl.localhost\Ubuntu\home\dev\repo";
        assert_eq!(
            resolve_wsl_repo_worktree_base_path(repo, "/home/dev/../../etc/work"),
            r"\\wsl.localhost\Ubuntu\etc\work"
        );
        // Ambiguous multi-slash path passes through unchanged.
        assert_eq!(
            resolve_wsl_repo_worktree_base_path(repo, "//server/share"),
            "//server/share"
        );
    }

    #[test]
    fn parses_proc_mounts_with_octal_escapes_and_filters_path() {
        let mounts_txt = "\
/dev/sdb / ext4 rw 0 0\n\
C:\\134 /mnt/c drvfs rw 0 0\n\
drvfs /mnt/my\\040drive 9p rw 0 0\n\
rootfs / virtiofs rw 0 0\n";
        let mounts = parse_windows_drive_mount_points(mounts_txt);
        assert_eq!(mounts, vec!["/mnt/c", "/mnt/my drive"]);
        assert_eq!(
            without_windows_drive_mount_dirs(
                "/usr/bin:/mnt/c/Windows/System32:/mnt/my drive/bin:/home/dev/.local/bin",
                &mounts
            ),
            "/usr/bin:/home/dev/.local/bin"
        );
    }
}
