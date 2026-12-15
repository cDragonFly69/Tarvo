use std::borrow::Cow;
use std::fs::{self, File, Metadata, OpenOptions};
use std::io::Read;
use std::path::{Component, Path, PathBuf};

use rusqlite::{Connection, OpenFlags};
use unicode_normalization::UnicodeNormalization;

use crate::{Result, invalid};

#[derive(Clone, Copy, PartialEq, Eq)]
pub(crate) enum DatabaseAccess {
    ReadOnly,
    ReadWrite,
}

pub(crate) fn open_database(path: &Path, access: DatabaseAccess) -> Result<Connection> {
    let filename = path
        .file_name()
        .ok_or_else(|| invalid("必须显式指定知识数据库文件路径。"))?;
    if filename == ":memory:" || path.as_os_str().is_empty() {
        return Err(invalid("知识数据库必须是显式文件路径。"));
    }
    let parent = path
        .parent()
        .filter(|p| !p.as_os_str().is_empty())
        .unwrap_or_else(|| Path::new("."));
    if access == DatabaseAccess::ReadWrite {
        let mut builder = fs::DirBuilder::new();
        builder.recursive(true);
        #[cfg(unix)]
        {
            use std::os::unix::fs::DirBuilderExt;
            builder.mode(0o700);
        }
        builder.create(parent)?;
    }
    let metadata = fs::symlink_metadata(parent)?;
    if !metadata.is_dir() || metadata.file_type().is_symlink() {
        return Err(invalid("工具数据目录无效。"));
    }
    let path = fs::canonicalize(parent)?.join(filename);
    assert_database_files(&path, access == DatabaseAccess::ReadWrite)?;
    let mode = match access {
        DatabaseAccess::ReadOnly => OpenFlags::SQLITE_OPEN_READ_ONLY,
        DatabaseAccess::ReadWrite => {
            OpenFlags::SQLITE_OPEN_READ_WRITE | OpenFlags::SQLITE_OPEN_CREATE
        }
    };
    let database = Connection::open_with_flags(
        &path,
        mode | OpenFlags::SQLITE_OPEN_NO_MUTEX | OpenFlags::SQLITE_OPEN_NOFOLLOW,
    )?;
    database.execute_batch("PRAGMA foreign_keys=ON; PRAGMA trusted_schema=OFF;")?;
    if access == DatabaseAccess::ReadOnly {
        database.execute_batch("PRAGMA query_only=ON;")?;
    } else {
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            fs::set_permissions(&path, fs::Permissions::from_mode(0o600))?;
        }
        database.execute_batch("PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL;")?;
    }
    Ok(database)
}

pub(crate) fn assert_database_files(path: &Path, optional: bool) -> Result<()> {
    assert_regular_file(path, optional)?;
    for suffix in ["-wal", "-shm", "-journal"] {
        let mut sidecar = path.as_os_str().to_owned();
        sidecar.push(suffix);
        assert_regular_file(Path::new(&sidecar), true)?;
    }
    Ok(())
}

fn assert_regular_file(path: &Path, optional: bool) -> Result<()> {
    let metadata = match fs::symlink_metadata(path) {
        Ok(value) => value,
        Err(error) if optional && error.kind() == std::io::ErrorKind::NotFound => return Ok(()),
        Err(error) => return Err(error.into()),
    };
    if !metadata.is_file() || metadata.file_type().is_symlink() {
        return Err(invalid("数据文件必须是普通文件。"));
    }
    Ok(())
}

pub fn read_tool_file(root: &Path, relative: &str, limit: usize) -> Result<Vec<u8>> {
    let segments: Vec<&str> = relative.split(['/', '\\']).collect();
    if Path::new(relative).is_absolute()
        || has_windows_drive_prefix(relative)
        || segments
            .iter()
            .any(|part| part.is_empty() || *part == "." || *part == ".." || part.contains('\0'))
    {
        return Err(invalid("文件路径超出授权目录。"));
    }
    let boundary = fs::canonicalize(root)?;
    let target = scoped_target(&boundary, &segments)?;
    let canonical = fs::canonicalize(&target)?;
    if !canonical.starts_with(&boundary)
        || normalize_path_for_comparison(&target.to_string_lossy())
            != normalize_path_for_comparison(&canonical.to_string_lossy())
    {
        return Err(invalid("文件路径或生成时间无法核实。"));
    }
    let mut file = open_regular(&canonical)?;
    let before = file.metadata()?;
    let original_identity = same_file::Handle::from_file(file.try_clone()?)?;
    let current_identity = same_file::Handle::from_file(open_regular(&canonical)?)?;
    if original_identity != current_identity || fs::canonicalize(&canonical)? != canonical {
        return Err(invalid("文件路径超出授权目录。"));
    }
    if before.len() > limit as u64 {
        return Err(invalid("文件超过大小上限。"));
    }
    let mut bytes = Vec::with_capacity(before.len() as usize);
    file.by_ref()
        .take(limit as u64 + 1)
        .read_to_end(&mut bytes)?;
    if bytes.len() > limit {
        return Err(invalid("文件超过大小上限。"));
    }
    let after = file.metadata()?;
    let current = fs::symlink_metadata(&target)?;
    if current.file_type().is_symlink()
        || !current.is_file()
        || !same_version(&before, &after)?
        || bytes.len() as u64 != before.len()
    {
        return Err(invalid("读取期间文件发生变化。"));
    }
    let current_target = scoped_target(&boundary, &segments)?;
    let current_identity = same_file::Handle::from_file(open_regular(&current_target)?)?;
    if original_identity != current_identity || fs::canonicalize(&current_target)? != canonical {
        return Err(invalid("读取期间文件发生变化。"));
    }
    Ok(bytes)
}

