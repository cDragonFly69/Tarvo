use crate::git_cquoted::decode_git_cquoted_path;
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum GitFileStatus {
    Modified,
    Added,
    Deleted,
    Renamed,
    Untracked,
    Copied,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum GitStagingArea {
    Staged,
    Unstaged,
    Untracked,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct GitSubmoduleStatus {
    pub commit_changed: bool,
    pub tracked_changes: bool,
    pub untracked_changes: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct GitStatusEntry {
    pub path: String,
    pub status: GitFileStatus,
    pub area: GitStagingArea,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub old_path: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub submodule: Option<GitSubmoduleStatus>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct UpstreamAheadBehind {
    pub ahead: u64,
    pub behind: u64,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct BranchMetadata {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub head: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub branch: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub upstream_name: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub upstream_ahead_behind: Option<UpstreamAheadBehind>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(tag = "type", rename_all = "lowercase")]
pub enum StatusPorcelainRecord {
    Entry { entry: GitStatusEntry },
    Unmerged { line: String },
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct PorcelainV2ParseResult {
    pub branch: BranchMetadata,
    pub entries: Vec<GitStatusEntry>,
    pub ignored_paths: Vec<String>,
    pub unmerged_lines: Vec<String>,
    pub status_records: Vec<StatusPorcelainRecord>,
    pub status_length: usize,
    pub stopped_early: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct PorcelainV1Record {
    pub xy: String,
    pub path: String,
}

pub fn parse_status_char(ch: char) -> GitFileStatus {
    match ch {
        'M' => GitFileStatus::Modified,
        'A' => GitFileStatus::Added,
        'D' => GitFileStatus::Deleted,
        'R' => GitFileStatus::Renamed,
        'C' => GitFileStatus::Copied,
        _ => GitFileStatus::Modified,
    }
}

pub fn parse_submodule_status(
    submodule_field: Option<&str>,
    status_char: char,
) -> Option<GitSubmoduleStatus> {
    let field = submodule_field?;
    if !field.starts_with('S') {
        return None;
    }
    let bytes = field.as_bytes();
    Some(GitSubmoduleStatus {
        commit_changed: bytes.get(1) == Some(&b'C') || (field == "S..." && status_char == 'M'),
        tracked_changes: bytes.get(2) == Some(&b'M'),
        untracked_changes: bytes.get(3) == Some(&b'U'),
    })
}

pub fn parse_porcelain_v2(input: &str, limit: usize) -> PorcelainV2ParseResult {
    let mut result = PorcelainV2ParseResult::default();
    for raw_line in input.split('\n') {
        let line = raw_line.strip_suffix('\r').unwrap_or(raw_line);
        if line.is_empty() {
            continue;
        }
        parse_porcelain_v2_line(&mut result, line);
        if limit != 0 && result.status_length > limit {
            result.stopped_early = true;
            break;
        }
    }
    result
}

pub fn expand_untracked_directories(
    result: &mut PorcelainV2ParseResult,
    files_by_directory: &BTreeMap<String, Vec<String>>,
    limit: usize,
) -> bool {
    let mut records = Vec::with_capacity(result.status_records.len());
    for record in &result.status_records {
        match record {
            StatusPorcelainRecord::Entry { entry }
                if entry.area == GitStagingArea::Untracked
                    && files_by_directory.contains_key(&entry.path) =>
            {
                if let Some(files) = files_by_directory.get(&entry.path) {
                    for path in files {
                        records.push(StatusPorcelainRecord::Entry {
                            entry: GitStatusEntry {
                                path: path.clone(),
                                status: GitFileStatus::Untracked,
                                area: GitStagingArea::Untracked,
                                old_path: None,
                                submodule: None,
                            },
                        });
                    }
                }
            }
            _ => records.push(record.clone()),
        }
    }

    let exceeded = limit != 0 && records.len() > limit;
    if exceeded {
        records.truncate(limit + 1);
    }

    result.entries.clear();
    for record in &records {
        if let StatusPorcelainRecord::Entry { entry } = record {
            result.entries.push(entry.clone());
        }
    }
    result.status_length = records.len();
    result.status_records = records;
    result.stopped_early = exceeded;
    exceeded
}

pub fn parse_porcelain_v1_records(stdout: &str) -> Vec<PorcelainV1Record> {
    let fields: Vec<&str> = stdout.split('\0').collect();
    let mut records = Vec::new();
    let mut index = 0;

    while index < fields.len() {
        let field = fields[index];
        if field.len() < 4 {
            index += 1;
            continue;
        }
        let xy = &field[..2];
        records.push(PorcelainV1Record {
            xy: xy.to_string(),
            path: field[3..].to_string(),
        });
        if xy.contains('R') || xy.contains('C') {
            index += 2;
        } else {
            index += 1;
        }
    }

    records
}

fn parse_porcelain_v2_line(result: &mut PorcelainV2ParseResult, line: &str) {
    if let Some(oid) = line.strip_prefix("# branch.oid ") {
        result.branch.head = Some(oid.trim().to_string());
        return;
    }
    if let Some(head) = line.strip_prefix("# branch.head ") {
        let branch_head = head.trim();
        result.branch.branch = if !branch_head.is_empty() && branch_head != "(detached)" {
            Some(format!("refs/heads/{branch_head}"))
        } else {
            None
        };
        return;
    }
    if let Some(upstream) = line.strip_prefix("# branch.upstream ") {
        let trimmed = upstream.trim();
        result.branch.upstream_name = if trimmed.is_empty() {
            None
        } else {
            Some(trimmed.to_string())
        };
        return;
    }
    if let Some(ab) = line.strip_prefix("# branch.ab ") {
        if let Some((ahead_str, behind_str)) = ab.trim().split_once(' ')
            && let (Some(ahead_digits), Some(behind_digits)) =
                (ahead_str.strip_prefix('+'), behind_str.strip_prefix('-'))
            && let (Ok(ahead), Ok(behind)) =
                (ahead_digits.parse::<u64>(), behind_digits.parse::<u64>())
        {
            result.branch.upstream_ahead_behind = Some(UpstreamAheadBehind { ahead, behind });
        }
        return;
    }
    if line.starts_with("1 ") || line.starts_with("2 ") {
        parse_changed_entry(result, line);
        return;
    }
    if let Some(raw_path) = line.strip_prefix("? ") {
        push_entry(
            result,
            GitStatusEntry {
                path: decode_git_cquoted_path(raw_path),
                status: GitFileStatus::Untracked,
                area: GitStagingArea::Untracked,
                old_path: None,
                submodule: None,
            },
        );
        return;
    }
    if let Some(raw_path) = line.strip_prefix("! ") {
        result.ignored_paths.push(decode_git_cquoted_path(raw_path));
        return;
    }
    if line.starts_with("u ") {
        result.status_length += 1;
        result.unmerged_lines.push(line.to_string());
        result.status_records.push(StatusPorcelainRecord::Unmerged {
            line: line.to_string(),
        });
    }
}

fn parse_changed_entry(result: &mut PorcelainV2ParseResult, line: &str) {
    let parts: Vec<&str> = line.split(' ').collect();
    let Some(xy) = parts.get(1) else {
        return;
    };
    let mut xy_chars = xy.chars();
    let index_status = xy_chars.next().unwrap_or('.');
    let worktree_status = xy_chars.next().unwrap_or('.');
    let submodule_field = parts.get(2).copied();

    if line.starts_with("2 ") {
        let mut tab_parts = line.split('\t');
        let head_part = tab_parts.next().unwrap_or("");
        let head_tokens: Vec<&str> = head_part.split(' ').collect();
        let path_raw = if head_tokens.len() > 9 {
            head_tokens[9..].join(" ")
        } else {
            String::new()
        };
        let old_path_raw = tab_parts.collect::<Vec<_>>().join("\t");
        let path = decode_git_cquoted_path(&path_raw);
        let old_path = decode_git_cquoted_path(&old_path_raw);

        if index_status != '.' {
            push_entry(
                result,
                GitStatusEntry {
                    path: path.clone(),
                    status: parse_status_char(index_status),
                    area: GitStagingArea::Staged,
                    old_path: Some(old_path.clone()),
                    submodule: parse_submodule_status(submodule_field, index_status),
                },
            );
        }
        if worktree_status != '.' {
            push_entry(
                result,
                GitStatusEntry {
                    path,
                    status: parse_status_char(worktree_status),
                    area: GitStagingArea::Unstaged,
                    old_path: Some(old_path),
                    submodule: parse_submodule_status(submodule_field, worktree_status),
                },
            );
        }
        return;
    }

    let path_raw = if parts.len() > 8 {
        parts[8..].join(" ")
    } else {
        String::new()
    };
    let path = decode_git_cquoted_path(&path_raw);

    if index_status != '.' {
        push_entry(
            result,
            GitStatusEntry {
                path: path.clone(),
                status: parse_status_char(index_status),
                area: GitStagingArea::Staged,
                old_path: None,
                submodule: parse_submodule_status(submodule_field, index_status),
            },
        );
    }
    if worktree_status != '.' {
        push_entry(
            result,
            GitStatusEntry {
                path,
                status: parse_status_char(worktree_status),
                area: GitStagingArea::Unstaged,
                old_path: None,
                submodule: parse_submodule_status(submodule_field, worktree_status),
            },
        );
    }
}

fn push_entry(result: &mut PorcelainV2ParseResult, entry: GitStatusEntry) {
    result.status_length += 1;
    result.entries.push(entry.clone());
    result
        .status_records
        .push(StatusPorcelainRecord::Entry { entry });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_branch_headers_type2_rename_and_unmerged_order() {
        let input = concat!(
            "# branch.oid abcdef\n",
            "# branch.head main\n",
            "# branch.upstream origin/main\n",
            "# branch.ab +2 -1\n",
            "2 R. N... 100644 100644 100644 aaaa bbbb R100 new.ts\told.ts\n",
            "u UU N... 100644 100644 100644 100644 aa bb cc conflict.ts\n",
            "? a/\n"
        );
        let mut parsed = parse_porcelain_v2(input, 0);
        assert_eq!(parsed.branch.head.as_deref(), Some("abcdef"));
        assert_eq!(parsed.branch.branch.as_deref(), Some("refs/heads/main"));
        assert_eq!(parsed.branch.upstream_name.as_deref(), Some("origin/main"));
        assert_eq!(
            parsed.branch.upstream_ahead_behind,
            Some(UpstreamAheadBehind {
                ahead: 2,
                behind: 1
            })
        );
        assert_eq!(parsed.entries.len(), 2);
        assert_eq!(parsed.entries[0].old_path.as_deref(), Some("old.ts"));
        assert_eq!(parsed.unmerged_lines.len(), 1);
        assert_eq!(parsed.status_records.len(), 3);

        let mut expand = BTreeMap::new();
        expand.insert("a/".to_string(), vec!["a/1.ts".to_string(), "a/2.ts".to_string()]);
        let exceeded = expand_untracked_directories(&mut parsed, &expand, 3);
        assert!(exceeded);
        assert_eq!(parsed.status_length, 4);
    }

    #[test]
    fn parses_porcelain_v1_records_consuming_rename_origin() {
        let stdout = "R  new.ts\0old.ts\0 M modified.ts\0\0";
        let records = parse_porcelain_v1_records(stdout);
        assert_eq!(
            records,
            vec![
                PorcelainV1Record {
                    xy: "R ".to_string(),
                    path: "new.ts".to_string()
                },
                PorcelainV1Record {
                    xy: " M".to_string(),
                    path: "modified.ts".to_string()
                }
            ]
        );
    }
}
