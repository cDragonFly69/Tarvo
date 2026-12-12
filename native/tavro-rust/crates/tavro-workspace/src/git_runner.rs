use crate::{
    git_index_lock::{StaleIndexLockCache, wait_for_index_lock_release},
    git_stamp::{read_host_files_stamp, read_worktree_diff_stamp},
    git_status::{expand_untracked_directories, parse_porcelain_v1_records, parse_porcelain_v2},
    git_worktree::parse_worktree_list,
};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::{
    collections::BTreeMap,
    io::{self, BufRead, Write},
    path::Path,
};

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkspaceGitEnvelope {
    #[serde(default)]
    pub id: Option<Value>,
    #[serde(flatten)]
    pub op: WorkspaceGitRequest,
}

#[derive(Debug, Deserialize)]
#[serde(tag = "op", rename_all = "snake_case")]
pub enum WorkspaceGitRequest {
    ParsePorcelainV2 {
        output: String,
        #[serde(default)]
        limit: usize,
        #[serde(default, rename = "expandDirs")]
        expand_dirs: Option<BTreeMap<String, Vec<String>>>,
    },
    ParsePorcelainV1 {
        output: String,
    },
    ParseWorktreeList {
        output: String,
        #[serde(default, rename = "nulDelimited")]
        nul_delimited: bool,
    },
    ReadWorktreeDiffStamp {
        #[serde(rename = "worktreePath")]
        worktree_path: String,
        #[serde(rename = "hostWorktreePath")]
        host_worktree_path: String,
        #[serde(rename = "readIdentity")]
        read_identity: Value,
        #[serde(default, rename = "workingTreePaths")]
        working_tree_paths: Vec<String>,
        #[serde(default, rename = "hostFilePaths")]
        host_file_paths: Vec<String>,
    },
    ReadHostFilesStamp {
        #[serde(rename = "filePaths")]
        file_paths: Vec<String>,
    },
    WaitIndexLock {
        #[serde(rename = "hostWorktreePath")]
        host_worktree_path: String,
        #[serde(default, rename = "pollMs")]
        poll_ms: Option<u64>,
        #[serde(default, rename = "maxWaitMs")]
        max_wait_ms: Option<u64>,
    },
}

#[derive(Debug, Serialize)]
struct SuccessResponse<T: Serialize> {
    #[serde(skip_serializing_if = "Option::is_none")]
    id: Option<Value>,
    ok: bool,
    result: T,
}

#[derive(Debug, Serialize)]
struct ErrorResponse {
    #[serde(skip_serializing_if = "Option::is_none")]
    id: Option<Value>,
    ok: bool,
    error: String,
}

pub fn serve_workspace_git<R: BufRead, W: Write>(mut reader: R, mut writer: W) -> io::Result<()> {
    let mut stale_cache = StaleIndexLockCache::default();
    let mut line = String::new();

    loop {
        line.clear();
        let bytes_read = reader.read_line(&mut line)?;
        if bytes_read == 0 {
            break;
        }
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }

        let response_json = match serde_json::from_str::<WorkspaceGitEnvelope>(trimmed) {
            Ok(envelope) => {
                let id = envelope.id;
                match dispatch(envelope.op, &mut stale_cache) {
                    Ok(value) => serde_json::to_string(&SuccessResponse {
                        id,
                        ok: true,
                        result: value,
                    })
                    .unwrap_or_else(|err| {
                        serde_json::to_string(&ErrorResponse {
                            id: None,
                            ok: false,
                            error: err.to_string(),
                        })
                        .expect("error response serializes")
                    }),
                    Err(err) => serde_json::to_string(&ErrorResponse {
                        id,
                        ok: false,
                        error: err,
                    })
                    .expect("error response serializes"),
                }
            }
            Err(err) => serde_json::to_string(&ErrorResponse {
                id: None,
                ok: false,
                error: format!("invalid request: {err}"),
            })
            .expect("error response serializes"),
        };

        writeln!(writer, "{response_json}")?;
        writer.flush()?;
    }

    Ok(())
}

fn dispatch(
    request: WorkspaceGitRequest,
    stale_cache: &mut StaleIndexLockCache,
) -> Result<Value, String> {
    match request {
        WorkspaceGitRequest::ParsePorcelainV2 {
            output,
            limit,
            expand_dirs,
        } => {
            let mut parsed = parse_porcelain_v2(&output, limit);
            if let Some(dirs) = expand_dirs {
                let was_stopped_early = parsed.stopped_early;
                let exceeded = expand_untracked_directories(&mut parsed, &dirs, limit);
                if was_stopped_early && !exceeded {
                    return serde_json::to_value(serde_json::json!({
                        "needsRescan": true,
                        "parsed": parsed
                    }))
                    .map_err(|e| e.to_string());
                }
            }
            serde_json::to_value(serde_json::json!({
                "needsRescan": false,
                "parsed": parsed
            }))
            .map_err(|e| e.to_string())
        }
        WorkspaceGitRequest::ParsePorcelainV1 { output } => {
            serde_json::to_value(parse_porcelain_v1_records(&output)).map_err(|e| e.to_string())
        }
        WorkspaceGitRequest::ParseWorktreeList {
            output,
            nul_delimited,
        } => serde_json::to_value(parse_worktree_list(&output, nul_delimited))
            .map_err(|e| e.to_string()),
        WorkspaceGitRequest::ReadWorktreeDiffStamp {
            worktree_path,
            host_worktree_path,
            read_identity,
            working_tree_paths,
            host_file_paths,
        } => {
            let stamp = read_worktree_diff_stamp(
                &worktree_path,
                &host_worktree_path,
                &read_identity,
                &working_tree_paths,
                &host_file_paths,
            );
            serde_json::to_value(serde_json::json!({ "stamp": stamp })).map_err(|e| e.to_string())
        }
        WorkspaceGitRequest::ReadHostFilesStamp { file_paths } => {
            let stamp = read_host_files_stamp(&file_paths);
            serde_json::to_value(serde_json::json!({ "stamp": stamp })).map_err(|e| e.to_string())
        }
        WorkspaceGitRequest::WaitIndexLock {
            host_worktree_path,
            poll_ms,
            max_wait_ms,
        } => {
            let result = wait_for_index_lock_release(
                Path::new(&host_worktree_path),
                poll_ms,
                max_wait_ms,
                stale_cache,
            );
            serde_json::to_value(result).map_err(|e| e.to_string())
        }
    }
}