fn open_regular(path: &Path) -> Result<File> {
    let mut options = OpenOptions::new();
    options.read(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.custom_flags(libc::O_NOFOLLOW | libc::O_NONBLOCK);
    }
    let file = options.open(path)?;
    if !file.metadata()?.is_file() {
        return Err(invalid("数据文件必须是普通文件。"));
    }
    Ok(file)
}

fn same_version(before: &Metadata, after: &Metadata) -> Result<bool> {
    if before.len() != after.len() || before.modified()? != after.modified()? {
        return Ok(false);
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::MetadataExt;
        if before.ctime() != after.ctime() || before.ctime_nsec() != after.ctime_nsec() {
            return Ok(false);
        }
    }
    Ok(true)
}

fn scoped_target(root: &Path, segments: &[&str]) -> Result<PathBuf> {
    let mut target = root.to_owned();
    for (index, segment) in segments.iter().enumerate() {
        let mut components = Path::new(segment).components();
        if !matches!(components.next(), Some(Component::Normal(_))) || components.next().is_some() {
            return Err(invalid("文件路径超出授权目录。"));
        }
        target.push(segment);
        let metadata = fs::symlink_metadata(&target)?;
        if metadata.file_type().is_symlink()
            || (index + 1 < segments.len() && !metadata.is_dir())
            || (index + 1 == segments.len() && !metadata.is_file())
        {
            return Err(invalid(
                "文件路径或生成时间无法核实：授权路径必须由真实目录和普通文件组成。",
            ));
        }
    }
    Ok(target)
}

pub(crate) fn legacy_root(file: &Path, workspace: bool) -> Result<PathBuf> {
    let parent = file
        .parent()
        .filter(|p| !p.as_os_str().is_empty())
        .unwrap_or_else(|| Path::new("."));
    let root = if workspace {
        parent.join("knowledge").join("local")
    } else {
        parent.to_owned()
    };
    let metadata = fs::symlink_metadata(&root)?;
    let expected = if workspace {
        fs::canonicalize(parent)?.join("knowledge").join("local")
    } else {
        fs::canonicalize(parent)?
    };
    if !metadata.is_dir()
        || metadata.file_type().is_symlink()
        || fs::canonicalize(&root)? != expected
    {
        return Err(invalid("旧版知识库目录必须是真实目录。"));
    }
    Ok(root)
}

fn has_windows_drive_prefix(path: &str) -> bool {
    let bytes = path.as_bytes();
    bytes.len() >= 2 && bytes[0].is_ascii_alphabetic() && bytes[1] == b':'
}

