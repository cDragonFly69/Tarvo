use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::{
    fs,
    io::{self, ErrorKind},
    path::{Path, PathBuf},
    time::{SystemTime, UNIX_EPOCH},
};

pub const DIFF_STAMP_RACY_WRITE_MARGIN_MS: f64 = 2_000.0;
const MISSING: &str = "-";

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct WorktreeDiffStamp {
    pub value: String,
    pub newest_timestamp_ms: Option<f64>,
    pub captured_at_ms: f64,
}

#[derive(Debug, Clone)]
struct StampComponent {
    text: String,
    timestamp_ms: Option<f64>,
}

impl StampComponent {
    fn absent() -> Self {
        Self {
            text: MISSING.to_string(),
            timestamp_ms: None,
        }
    }
}

pub fn parse_gitdir_marker_payload(content: &str) -> Option<&str> {
    let first_line = content.split('\n').next()?;
    let prefix = first_line.get(..7)?;
    if !prefix.eq_ignore_ascii_case("gitdir:") {
        return None;
    }
    let payload = &first_line[7..];
    let trimmed = payload.trim_matches(|c| matches!(c, ' ' | '\t' | '\x0b' | '\x0c' | '\r'));
    if trimmed.is_empty() {
        None
    } else {
        Some(trimmed)
    }
}

pub fn resolve_git_dir(host_worktree_path: &Path) -> PathBuf {
    let dot_git = host_worktree_path.join(".git");
    if let Ok(content) = fs::read_to_string(&dot_git)
        && let Some(git_dir) = parse_gitdir_marker_payload(&content)
    {
        let candidate = Path::new(git_dir);
        return if candidate.is_absolute() {
            candidate.to_path_buf()
        } else {
            host_worktree_path.join(candidate)
        };
    }
    dot_git
}

pub fn resolve_git_common_dir(git_dir: &Path) -> io::Result<PathBuf> {
    match fs::read_to_string(git_dir.join("commondir")) {
        Ok(content) => {
            let trimmed = content.trim();
            if trimmed.is_empty() {
                Ok(git_dir.to_path_buf())
            } else {
                Ok(git_dir.join(trimmed))
            }
        }
        Err(err) if is_missing_entry_error(&err) => Ok(git_dir.to_path_buf()),
        Err(err) => Err(err),
    }
}

pub fn read_host_files_stamp(file_paths: &[String]) -> Option<WorktreeDiffStamp> {
    let captured_at_ms = now_ms();
    let mut texts = Vec::with_capacity(file_paths.len());
    let mut newest: Option<f64> = None;

    for file_path in file_paths {
        let component = read_working_tree_component(Path::new(file_path)).ok()?;
        newest = max_opt_f64(newest, component.timestamp_ms);
        texts.push(component.text);
    }

    let mut array = Vec::with_capacity(1 + texts.len());
    array.push(serde_json::to_value(file_paths).ok()?);
    for text in texts {
        array.push(Value::String(text));
    }

    Some(WorktreeDiffStamp {
        value: serde_json::to_string(&array).ok()?,
        newest_timestamp_ms: newest,
        captured_at_ms,
    })
}

pub fn read_worktree_diff_stamp(
    worktree_path: &str,
    host_worktree_path: &str,
    read_identity: &Value,
    working_tree_paths: &[String],
    host_file_paths: &[String],
) -> Option<WorktreeDiffStamp> {
    let captured_at_ms = now_ms();
    let host_root = Path::new(host_worktree_path);
    let git_dir = resolve_git_dir(host_root);
    let head = read_head_component(&git_dir).ok()??;
    // Staging may replace blob IDs at the same index size and mtime; include inode and ctime.
    let index = read_file_identity_stamp_component(&git_dir.join("index")).ok()?;
    let gitmodules = read_file_stamp_component(&host_root.join(".gitmodules")).ok()?;

    let mut components = Vec::with_capacity(3 + working_tree_paths.len().max(1) + host_file_paths.len());
    components.push(head);
    components.push(index);
    components.push(gitmodules);

    if working_tree_paths.is_empty() {
        components.push(StampComponent::absent());
    } else {
        for rel in working_tree_paths {
            components.push(read_working_tree_component(&host_root.join(rel)).ok()?);
        }
    }

    for host_file in host_file_paths {
        components.push(read_working_tree_component(Path::new(host_file)).ok()?);
    }

    let mut newest: Option<f64> = None;
    let mut array = Vec::with_capacity(2 + components.len());
    array.push(Value::String(worktree_path.to_string()));
    array.push(read_identity.clone());
    for component in components {
        newest = max_opt_f64(newest, component.timestamp_ms);
        array.push(Value::String(component.text));
    }

    Some(WorktreeDiffStamp {
        value: serde_json::to_string(&array).ok()?,
        newest_timestamp_ms: newest,
        captured_at_ms,
    })
}

