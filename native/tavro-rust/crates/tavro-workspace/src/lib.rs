pub mod catalog_ops;
pub mod file_io;
pub mod file_watch;
pub mod git_cquoted;
pub mod git_index_lock;
pub mod git_pipeline;
pub mod git_runner;
pub mod git_stamp;
pub mod git_status;
pub mod git_worktree;
pub mod list_files_runner;
pub mod local_read;
pub mod markdown_runner;
pub mod path_policy;
pub mod path_safety;
pub mod quick_open_ranker;
pub mod search_runner;
pub mod text_search_runner;
pub mod watcher_ops;

// EOF can precede process exit. Keep the watchdog armed and release the child lock between probes.
fn wait_for_rg(
    mut probe: impl FnMut() -> std::io::Result<Option<std::process::ExitStatus>>,
) -> Option<std::process::ExitStatus> {
    loop {
        match probe() {
            Ok(Some(status)) => return Some(status),
            Ok(None) => std::thread::sleep(std::time::Duration::from_millis(1)),
            Err(error) if error.kind() == std::io::ErrorKind::Interrupted => continue,
            Err(_) => return None,
        }
    }
}

pub use catalog_ops::{
    CatalogRequest, PathPresence, WorktreeRowInput, collapse_worktree_rows,
    find_project_same_realpath, probe_worktree_paths, read_git_marker_signature,
    read_repo_worktree_admin_fingerprint, serve_workspace_catalog_ops,
};
pub use file_watch::{MAX_FILE_WATCH_SUBSCRIPTIONS, serve_workspace_file_watch};
pub use git_pipeline::{collect_git_pipeline, render_git_pipeline_json};
pub use git_runner::serve_workspace_git;
pub use list_files_runner::{
    ListFilesFailureKind, ListFilesSource, WorkspaceListFilesRequest, WorkspaceListFilesResponse,
    execute_workspace_list_files, serve_workspace_list_files,
};
pub use markdown_runner::{
    MarkdownDocumentEntry, MarkdownFailureKind, MarkdownListSource, WorkspaceListMarkdownRequest,
    WorkspaceListMarkdownResponse, execute_workspace_list_markdown, serve_workspace_list_markdown,
};
pub use quick_open_ranker::QuickOpenPathRanker;
pub use search_runner::{
    FailureKind, PathSearchSource, WorkspacePathSearchRequest, WorkspacePathSearchResponse,
    execute_workspace_search_paths, serve_workspace_search_paths,
};
pub use text_search_runner::{
    SearchFileResultEntry, SearchMatchEntry, TextSearchFailureKind, TextSearchSource,
    WorkspaceTextSearchRequest, WorkspaceTextSearchResponse, execute_workspace_search_text,
    serve_workspace_search_text,
};
pub use watcher_ops::{
    MACOS_FSEVENTS_EXCLUSION_PATH_LIMIT, PreparedWatcherEvent, RawWatcherEvent, RootPathRewriter,
    WatcherRequest, WatcherSubscribeOptions, build_parcel_watcher_ignore_options,
    macos_protected_watch_exclusions, prepare_events_batch, serve_workspace_watcher_ops,
    watcher_directory_identity, with_macos_protected_watch_exclusions,
};
