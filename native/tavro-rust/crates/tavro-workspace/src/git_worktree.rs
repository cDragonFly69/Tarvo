use crate::git_cquoted::decode_git_cquoted_path;
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct GitWorktreeInfo {
    pub path: String,
    pub head: String,
    pub branch: String,
    pub is_bare: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub is_sparse: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub locked: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub lock_reason: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub prunable: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub prunable_reason: Option<String>,
    pub is_main_worktree: bool,
}

pub fn parse_worktree_list(output: &str, nul_delimited: bool) -> Vec<GitWorktreeInfo> {
    let blocks = if nul_delimited {
        split_nul_worktree_list(output)
    } else {
        split_line_worktree_list(output)
    };

    let mut worktrees = Vec::new();
    for lines in blocks {
        if lines.is_empty() {
            continue;
        }

        let mut path = String::new();
        let mut head = String::new();
        let mut branch = String::new();
        let mut is_bare = false;
        let mut is_sparse = false;
        let mut locked = false;
        let mut lock_reason = String::new();
        let mut prunable = false;
        let mut prunable_reason = String::new();

        for line in lines {
            if let Some(value) = line.strip_prefix("worktree ") {
                path = value.to_string();
            } else if let Some(value) = line.strip_prefix("HEAD ") {
                head = value.to_string();
            } else if let Some(value) = line.strip_prefix("branch ") {
                branch = value.to_string();
            } else if line == "bare" {
                is_bare = true;
            } else if line == "sparse" {
                is_sparse = true;
            } else if line == "locked" || line.starts_with("locked ") {
                locked = true;
                let raw_reason = line["locked".len()..].trim();
                lock_reason = if nul_delimited {
                    raw_reason.to_string()
                } else {
                    decode_git_cquoted_path(raw_reason)
                };
            } else if line == "prunable" || line.starts_with("prunable ") {
                prunable = true;
                let raw_reason = line["prunable".len()..].trim();
                prunable_reason = if nul_delimited {
                    raw_reason.to_string()
                } else {
                    decode_git_cquoted_path(raw_reason)
                };
            }
        }

        if !path.is_empty() {
            worktrees.push(GitWorktreeInfo {
                path,
                head,
                branch,
                is_bare,
                is_sparse: if is_sparse { Some(true) } else { None },
                locked: if locked { Some(true) } else { None },
                lock_reason: if lock_reason.is_empty() {
                    None
                } else {
                    Some(lock_reason)
                },
                prunable: if prunable { Some(true) } else { None },
                prunable_reason: if prunable_reason.is_empty() {
                    None
                } else {
                    Some(prunable_reason)
                },
                is_main_worktree: worktrees.is_empty(),
            });
        }
    }

    worktrees
}

fn split_line_worktree_list(output: &str) -> Vec<Vec<&str>> {
    let trimmed = output.trim();
    if trimmed.is_empty() {
        return Vec::new();
    }
    let mut blocks = Vec::new();
    let mut current = Vec::new();
    for raw_line in trimmed.split('\n') {
        let line = raw_line.strip_suffix('\r').unwrap_or(raw_line);
        if line.trim().is_empty() {
            if !current.is_empty() {
                blocks.push(current);
                current = Vec::new();
            }
        } else {
            current.push(line);
        }
    }
    if !current.is_empty() {
        blocks.push(current);
    }
    blocks
}

fn split_nul_worktree_list(output: &str) -> Vec<Vec<&str>> {
    if !output.contains('\0') {
        return split_line_worktree_list(output);
    }
    let mut blocks = Vec::new();
    let mut current = Vec::new();
    for field in output.split('\0') {
        if !field.is_empty() {
            current.push(field);
        } else if !current.is_empty() {
            blocks.push(current);
            current = Vec::new();
        }
    }
    if !current.is_empty() {
        blocks.push(current);
    }
    blocks
}

#[cfg(test)]
mod tests {
    use super::parse_worktree_list;

    #[test]
    fn parses_nul_and_line_worktree_lists() {
        let nul_output = "worktree /repo/main\0HEAD 1111\0branch refs/heads/main\0\0worktree /repo/wt\0HEAD 2222\0locked reason here\0prunable gitdir file points to non-existent location\0\0";
        let parsed = parse_worktree_list(nul_output, true);
        assert_eq!(parsed.len(), 2);
        assert!(parsed[0].is_main_worktree);
        assert!(!parsed[1].is_main_worktree);
        assert_eq!(parsed[1].locked, Some(true));
        assert_eq!(parsed[1].lock_reason.as_deref(), Some("reason here"));
        assert_eq!(parsed[1].prunable, Some(true));
    }
}