fn read_head_component(git_dir: &Path) -> io::Result<Option<StampComponent>> {
    let Some(head) = read_trimmed_file(&git_dir.join("HEAD"))? else {
        return Ok(None);
    };
    let common_dir = resolve_git_common_dir(git_dir)?;
    let ref_name = parse_symbolic_ref(&head);

    let Some(ref_name) = ref_name.filter(|name| is_safe_ref_name(name)) else {
        return Ok(Some(StampComponent {
            text: head,
            timestamp_ms: None,
        }));
    };

    let per_worktree_tip = read_trimmed_file(&git_dir.join(ref_name))?;
    let shared_tip = if common_dir == git_dir {
        None
    } else {
        read_trimmed_file(&common_dir.join(ref_name))?
    };

    if let Some(loose_tip) = per_worktree_tip.as_ref().or(shared_tip.as_ref()) {
        let scope = if per_worktree_tip.is_some() {
            "worktree"
        } else {
            "common"
        };
        let text = serde_json::to_string(&[head.as_str(), "loose", scope, loose_tip.as_str()])
            .map_err(io::Error::other)?;
        return Ok(Some(StampComponent {
            text,
            timestamp_ms: None,
        }));
    }

    let packed_refs = read_file_stamp_component(&common_dir.join("packed-refs"))?;
    let reftable = read_file_stamp_component(&common_dir.join("reftable"))?;
    let text = serde_json::to_string(&[
        head.as_str(),
        "packed",
        packed_refs.text.as_str(),
        reftable.text.as_str(),
    ])
    .map_err(io::Error::other)?;

    Ok(Some(StampComponent {
        text,
        timestamp_ms: max_opt_f64(packed_refs.timestamp_ms, reftable.timestamp_ms),
    }))
}

fn parse_symbolic_ref(head: &str) -> Option<&str> {
    let rest = head.strip_prefix("ref:")?;
    let trimmed = rest.trim();
    if trimmed.is_empty() {
        None
    } else {
        Some(trimmed)
    }
}

fn is_safe_ref_name(ref_name: &str) -> bool {
    if Path::new(ref_name).is_absolute() {
        return false;
    }
    let segments: Vec<&str> = ref_name.split(['/', '\\']).collect();
    segments.first() == Some(&"refs")
        && segments.len() > 1
        && segments
            .iter()
            .all(|seg| !seg.is_empty() && *seg != "." && *seg != "..")
}

fn read_trimmed_file(path: &Path) -> io::Result<Option<String>> {
    match fs::read_to_string(path) {
        Ok(content) => {
            let trimmed = content.trim();
            if trimmed.is_empty() {
                Ok(None)
            } else {
                Ok(Some(trimmed.to_string()))
            }
        }
        Err(err) if is_missing_entry_error(&err) => Ok(None),
        Err(err) => Err(err),
    }
}

fn read_file_stamp_component(path: &Path) -> io::Result<StampComponent> {
    match fs::metadata(path) {
        Ok(meta) => {
            let mtime_ms = metadata_mtime_ms(&meta)?;
            Ok(StampComponent {
                text: format!("{}:{}", format_js_number(mtime_ms), meta.len()),
                timestamp_ms: Some(mtime_ms),
            })
        }
        Err(err) if is_missing_entry_error(&err) => Ok(StampComponent::absent()),
        Err(err) => Err(err),
    }
}

