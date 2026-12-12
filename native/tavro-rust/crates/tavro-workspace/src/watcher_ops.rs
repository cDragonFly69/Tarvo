use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::fs;
use std::io::{self, BufRead, Write};
use std::path::{Path, PathBuf};
use std::thread;
use unicode_normalization::UnicodeNormalization;

pub const MACOS_FSEVENTS_EXCLUSION_PATH_LIMIT: usize = 8;
const DIRECTORY_STAT_CONCURRENCY: usize = 8;

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WatcherSubscribeOptions {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub ignore: Option<Vec<String>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub ignore_paths: Option<Vec<String>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub ignore_globs: Option<Vec<String>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub backend: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub mode: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub include: Option<Vec<String>>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct RawWatcherEvent {
    #[serde(rename = "type")]
    pub event_type: String,
    pub path: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PreparedWatcherEvent {
    #[serde(rename = "type")]
    pub event_type: String,
    pub path: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub is_directory: Option<bool>,
}

#[derive(Debug, Deserialize)]
#[serde(tag = "op", rename_all = "snake_case")]
pub enum WatcherRequest {
    PrepareSubscription {
        #[serde(rename = "subscriptionId")]
        subscription_id: u64,
        #[serde(rename = "requestedRoot")]
        requested_root: String,
        opts: WatcherSubscribeOptions,
        #[serde(default)]
        ignore_dirs: Option<Vec<String>>,
        homes: Option<Vec<String>>,
        platform: Option<String>,
    },
    PrepareEvents {
        #[serde(rename = "subscriptionId")]
        subscription_id: Option<u64>,
        #[serde(rename = "requestedRoot")]
        requested_root: Option<String>,
        #[serde(rename = "canonicalRoot")]
        canonical_root: Option<String>,
        platform: Option<String>,
        events: Vec<RawWatcherEvent>,
        #[serde(rename = "includeDirectoryMetadata", default)]
        include_directory_metadata: bool,
        #[serde(rename = "maxEventsPerBatch")]
        max_events_per_batch: Option<usize>,
    },
    DropSubscription {
        #[serde(rename = "subscriptionId")]
        subscription_id: u64,
    },
    DirectoryIdentity {
        path: String,
    },
}

#[derive(Debug, Serialize)]
#[serde(untagged)]
enum WatcherResponse {
    PreparedSubscription {
        ok: bool,
        #[serde(rename = "watchRoot")]
        watch_root: String,
        opts: WatcherSubscribeOptions,
    },
    PreparedEvents {
        ok: bool,
        overflow: bool,
        events: Vec<PreparedWatcherEvent>,
    },
    Dropped {
        ok: bool,
    },
    DirectoryIdentity {
        ok: bool,
        identity: Option<String>,
    },
    Error {
        ok: bool,
        error: String,
    },
}

#[derive(Debug, Clone)]
struct RootPathParts {
    value: String,
    prefix: String,
    separator: &'static str,
}

#[derive(Debug, Clone)]
pub struct RootPathRewriter {
    requested: RootPathParts,
    canonical: RootPathParts,
    folded_canonical_segments: Vec<String>,
    windows_style: bool,
    case_insensitive: bool,
}

impl RootPathRewriter {
    pub fn new(requested_root: &str, canonical_root: &str, platform: &str) -> Self {
        let windows_style = is_windows_style_root(requested_root, platform);
        let requested = describe_root_path(requested_root, windows_style);
        let canonical = describe_root_path(canonical_root, windows_style);
        let canonical_segments = split_root_segments(canonical_root, windows_style);
        let case_insensitive = platform == "darwin" || platform == "win32";
        let folded_canonical_segments = canonical_segments
            .into_iter()
            .map(|seg| fold_segment(&seg, case_insensitive))
            .collect();
        Self {
            requested,
            canonical,
            folded_canonical_segments,
            windows_style,
            case_insensitive,
        }
    }

    pub fn rewrite(&self, event_path: &str) -> String {
        if self.folded_canonical_segments.is_empty() {
            return event_path.to_string();
        }
        if event_path == self.requested.value || event_path.starts_with(&self.requested.prefix) {
            return event_path.to_string();
        }
        if event_path.starts_with(&self.canonical.prefix) {
            return format!(
                "{}{}",
                self.requested.prefix,
                &event_path[self.canonical.prefix.len()..]
            );
        }
        let candidate_segments = split_root_segments(event_path, self.windows_style);
        if candidate_segments.len() < self.folded_canonical_segments.len() {
            return event_path.to_string();
        }
        let matches = self
            .folded_canonical_segments
            .iter()
            .zip(candidate_segments.iter())
            .all(|(root_seg, cand_seg)| {
                fold_segment(cand_seg, self.case_insensitive) == *root_seg
            });
        if !matches {
            return event_path.to_string();
        }
        let suffix = &candidate_segments[self.folded_canonical_segments.len()..];
        if suffix.is_empty() {
            self.requested.value.clone()
        } else {
            format!(
                "{}{}",
                self.requested.prefix,
                suffix.join(self.requested.separator)
            )
        }
    }
}

pub fn serve_workspace_watcher_ops<R: BufRead, W: Write>(
    reader: R,
    mut writer: W,
) -> io::Result<()> {
    let mut rewriters: HashMap<u64, RootPathRewriter> = HashMap::new();
    for line_result in reader.lines() {
        let line = line_result?;
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }
        let response = match serde_json::from_str::<WatcherRequest>(trimmed) {
            Ok(req) => handle_watcher_request(req, &mut rewriters),
            Err(err) => WatcherResponse::Error {
                ok: false,
                error: format!("invalid watcher request: {err}"),
            },
        };
        serde_json::to_writer(&mut writer, &response)?;
        writer.write_all(b"\n")?;
        writer.flush()?;
    }
    Ok(())
}

fn handle_watcher_request(
    request: WatcherRequest,
    rewriters: &mut HashMap<u64, RootPathRewriter>,
) -> WatcherResponse {
    match request {
        WatcherRequest::PrepareSubscription {
            subscription_id,
            requested_root,
            mut opts,
            ignore_dirs,
            homes,
            platform,
        } => {
            let plat = platform.as_deref().unwrap_or(default_platform());
            let watch_root = resolve_canonical_root(&requested_root, plat);
            if let Some(dirs) = ignore_dirs {
                let built = build_parcel_watcher_ignore_options(&dirs, plat);
                if opts.ignore.is_none() {
                    opts.ignore = built.ignore;
                }
                if opts.ignore_globs.is_none() {
                    opts.ignore_globs = built.ignore_globs;
                }
            }
            let updated_opts = with_macos_protected_watch_exclusions(
                &watch_root,
                opts,
                plat,
                homes.as_deref(),
            );
            rewriters.insert(
                subscription_id,
                RootPathRewriter::new(&requested_root, &watch_root, plat),
            );
            WatcherResponse::PreparedSubscription {
                ok: true,
                watch_root,
                opts: updated_opts,
            }
        }
        WatcherRequest::PrepareEvents {
            subscription_id,
            requested_root,
            canonical_root,
            platform,
            events,
            include_directory_metadata,
            max_events_per_batch,
        } => {
            if let Some(limit) = max_events_per_batch
                && events.len() > limit
            {
                return WatcherResponse::PreparedEvents {
                    ok: true,
                    overflow: true,
                    events: Vec::new(),
                };
            }
            let ad_hoc_rewriter = match (requested_root, canonical_root) {
                (Some(req), Some(can)) => {
                    let plat = platform.as_deref().unwrap_or(default_platform());
                    Some(RootPathRewriter::new(&req, &can, plat))
                }
                _ => None,
            };
            let rewriter = subscription_id
                .and_then(|id| rewriters.get(&id))
                .or(ad_hoc_rewriter.as_ref());
            let prepared = prepare_events_batch(&events, include_directory_metadata, rewriter);
            WatcherResponse::PreparedEvents {
                ok: true,
                overflow: false,
                events: prepared,
            }
        }
        WatcherRequest::DropSubscription { subscription_id } => {
            rewriters.remove(&subscription_id);
            WatcherResponse::Dropped { ok: true }
        }
        WatcherRequest::DirectoryIdentity { path } => WatcherResponse::DirectoryIdentity {
            ok: true,
            identity: watcher_directory_identity(Path::new(&path)),
        },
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

fn resolve_canonical_root(requested_root: &str, platform: &str) -> String {
    match fs::canonicalize(requested_root) {
        Ok(canonical) => {
            let s = canonical.to_string_lossy().into_owned();
            if platform == "win32" && !requested_root.starts_with(r"\\?\") {
                s.strip_prefix(r"\\?\").unwrap_or(&s).to_string()
            } else {
                s
            }
        }
        Err(_) => requested_root.to_string(),
    }
}

fn is_windows_style_root(root_path: &str, platform: &str) -> bool {
    let bytes = root_path.as_bytes();
    (bytes.len() >= 2 && bytes[0].is_ascii_alphabetic() && bytes[1] == b':')
        || root_path.starts_with("\\\\")
        || (platform == "win32" && root_path.starts_with("//"))
}

fn split_root_segments(value: &str, windows_style: bool) -> Vec<String> {
    if windows_style {
        value
            .split(['\\', '/'])
            .filter(|s| !s.is_empty())
            .map(str::to_string)
            .collect()
    } else {
        value
            .split('/')
            .filter(|s| !s.is_empty())
            .map(str::to_string)
            .collect()
    }
}

fn describe_root_path(value: &str, windows_style: bool) -> RootPathParts {
    let separator = if windows_style && !value.contains('/') {
        "\\"
    } else {
        "/"
    };
    let prefix = if value.ends_with(separator) {
        value.to_string()
    } else {
        format!("{value}{separator}")
    };
    RootPathParts {
        value: value.to_string(),
        prefix,
        separator,
    }
}

fn fold_segment(segment: &str, case_insensitive: bool) -> String {
    let nfc: String = segment.nfc().collect();
    if case_insensitive {
        nfc.to_lowercase()
    } else {
        nfc
    }
}

fn escape_regex(value: &str) -> String {
    let mut out = String::with_capacity(value.len());
    for ch in value.chars() {
        if matches!(
            ch,
            '\\' | '^' | '$' | '.' | '*' | '+' | '?' | '(' | ')' | '[' | ']' | '{' | '}' | '|'
        ) {
            out.push('\\');
        }
        out.push(ch);
    }
    out
}

pub fn build_parcel_watcher_ignore_options(
    ignore_dirs: &[String],
    platform: &str,
) -> WatcherSubscribeOptions {
    if ignore_dirs.is_empty() {
        return WatcherSubscribeOptions::default();
    }
    let alts: Vec<String> = ignore_dirs.iter().map(|d| escape_regex(d)).collect();
    let joined = alts.join("|");
    let regex = if platform == "win32" {
        format!(r"^(?:[^\\/]+[\\/])*(?:{joined})(?:[\\/][\s\S]*)?$")
    } else {
        format!(r"^(?:[^/]+/)*(?:{joined})(?:/[\s\S]*)?$")
    };
    if platform != "darwin" {
        return WatcherSubscribeOptions {
            ignore_globs: Some(vec![regex]),
            ..Default::default()
        };
    }
    let daemon_excluded: Vec<String> = ignore_dirs
        .iter()
        .take(MACOS_FSEVENTS_EXCLUSION_PATH_LIMIT)
        .cloned()
        .collect();
    WatcherSubscribeOptions {
        ignore: Some(daemon_excluded),
        ignore_globs: Some(vec![regex]),
        ..Default::default()
    }
}

fn is_strict_ancestor(root: &Path, target: &Path) -> bool {
    match target.strip_prefix(root) {
        Ok(rel) => !rel.as_os_str().is_empty(),
        Err(_) => false,
    }
}

pub fn macos_protected_watch_exclusions(
    watch_root: &str,
    platform: &str,
    homes: Option<&[String]>,
) -> Vec<String> {
    if platform != "darwin" {
        return Vec::new();
    }
    let root_path = Path::new(watch_root);
    let default_homes: Vec<String> = match homes {
        Some(h) => h.to_vec(),
        None => std::env::var("HOME").into_iter().collect(),
    };
    let mut exclusions = Vec::new();
    let mut seen = HashSet::new();

    for home in default_homes {
        let library_candidate = PathBuf::from(&home).join("Library");
        let Ok(library) = fs::canonicalize(&library_candidate) else {
            continue;
        };
        if is_strict_ancestor(root_path, &library) {
            let s = library.to_string_lossy().into_owned();
            if seen.insert(s.clone()) {
                exclusions.push(s);
            }
            continue;
        }
        for sub in ["Containers", "Group Containers"] {
            let store = library.join(sub);
            if is_strict_ancestor(root_path, &store) {
                let s = store.to_string_lossy().into_owned();
                if seen.insert(s.clone()) {
                    exclusions.push(s);
                }
            }
        }
    }
    exclusions
}

pub fn with_macos_protected_watch_exclusions(
    watch_root: &str,
    mut opts: WatcherSubscribeOptions,
    platform: &str,
    homes: Option<&[String]>,
) -> WatcherSubscribeOptions {
    if opts.mode.as_deref() == Some("shallow") {
        return opts;
    }
    let protected_paths = macos_protected_watch_exclusions(watch_root, platform, homes);
    if protected_paths.is_empty() {
        return opts;
    }
    let name_slots = MACOS_FSEVENTS_EXCLUSION_PATH_LIMIT.saturating_sub(protected_paths.len());
    let mut ignore_paths = protected_paths;
    if let Some(existing) = opts.ignore_paths.take() {
        ignore_paths.extend(existing);
    }
    opts.ignore_paths = Some(ignore_paths);
    if let Some(ignore) = opts.ignore.take() {
        opts.ignore = Some(ignore.into_iter().take(name_slots).collect());
    }
    opts
}

pub fn prepare_events_batch(
    events: &[RawWatcherEvent],
    include_directory_metadata: bool,
    rewriter: Option<&RootPathRewriter>,
) -> Vec<PreparedWatcherEvent> {
    if !include_directory_metadata {
        return events
            .iter()
            .map(|ev| PreparedWatcherEvent {
                event_type: ev.event_type.clone(),
                path: rewriter
                    .map(|r| r.rewrite(&ev.path))
                    .unwrap_or_else(|| ev.path.clone()),
                is_directory: None,
            })
            .collect();
    }

    let is_dirs: Vec<Option<bool>> = if events.len() <= 4 {
        events
            .iter()
            .map(|ev| {
                if ev.event_type == "delete" {
                    None
                } else {
                    Some(
                        fs::metadata(&ev.path)
                            .map(|m| m.is_dir())
                            .unwrap_or(false),
                    )
                }
            })
            .collect()
    } else {
        let worker_count = events.len().min(DIRECTORY_STAT_CONCURRENCY);
        let chunk_size = events.len().div_ceil(worker_count);
        let mut out = Vec::with_capacity(events.len());
        thread::scope(|scope| {
            let mut handles = Vec::new();
            for chunk in events.chunks(chunk_size) {
                handles.push(scope.spawn(move || {
                    chunk
                        .iter()
                        .map(|ev| {
                            if ev.event_type == "delete" {
                                None
                            } else {
                                Some(
                                    fs::metadata(&ev.path)
                                        .map(|m| m.is_dir())
                                        .unwrap_or(false),
                                )
                            }
                        })
                        .collect::<Vec<_>>()
                }));
            }
            for handle in handles {
                if let Ok(part) = handle.join() {
                    out.extend(part);
                }
            }
        });
        out
    };

    events
        .iter()
        .zip(is_dirs)
        .map(|(ev, is_directory)| PreparedWatcherEvent {
            event_type: ev.event_type.clone(),
            path: rewriter
                .map(|r| r.rewrite(&ev.path))
                .unwrap_or_else(|| ev.path.clone()),
            is_directory,
        })
        .collect()
}

pub fn watcher_directory_identity(path: &Path) -> Option<String> {
    let meta = fs::metadata(path).ok()?;
    if !meta.is_dir() {
        return None;
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::MetadataExt;
        let ino = meta.ino();
        let dev = meta.dev();
        if ino != 0 {
            return Some(format!("{dev}:{ino}"));
        }
        None
    }
    #[cfg(not(unix))]
    {
        None
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::TempDir;

    #[test]
    fn rewrites_canonical_paths_back_to_requested_spelling() {
        let rewriter = RootPathRewriter::new("/Users/dev/LinkRepo", "/private/tmp/RealRepo", "darwin");
        assert_eq!(
            rewriter.rewrite("/private/tmp/RealRepo/src/main.rs"),
            "/Users/dev/LinkRepo/src/main.rs"
        );
        assert_eq!(
            rewriter.rewrite("/PRIVATE/TMP/realrepo/src/main.rs"),
            "/Users/dev/LinkRepo/src/main.rs"
        );
        assert_eq!(
            rewriter.rewrite("/Users/dev/LinkRepo/already.ts"),
            "/Users/dev/LinkRepo/already.ts"
        );
        assert_eq!(
            rewriter.rewrite("/unrelated/path.ts"),
            "/unrelated/path.ts"
        );
    }

    #[test]
    fn builds_ignore_options_with_macos_limit() {
        let dirs: Vec<String> = (0..10).map(|i| format!("dir{i}")).collect();
        let darwin = build_parcel_watcher_ignore_options(&dirs, "darwin");
        assert_eq!(darwin.ignore.as_ref().map(|v| v.len()), Some(8));
        assert!(darwin.ignore_globs.is_some());

        let linux = build_parcel_watcher_ignore_options(&dirs, "linux");
        assert!(linux.ignore.is_none());
        assert!(linux.ignore_globs.is_some());
    }

    #[test]
    fn prepares_events_batch_with_overflow_and_directory_metadata() {
        let dir = TempDir::new().unwrap();
        let sub = dir.path().join("folder");
        let file = dir.path().join("file.txt");
        fs::create_dir_all(&sub).unwrap();
        fs::write(&file, "hello").unwrap();

        let raw = vec![
            RawWatcherEvent {
                event_type: "create".to_string(),
                path: sub.to_string_lossy().into_owned(),
            },
            RawWatcherEvent {
                event_type: "update".to_string(),
                path: file.to_string_lossy().into_owned(),
            },
            RawWatcherEvent {
                event_type: "delete".to_string(),
                path: dir.path().join("gone.txt").to_string_lossy().into_owned(),
            },
        ];

        let prepared = prepare_events_batch(&raw, true, None);
        assert_eq!(prepared[0].is_directory, Some(true));
        assert_eq!(prepared[1].is_directory, Some(false));
        assert_eq!(prepared[2].is_directory, None);
    }
}