fn strip_windows_verbatim_prefix(value: &str) -> Cow<'_, str> {
    if value
        .get(..8)
        .is_some_and(|prefix| prefix.eq_ignore_ascii_case(r"\\?\UNC\"))
    {
        return Cow::Owned(format!(r"\\{}", &value[8..]));
    }
    if let Some(rest) = value.strip_prefix(r"\\?\") {
        return Cow::Borrowed(rest);
    }
    Cow::Borrowed(value)
}

fn is_windows_absolute_path_like(value: &str) -> bool {
    let bytes = value.as_bytes();
    (bytes.len() >= 3
        && bytes[0].is_ascii_alphabetic()
        && bytes[1] == b':'
        && matches!(bytes[2], b'\\' | b'/'))
        || value.starts_with(r"\\")
        || value.starts_with("//")
}

pub(crate) fn normalize_path_for_comparison(raw: &str) -> String {
    let stripped = strip_windows_verbatim_prefix(raw);
    let nfc: String = stripped.nfc().collect();
    let is_windows = is_windows_absolute_path_like(&nfc);
    let replaced = if is_windows && nfc.contains('\\') {
        nfc.replace('\\', "/")
    } else {
        nfc
    };
    let is_unc = is_windows && replaced.starts_with("//");
    let mut collapsed = String::with_capacity(replaced.len());
    let mut prev_slash = false;
    for ch in replaced.chars() {
        if ch == '/' {
            if !prev_slash {
                collapsed.push('/');
                prev_slash = true;
            }
        } else {
            collapsed.push(ch);
            prev_slash = false;
        }
    }
    let mut normalized = if is_unc {
        format!("//{}", collapsed.trim_start_matches('/'))
    } else {
        collapsed
    };
    while normalized.ends_with('/') && normalized.len() > 1 {
        let bytes = normalized.as_bytes();
        if bytes.len() == 3 && bytes[0].is_ascii_alphabetic() && bytes[1] == b':' {
            break;
        }
        normalized.pop();
    }
    if is_unc {
        let lower = normalized.to_ascii_lowercase();
        let rest = lower
            .strip_prefix("//wsl.localhost/")
            .map(|_| &normalized["//wsl.localhost/".len()..])
            .or_else(|| {
                lower
                    .strip_prefix("//wsl$/")
                    .map(|_| &normalized["//wsl$/".len()..])
            });
        if let Some(rest) = rest {
            return match rest.find('/') {
                Some(idx) => format!("//wsl/{}{}", rest[..idx].to_lowercase(), &rest[idx..]),
                None => format!("//wsl/{}", rest.to_lowercase()),
            };
        }
    }
    if is_windows {
        normalized.to_lowercase()
    } else {
        normalized
    }
}

#[cfg(test)]
mod path_normalization_tests {
    use super::{has_windows_drive_prefix, normalize_path_for_comparison};

    #[test]
    fn windows_drive_prefix_detection_covers_absolute_and_drive_relative() {
        assert!(has_windows_drive_prefix(r"C:\notes\card.md"));
        assert!(has_windows_drive_prefix("C:/notes/card.md"));
        assert!(has_windows_drive_prefix("d:card.md"));
        assert!(!has_windows_drive_prefix("notes/card.md"));
        assert!(!has_windows_drive_prefix("1:card.md"));
    }

    #[test]
    fn comparison_normalization_matches_platform_case_and_nfc_rules() {
        // POSIX/macOS stays case-sensitive while normalizing NFC/NFD
        assert_eq!(
            normalize_path_for_comparison("/Users/dev/笔记/cafe\u{0301}.md"),
            normalize_path_for_comparison("/Users/dev/笔记/caf\u{00e9}.md")
        );
        assert_ne!(
            normalize_path_for_comparison("/Users/dev/notes/card.md"),
            normalize_path_for_comparison("/Users/dev/notes/Card.md")
        );
        // Windows drive and verbatim paths fold case and slashes
        assert_eq!(
            normalize_path_for_comparison(r"\\?\C:\Users\Dev\Notes\Card.md"),
            normalize_path_for_comparison("c:/users/dev/notes/card.md")
        );
        // Windows UNC folds case
        assert_eq!(
            normalize_path_for_comparison(r"\\?\UNC\Server\Share\Notes\Card.md"),
            normalize_path_for_comparison(r"\\server\share\notes\card.md")
        );
        // WSL UNC folds distro name only; Linux tail stays case-sensitive
        assert_eq!(
            normalize_path_for_comparison(r"\\wsl.localhost\Ubuntu\home\Dev\Card.md"),
            normalize_path_for_comparison(r"\\wsl$\ubuntu\home\Dev\Card.md")
        );
        assert_ne!(
            normalize_path_for_comparison(r"\\wsl.localhost\Ubuntu\home\Dev\card.md"),
            normalize_path_for_comparison(r"\\wsl.localhost\Ubuntu\home\Dev\Card.md")
        );
        // Mixed-case \\?\Unc\ and WSL verbatim UNC share the same comparison key
        assert_eq!(
            normalize_path_for_comparison(r"\\?\Unc\Server\Share\Notes\"),
            normalize_path_for_comparison(r"//server/share/notes")
        );
        assert_eq!(
            normalize_path_for_comparison(r"\\?\UNC\wsl.localhost\Ubuntu\home\Dev\Card.md"),
            normalize_path_for_comparison(r"\\wsl$\ubuntu\home\Dev\Card.md")
        );
        // Windows drive root retains trailing slash while subdirectories strip it
        assert_eq!(
            normalize_path_for_comparison(r"C:\"),
            normalize_path_for_comparison("c:/")
        );
        assert_eq!(
            normalize_path_for_comparison(r"C:\Users\Dev\"),
            normalize_path_for_comparison("c:/users/dev")
        );
        // POSIX paths preserve literal backslashes inside filenames
        assert_ne!(
            normalize_path_for_comparison(r"/Users/dev/a\b.md"),
            normalize_path_for_comparison("/Users/dev/a/b.md")
        );
    }
}