fn read_working_tree_component(path: &Path) -> io::Result<StampComponent> {
    match fs::metadata(path) {
        Ok(meta) => {
            let mtime_ms = metadata_mtime_ms(&meta)?;
            let ctime_ms = metadata_ctime_ms(&meta, mtime_ms);
            let inode = metadata_inode_text(&meta);
            Ok(StampComponent {
                text: format!(
                    "{}:{}:{}:{}",
                    format_js_number(mtime_ms),
                    format_js_number(ctime_ms),
                    meta.len(),
                    inode
                ),
                timestamp_ms: Some(mtime_ms.max(ctime_ms)),
            })
        }
        Err(err) if is_missing_entry_error(&err) => Ok(StampComponent::absent()),
        Err(err) => Err(err),
    }
}

fn metadata_mtime_ms(meta: &fs::Metadata) -> io::Result<f64> {
    #[cfg(unix)]
    {
        use std::os::unix::fs::MetadataExt;
        Ok(meta.mtime() as f64 * 1000.0 + (meta.mtime_nsec() as f64 / 1_000_000.0))
    }
    #[cfg(not(unix))]
    {
        system_time_to_ms(meta.modified()?)
    }
}

fn metadata_ctime_ms(meta: &fs::Metadata, _fallback_mtime_ms: f64) -> f64 {
    #[cfg(unix)]
    {
        use std::os::unix::fs::MetadataExt;
        meta.ctime() as f64 * 1000.0 + (meta.ctime_nsec() as f64 / 1_000_000.0)
    }
    #[cfg(not(unix))]
    {
        meta.created()
            .ok()
            .and_then(|t| system_time_to_ms(t).ok())
            .unwrap_or(_fallback_mtime_ms)
    }
}

fn metadata_inode_text(meta: &fs::Metadata) -> String {
    #[cfg(unix)]
    {
        use std::os::unix::fs::MetadataExt;
        let ino = meta.ino();
        if ino == 0 {
            MISSING.to_string()
        } else {
            ino.to_string()
        }
    }
    #[cfg(not(unix))]
    {
        let _ = meta;
        MISSING.to_string()
    }
}

#[cfg(not(unix))]
fn system_time_to_ms(time: SystemTime) -> io::Result<f64> {
    let duration = time
        .duration_since(UNIX_EPOCH)
        .map_err(io::Error::other)?;
    Ok(duration.as_secs_f64() * 1000.0)
}

fn now_ms() -> f64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs_f64() * 1000.0)
        .unwrap_or(0.0)
}

fn max_opt_f64(a: Option<f64>, b: Option<f64>) -> Option<f64> {
    match (a, b) {
        (Some(x), Some(y)) => Some(x.max(y)),
        (Some(x), None) => Some(x),
        (None, Some(y)) => Some(y),
        (None, None) => None,
    }
}

fn format_js_number(val: f64) -> String {
    if val.fract() == 0.0 && val.abs() < 9_007_199_254_740_991.0 {
        format!("{}", val as i64)
    } else {
        format!("{val}")
    }
}

fn is_missing_entry_error(err: &io::Error) -> bool {
    if matches!(err.kind(), ErrorKind::NotFound | ErrorKind::NotADirectory) {
        return true;
    }
    #[cfg(unix)]
    if err.raw_os_error() == Some(20) {
        return true;
    }
    false
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs::File;
    use tempfile::tempdir;

    #[test]
    fn stamps_host_files_and_worktree_head_and_index() {
        let dir = tempdir().unwrap();
        let file = dir.path().join("sample.txt");
        File::create(&file).unwrap();

        let stamp = read_host_files_stamp(&[file.to_string_lossy().to_string()]).unwrap();
        assert!(stamp.newest_timestamp_ms.is_some());
        assert!(stamp.value.contains("sample.txt"));

        let git_dir = dir.path().join(".git");
        fs::create_dir_all(git_dir.join("refs/heads")).unwrap();
        fs::write(git_dir.join("HEAD"), "ref: refs/heads/main\n").unwrap();
        fs::write(git_dir.join("refs/heads/main"), "deadbeef\n").unwrap();
        fs::write(git_dir.join("index"), b"DIRC").unwrap();

        let wt_stamp = read_worktree_diff_stamp(
            dir.path().to_str().unwrap(),
            dir.path().to_str().unwrap(),
            &Value::String("sample.txt".to_string()),
            &["sample.txt".to_string()],
            &[],
        )
        .unwrap();
        assert!(wt_stamp.value.contains("deadbeef"));
        assert!(wt_stamp.newest_timestamp_ms.is_some());
    }
}
