pub mod list_files_runner;
pub mod local_read;
pub mod markdown_runner;
pub mod path_policy;
pub mod quick_open_ranker;
pub mod search_runner;
pub mod text_search_runner;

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
