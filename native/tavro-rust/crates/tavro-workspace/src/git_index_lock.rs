use crate::git_stamp::resolve_git_dir;
use serde::{Deserialize, Serialize};
use std::{
    collections::VecDeque,
    fs,
    path::Path,
    thread,
    time::{Duration, Instant},
};

pub const DEFAULT_INDEX_LOCK_POLL_MS: u64 = 50;
pub const DEFAULT_INDEX_LOCK_MAX_WAIT_MS: u64 = 1_000;
const STALE_LOCK_CAPACITY: usize = 64;

#[derive(Debug, Default)]
pub struct StaleIndexLockCache {
    entries: VecDeque<(String, String)>,
}

impl StaleIndexLockCache {
    pub fn get(&self, lock_path: &str) -> Option<&str> {
        self.entries
            .iter()
            .rev()
            .find(|(k, _)| k == lock_path)
            .map(|(_, v)| v.as_str())
    }

    pub fn set(&mut self, lock_path: String, identity: String) {
        self.delete(&lock_path);
        if self.entries.len() >= STALE_LOCK_CAPACITY {
            self.entries.pop_front();
        }
        self.entries.push_back((lock_path, identity));
    }

    pub fn delete(&mut self, lock_path: &str) {
        self.entries.retain(|(k, _)| k != lock_path);
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct IndexLockWaitResult {
    pub released: bool,
    pub stale_skipped: bool,
    pub timed_out: bool,
}

pub fn wait_for_index_lock_release(
    host_worktree_path: &Path,
    poll_ms: Option<u64>,
    max_wait_ms: Option<u64>,
    stale_cache: &mut StaleIndexLockCache,
) -> IndexLockWaitResult {
    let git_dir = resolve_git_dir(host_worktree_path);
    let lock_path = git_dir.join("index.lock");
    let lock_key = lock_path.to_string_lossy().to_string();

    if !lock_path.exists() {
        stale_cache.delete(&lock_key);
        return IndexLockWaitResult {
            released: true,
            stale_skipped: false,
            timed_out: false,
        };
    }

    let identity = read_lock_identity(&lock_path);
    if let Some(ref id) = identity
        && stale_cache.get(&lock_key) == Some(id.as_str())
    {
        return IndexLockWaitResult {
            released: false,
            stale_skipped: true,
            timed_out: false,
        };
    }

    let poll = Duration::from_millis(poll_ms.unwrap_or(DEFAULT_INDEX_LOCK_POLL_MS).max(1));
    let max_wait = Duration::from_millis(max_wait_ms.unwrap_or(DEFAULT_INDEX_LOCK_MAX_WAIT_MS));
    let deadline = Instant::now() + max_wait;

    while Instant::now() < deadline {
        thread::sleep(poll);
        if !lock_path.exists() {
            return IndexLockWaitResult {
                released: true,
                stale_skipped: false,
                timed_out: false,
            };
        }
    }

    if let Some(id) = identity
        && read_lock_identity(&lock_path).as_deref() == Some(id.as_str())
    {
        stale_cache.set(lock_key, id);
    }

    IndexLockWaitResult {
        released: false,
        stale_skipped: false,
        timed_out: true,
    }
}

fn read_lock_identity(lock_path: &Path) -> Option<String> {
    let meta = fs::metadata(lock_path).ok()?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::MetadataExt;
        let mtime_ms = meta.mtime() as f64 * 1000.0 + (meta.mtime_nsec() as f64 / 1_000_000.0);
        Some(format!("{mtime_ms}:{}", meta.ino()))
    }
    #[cfg(not(unix))]
    {
        let modified = meta.modified().ok()?;
        let ms = modified
            .duration_since(std::time::UNIX_EPOCH)
            .ok()?
            .as_secs_f64()
            * 1000.0;
        Some(format!("{ms}:0"))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::tempdir;

    #[test]
    fn marks_persisting_lock_as_stale_after_timeout() {
        let dir = tempdir().unwrap();
        let git_dir = dir.path().join(".git");
        fs::create_dir_all(&git_dir).unwrap();
        fs::write(git_dir.join("index.lock"), b"").unwrap();

        let mut cache = StaleIndexLockCache::default();
        let first = wait_for_index_lock_release(dir.path(), Some(5), Some(15), &mut cache);
        assert!(first.timed_out);
        assert!(!first.stale_skipped);

        let second = wait_for_index_lock_release(dir.path(), Some(5), Some(15), &mut cache);
        assert!(second.stale_skipped);

        fs::remove_file(git_dir.join("index.lock")).unwrap();
        let third = wait_for_index_lock_release(dir.path(), Some(5), Some(15), &mut cache);
        assert!(third.released);
    }
}
