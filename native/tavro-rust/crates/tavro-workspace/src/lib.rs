pub mod catalog_ops;
pub mod git_cquoted;
pub mod git_index_lock;
pub mod git_runner;
pub mod git_stamp;
pub mod git_status;
pub mod git_worktree;
pub mod path_policy;
pub mod quick_open_ranker;
pub mod search_runner;
pub mod watcher_ops;

pub use catalog_ops::{
    CatalogRequest, PathPresence, WorktreeRowInput, collapse_worktree_rows,
    find_project_same_realpath, probe_worktree_paths, read_git_marker_signature,
    read_repo_worktree_admin_fingerprint, serve_workspace_catalog_ops,
};
pub use git_runner::serve_workspace_git;
pub use quick_open_ranker::QuickOpenPathRanker;
pub use search_runner::{
    FailureKind, PathSearchSource, WorkspacePathSearchRequest, WorkspacePathSearchResponse,
    execute_workspace_search_paths, serve_workspace_search_paths,
};
pub use watcher_ops::{
    MACOS_FSEVENTS_EXCLUSION_PATH_LIMIT, PreparedWatcherEvent, RawWatcherEvent, RootPathRewriter,
    WatcherRequest, WatcherSubscribeOptions, build_parcel_watcher_ignore_options,
    macos_protected_watch_exclusions, prepare_events_batch, serve_workspace_watcher_ops,
    watcher_directory_identity, with_macos_protected_watch_exclusions,
};
