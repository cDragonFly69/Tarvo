//! One-shot Git pipeline snapshot for the composer branch popover.
//! Parsing reuses porcelain v2 and C-quoted path decoding. Git itself stays a subprocess.

use crate::{
    git_cquoted::decode_git_cquoted_path,
    git_status::{
        parse_porcelain_v2, GitFileStatus, GitStatusEntry, PorcelainV2ParseResult,
    },
};
use serde::Serialize;
use std::{
    collections::{BTreeMap, BTreeSet},
    fs,
    path::{Path, PathBuf},
    process::Command,
    time::UNIX_EPOCH,
};

const DEFAULT_CHANGE_LIMIT: usize = 8;
const DEFAULT_COMMIT_LIMIT: usize = 12;
const MAX_LIMIT: usize = 40;
const MAX_UNTRACKED_BYTES: u64 = 512 * 1024;
const MAX_LOCAL_ONLY_SHAS: usize = 20_000;

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct GitPipelineChange {
    pub path: String,
    pub file_name: String,
    pub dir_path: String,
    pub status: String,
    pub insertions: u64,
    pub deletions: u64,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct GitPipelineCommit {
    pub sha: String,
    pub short_sha: String,
    pub subject: String,
    pub committed_at_ms: u64,
    pub is_local_only: bool,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct GitPipelineSnapshot {
    pub branch: String,
    pub base_branch: Option<String>,
    pub upstream: Option<String>,
    pub remote_name: Option<String>,
    pub last_fetched_at_ms: Option<u64>,
    pub uncommitted_files: u64,
    pub insertions: u64,
    pub deletions: u64,
    pub unpushed_commits: u64,
    pub behind_commits: u64,
    pub changes: Vec<GitPipelineChange>,
    pub remaining_count: u64,
    pub commits: Vec<GitPipelineCommit>,
    pub local_only_count: u64,
}

#[derive(Debug, Clone, PartialEq, Eq)]
struct RawCommit {
    sha: String,
    subject: String,
    committed_at_ms: u64,
}

fn clamp_pipeline_limit(value: usize, default_limit: usize) -> usize {
    let value = if value == 0 { default_limit } else { value };
    value.clamp(1, MAX_LIMIT)
}

pub fn collect_git_pipeline(
    worktree: &Path,
    change_limit: usize,
    commit_limit: usize,
) -> Result<GitPipelineSnapshot, String> {
    let change_limit = clamp_pipeline_limit(change_limit, DEFAULT_CHANGE_LIMIT);
    let commit_limit = clamp_pipeline_limit(commit_limit, DEFAULT_COMMIT_LIMIT);
    let status = git_text(
        worktree,
        &[
            "-c",
            "core.quotepath=true",
            "status",
            "--porcelain=v2",
            "--branch",
            "--untracked-files=all",
        ],
    )?;
    let porcelain = parse_porcelain_v2(&status, 0);
    let has_head = git_ok(worktree, &["rev-parse", "--verify", "--quiet", "HEAD"]);
    let numstat = if has_head {
        parse_numstat(&git_text(
            worktree,
            &["-c", "core.quotepath=true", "diff", "--numstat", "-M", "HEAD"],
        )?)
    } else {
        BTreeMap::new()
    };
    let mut untracked_lines = BTreeMap::new();
    for entry in &porcelain.entries {
        if entry.status == GitFileStatus::Untracked && !numstat.contains_key(&entry.path) {
            untracked_lines.insert(entry.path.clone(), count_added_lines(worktree, &entry.path));
        }
    }
    let (commits, local_only, local_only_count) =
        read_commits(worktree, porcelain.branch.upstream_name.as_deref(), commit_limit);
    let base_branch = read_base_branch(worktree);
    let last_fetched_at_ms = read_fetch_head_mtime(worktree);
    Ok(assemble_pipeline(
        &porcelain,
        &numstat,
        &untracked_lines,
        commits,
        &local_only,
        local_only_count,
        base_branch,
        last_fetched_at_ms,
        change_limit,
    ))
}

pub fn render_git_pipeline_json(
    worktree: &Path,
    change_limit: usize,
    commit_limit: usize,
) -> (bool, String) {
    match collect_git_pipeline(worktree, change_limit, commit_limit) {
        Ok(snapshot) => (
            true,
            serde_json::json!({ "ok": true, "snapshot": snapshot }).to_string(),
        ),
        Err(error) => (
            false,
            serde_json::json!({ "ok": false, "error": error }).to_string(),
        ),
    }
}

fn assemble_pipeline(
    porcelain: &PorcelainV2ParseResult,
    numstat: &BTreeMap<String, (u64, u64)>,
    untracked_lines: &BTreeMap<String, u64>,
    commits: Vec<RawCommit>,
    local_only: &BTreeSet<String>,
    local_only_count: u64,
    base_branch: Option<String>,
    last_fetched_at_ms: Option<u64>,
    change_limit: usize,
) -> GitPipelineSnapshot {
    let branch = branch_name(porcelain);
    let upstream = porcelain
        .branch
        .upstream_name
        .clone()
        .filter(|value| !value.is_empty());
    let remote_name = upstream.as_deref().and_then(remote_name_from_upstream);
    let (ahead, behind) = porcelain
        .branch
        .upstream_ahead_behind
        .as_ref()
        .map(|counts| (counts.ahead, counts.behind))
        .unwrap_or((0, 0));

    let mut merged: BTreeMap<String, GitPipelineChange> = BTreeMap::new();
    for entry in &porcelain.entries {
        merge_change(&mut merged, entry, numstat, untracked_lines);
    }
    for line in &porcelain.unmerged_lines {
        if let Some(path) = unmerged_path(line) {
            merged.entry(path.clone()).or_insert_with(|| {
                path_change(&path, "M", line_counts(numstat, untracked_lines, &path))
            });
        }
    }

    let mut changes: Vec<GitPipelineChange> = merged.into_values().collect();
    changes.sort_by(|left, right| left.path.cmp(&right.path));
    let insertions = changes.iter().map(|change| change.insertions).sum();
    let deletions = changes.iter().map(|change| change.deletions).sum();
    let uncommitted_files = changes.len() as u64;
    let shown = changes.len().min(change_limit);
    let remaining_count = (changes.len() - shown) as u64;
    changes.truncate(shown);

    let rendered_commits = commits
        .into_iter()
        .map(|commit| GitPipelineCommit {
            is_local_only: local_only.contains(&commit.sha),
            short_sha: short_sha(&commit.sha),
            sha: commit.sha,
            subject: commit.subject,
            committed_at_ms: commit.committed_at_ms,
        })
        .collect();

    GitPipelineSnapshot {
        branch,
        base_branch,
        upstream,
        remote_name,
        last_fetched_at_ms,
        uncommitted_files,
        insertions,
        deletions,
        unpushed_commits: ahead,
        behind_commits: behind,
        changes,
        remaining_count,
        commits: rendered_commits,
        local_only_count,
    }
}

fn parse_numstat(text: &str) -> BTreeMap<String, (u64, u64)> {
    let mut counts = BTreeMap::new();
    for raw_line in text.split('\n') {
        let line = raw_line.strip_suffix('\r').unwrap_or(raw_line);
        if line.is_empty() {
            continue;
        }
        let mut parts = line.split('\t');
        let Some(added) = parts.next() else { continue };
        let Some(removed) = parts.next() else { continue };
        let Some(path_field) = parts.next() else { continue };
        let path = numstat_path(path_field);
        if path.is_empty() {
            continue;
        }
        let insertions = if added == "-" { 0 } else { added.parse().unwrap_or(0) };
        let deletions = if removed == "-" { 0 } else { removed.parse().unwrap_or(0) };
        let entry = counts.entry(path).or_insert((0, 0));
        entry.0 += insertions;
        entry.1 += deletions;
    }
    counts
}

fn merge_change(
    merged: &mut BTreeMap<String, GitPipelineChange>,
    entry: &GitStatusEntry,
    numstat: &BTreeMap<String, (u64, u64)>,
    untracked_lines: &BTreeMap<String, u64>,
) {
    let letter = status_letter(entry.status);
    let counts = line_counts(numstat, untracked_lines, &entry.path);
    merged
        .entry(entry.path.clone())
        .and_modify(|current| {
            if status_rank(letter) > status_rank(&current.status) {
                current.status = letter.to_string();
            }
            if current.insertions == 0 && current.deletions == 0 {
                current.insertions = counts.0;
                current.deletions = counts.1;
            }
        })
        .or_insert_with(|| path_change(&entry.path, letter, counts));
}

fn path_change(path: &str, status: &str, counts: (u64, u64)) -> GitPipelineChange {
    let (dir_path, file_name) = split_path(path);
    GitPipelineChange {
        path: path.to_string(),
        file_name,
        dir_path,
        status: status.to_string(),
        insertions: counts.0,
        deletions: counts.1,
    }
}

fn line_counts(
    numstat: &BTreeMap<String, (u64, u64)>,
    untracked_lines: &BTreeMap<String, u64>,
    path: &str,
) -> (u64, u64) {
    if let Some(counts) = numstat.get(path) {
        return *counts;
    }
    (untracked_lines.get(path).copied().unwrap_or(0), 0)
}

fn status_letter(status: GitFileStatus) -> &'static str {
    match status {
        GitFileStatus::Modified => "M",
        GitFileStatus::Added => "A",
        GitFileStatus::Deleted => "D",
        GitFileStatus::Renamed => "R",
        GitFileStatus::Copied => "A",
        GitFileStatus::Untracked => "?",
    }
}

fn status_rank(status: &str) -> u8 {
    match status {
        "D" => 5,
        "A" => 4,
        "R" => 3,
        "?" => 2,
        _ => 1,
    }
}

fn split_path(path: &str) -> (String, String) {
    match path.rfind('/') {
        Some(index) => (path[..index].to_string(), path[index + 1..].to_string()),
        None => (String::new(), path.to_string()),
    }
}

fn branch_name(porcelain: &PorcelainV2ParseResult) -> String {
    porcelain
        .branch
        .branch
        .as_deref()
        .and_then(|value| value.strip_prefix("refs/heads/"))
        .filter(|value| !value.is_empty())
        .unwrap_or("HEAD")
        .to_string()
}

fn remote_name_from_upstream(upstream: &str) -> Option<String> {
    let (remote, branch) = upstream.split_once('/')?;
    if remote.is_empty() || branch.is_empty() {
        return None;
    }
    Some(remote.to_string())
}

fn unmerged_path(line: &str) -> Option<String> {
    let token = line.split_whitespace().last()?;
    let path = decode_git_cquoted_path(token);
    if path.is_empty() || path.contains(' ') {
        return None;
    }
    Some(path)
}

fn numstat_path(field: &str) -> String {
    let decoded = decode_git_cquoted_path(field.trim());
    rename_destination(&decoded)
}

fn rename_destination(path: &str) -> String {
    let Some(arrow) = path.rfind(" => ") else {
        return path.to_string();
    };
    let mut destination = path[arrow + 4..].trim().to_string();
    if let Some(open) = path[..arrow].rfind('{') {
        let prefix = &path[..open];
        if let Some(close_rel) = destination.find('}') {
            let middle = &destination[..close_rel];
            let suffix = &destination[close_rel + 1..];
            destination = format!("{prefix}{middle}{suffix}");
        }
    }
    destination
}

fn short_sha(sha: &str) -> String {
    sha.chars().take(7).collect()
}

fn read_commits(
    worktree: &Path,
    upstream: Option<&str>,
    commit_limit: usize,
) -> (Vec<RawCommit>, BTreeSet<String>, u64) {
    let limit = commit_limit.to_string();
    let log = git_text_optional(
        worktree,
        &["log", "-n", &limit, "--format=%H%x1f%ct%x1f%s"],
    );
    let commits = log.map(|text| parse_log(&text)).unwrap_or_default();
    let (local_only, local_only_count) = match upstream {
        Some(upstream) if !upstream.is_empty() => {
            let range = format!("{upstream}..HEAD");
            let count = git_text_optional(worktree, &["rev-list", "--count", &range])
                .and_then(|text| text.trim().parse::<u64>().ok())
                .unwrap_or(0);
            let listed = git_text_optional(worktree, &["rev-list", &range])
                .map(|text| parse_sha_set(&text))
                .unwrap_or_default();
            (listed, count)
        }
        _ => {
            let count = git_text_optional(worktree, &["rev-list", "--count", "HEAD"])
                .and_then(|text| text.trim().parse::<u64>().ok())
                .unwrap_or(0);
            let listed = commits.iter().map(|commit| commit.sha.clone()).collect();
            (listed, count)
        }
    };
    (commits, local_only, local_only_count)
}

fn parse_log(text: &str) -> Vec<RawCommit> {
    let mut commits = Vec::new();
    for raw_line in text.split('\n') {
        let line = raw_line.strip_suffix('\r').unwrap_or(raw_line);
        if line.is_empty() {
            continue;
        }
        let mut parts = line.splitn(3, '\u{1f}');
        let Some(sha) = parts.next() else { continue };
        let Some(seconds) = parts.next() else { continue };
        let subject = parts.next().unwrap_or("").to_string();
        let Ok(seconds) = seconds.parse::<u64>() else { continue };
        if sha.len() < 7 {
            continue;
        }
        commits.push(RawCommit {
            sha: sha.to_string(),
            subject,
            committed_at_ms: seconds.saturating_mul(1000),
        });
    }
    commits
}

fn parse_sha_set(text: &str) -> BTreeSet<String> {
    text.lines()
        .map(str::trim)
        .filter(|line| line.len() >= 7)
        .take(MAX_LOCAL_ONLY_SHAS)
        .map(ToString::to_string)
        .collect()
}

fn read_base_branch(worktree: &Path) -> Option<String> {
    for reference in ["refs/remotes/origin/HEAD", "refs/remotes/upstream/HEAD"] {
        if let Some(name) = git_text_optional(worktree, &["symbolic-ref", "--quiet", "--short", reference])
        {
            let trimmed = name.trim();
            if trimmed.is_empty() {
                continue;
            }
            return Some(strip_remote_prefix(trimmed));
        }
    }
    None
}

fn strip_remote_prefix(reference: &str) -> String {
    reference
        .split_once('/')
        .map(|(_, branch)| branch.to_string())
        .filter(|branch| !branch.is_empty())
        .unwrap_or_else(|| reference.to_string())
}

fn read_fetch_head_mtime(worktree: &Path) -> Option<u64> {
    let relative = git_text_optional(worktree, &["rev-parse", "--git-path", "FETCH_HEAD"])?;
    let relative = relative.trim();
    if relative.is_empty() {
        return None;
    }
    let path = PathBuf::from(relative);
    let path = if path.is_absolute() {
        path
    } else {
        worktree.join(path)
    };
    let modified = fs::metadata(path).ok()?.modified().ok()?;
    let millis = modified.duration_since(UNIX_EPOCH).ok()?.as_millis();
    u64::try_from(millis).ok()
}

fn count_added_lines(worktree: &Path, relative: &str) -> u64 {
    if relative.is_empty()
        || relative.starts_with('/')
        || relative.split(['/', '\\']).any(|part| part == ".." || part.is_empty())
    {
        return 0;
    }
    let path = worktree.join(relative);
    let metadata = match fs::metadata(&path) {
        Ok(metadata) => metadata,
        Err(_) => return 0,
    };
    if !metadata.is_file() || metadata.len() > MAX_UNTRACKED_BYTES {
        return 0;
    }
    let bytes = match fs::read(&path) {
        Ok(bytes) => bytes,
        Err(_) => return 0,
    };
    if bytes.is_empty() || bytes.contains(&0) {
        return 0;
    }
    let mut lines = bytes.iter().filter(|byte| **byte == b'\n').count() as u64;
    if !bytes.ends_with(b"\n") {
        lines += 1;
    }
    lines
}

fn git_text(worktree: &Path, args: &[&str]) -> Result<String, String> {
    let output = git_command(worktree, args)?;
    if output.status.success() {
        return Ok(String::from_utf8_lossy(&output.stdout).into_owned());
    }
    let detail = String::from_utf8_lossy(&output.stderr);
    let detail = detail.trim();
    if detail.is_empty() {
        Err(format!("git {} failed", args.join(" ")))
    } else {
        Err(detail.to_string())
    }
}

fn git_text_optional(worktree: &Path, args: &[&str]) -> Option<String> {
    let output = git_command(worktree, args).ok()?;
    if output.status.success() {
        Some(String::from_utf8_lossy(&output.stdout).into_owned())
    } else {
        None
    }
}

fn git_ok(worktree: &Path, args: &[&str]) -> bool {
    git_command(worktree, args)
        .map(|output| output.status.success())
        .unwrap_or(false)
}

fn git_command(worktree: &Path, args: &[&str]) -> Result<std::process::Output, String> {
    Command::new("git")
        .arg("-C")
        .arg(worktree)
        .args(args)
        .output()
        .map_err(|error| format!("git failed to start: {error}"))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::git_status::{GitFileStatus, GitStatusEntry};
    use std::{fs, process::Command};

    fn sample_porcelain() -> PorcelainV2ParseResult {
        parse_porcelain_v2(
            concat!(
                "# branch.oid abcdefabcdefabcdefabcdefabcdefabcdefabcd\n",
                "# branch.head feature\n",
                "# branch.upstream origin/main\n",
                "# branch.ab +2 -3\n",
                "1 .M N... 100644 100644 100644 aaaa bbbb src/app.ts\n",
            ),
            0,
        )
    }

    #[test]
    fn parses_numstat_renames_binary_and_cquoted_utf8() {
        let parsed = parse_numstat(concat!(
            "12\t3\tsrc/app.ts\n",
            "-\t-\tassets/logo.bin\n",
            "4\t1\tsrc/{Old.ts => New.ts}\n",
            "2\t0\t\"\\344\\270\\255\\346\\226\\207.txt\"\n",
        ));
        assert_eq!(parsed.get("src/app.ts"), Some(&(12, 3)));
        assert_eq!(parsed.get("assets/logo.bin"), Some(&(0, 0)));
        assert_eq!(parsed.get("src/New.ts"), Some(&(4, 1)));
        assert_eq!(parsed.get("中文.txt"), Some(&(2, 0)));
    }

    #[test]
    fn assembles_counts_limits_and_local_commits() {
        let mut numstat = BTreeMap::new();
        numstat.insert("src/app.ts".to_string(), (10, 2));
        let mut untracked = BTreeMap::new();
        untracked.insert("notes/todo.txt".to_string(), 4);
        let mut porcelain = sample_porcelain();
        porcelain.entries.push(GitStatusEntry {
            path: "notes/todo.txt".to_string(),
            status: GitFileStatus::Untracked,
            area: crate::git_status::GitStagingArea::Untracked,
            old_path: None,
            submodule: None,
        });
        let commits = vec![RawCommit {
            sha: "abcdefabcdefabcdefabcdefabcdefabcdefabcd".to_string(),
            subject: "feat: pipeline".to_string(),
            committed_at_ms: 1_700_000_000_000,
        }];
        let mut local_only = BTreeSet::new();
        local_only.insert("abcdefabcdefabcdefabcdefabcdefabcdefabcd".to_string());
        let snapshot = assemble_pipeline(
            &porcelain,
            &numstat,
            &untracked,
            commits,
            &local_only,
            2,
            Some("main".to_string()),
            Some(1_699_000_000_000),
            1,
        );
        assert_eq!(snapshot.branch, "feature");
        assert_eq!(snapshot.base_branch.as_deref(), Some("main"));
        assert_eq!(snapshot.upstream.as_deref(), Some("origin/main"));
        assert_eq!(snapshot.remote_name.as_deref(), Some("origin"));
        assert_eq!(snapshot.unpushed_commits, 2);
        assert_eq!(snapshot.behind_commits, 3);
        assert_eq!(snapshot.uncommitted_files, 2);
        assert_eq!(snapshot.insertions, 14);
        assert_eq!(snapshot.deletions, 2);
        assert_eq!(snapshot.changes.len(), 1);
        assert_eq!(snapshot.remaining_count, 1);
        assert!(snapshot.commits[0].is_local_only);
        assert_eq!(snapshot.local_only_count, 2);
        assert_eq!(snapshot.last_fetched_at_ms, Some(1_699_000_000_000));
    }

    fn git(dir: &Path, args: &[&str]) {
        let status = Command::new("git")
            .arg("-C")
            .arg(dir)
            .args(args)
            .status()
            .expect("git starts");
        assert!(status.success(), "git {args:?} failed");
    }

    fn init_repo(dir: &Path) {
        git(dir, &["init", "-b", "main"]);
        git(dir, &["config", "user.email", "pipeline@example.com"]);
        git(dir, &["config", "user.name", "Pipeline Test"]);
        git(dir, &["config", "commit.gpgsign", "false"]);
    }

    fn commit_file(dir: &Path, name: &str, body: &str, message: &str) {
        fs::write(dir.join(name), body).unwrap();
        git(dir, &["add", "--", name]);
        git(dir, &["commit", "-m", message]);
    }

    #[test]
    fn clean_repository_has_no_changes_and_no_upstream() {
        let temp = tempfile::tempdir().unwrap();
        init_repo(temp.path());
        commit_file(temp.path(), "README.md", "hello\n", "init");
        let snapshot = collect_git_pipeline(temp.path(), 8, 12).unwrap();
        assert_eq!(snapshot.branch, "main");
        assert_eq!(snapshot.uncommitted_files, 0);
        assert_eq!(snapshot.insertions, 0);
        assert_eq!(snapshot.deletions, 0);
        assert_eq!(snapshot.upstream, None);
        assert_eq!(snapshot.unpushed_commits, 0);
        assert_eq!(snapshot.behind_commits, 0);
        assert_eq!(snapshot.commits.len(), 1);
        assert!(snapshot.commits[0].is_local_only);
        assert_eq!(snapshot.local_only_count, 1);
        assert_eq!(snapshot.changes.len(), 0);
    }

    #[test]
    fn uncommitted_changes_include_numstat_and_chinese_untracked_path() {
        let temp = tempfile::tempdir().unwrap();
        init_repo(temp.path());
        commit_file(temp.path(), "README.md", "hello\n", "init");
        fs::write(temp.path().join("README.md"), "hello\nworld\n").unwrap();
        fs::write(temp.path().join("中文.txt"), "一\n二\n").unwrap();
        let snapshot = collect_git_pipeline(temp.path(), 8, 12).unwrap();
        assert_eq!(snapshot.uncommitted_files, 2);
        assert!(snapshot.insertions >= 3);
        let chinese = snapshot
            .changes
            .iter()
            .find(|change| change.path == "中文.txt")
            .expect("chinese path");
        assert_eq!(chinese.status, "?");
        assert_eq!(chinese.file_name, "中文.txt");
        assert_eq!(chinese.insertions, 2);
        let readme = snapshot
            .changes
            .iter()
            .find(|change| change.path == "README.md")
            .unwrap();
        assert_eq!(readme.status, "M");
        assert_eq!(readme.insertions, 1);
    }

    #[test]
    fn ahead_and_behind_follow_the_upstream_branch() {
        let temp = tempfile::tempdir().unwrap();
        init_repo(temp.path());
        commit_file(temp.path(), "README.md", "base\n", "base");
        git(temp.path(), &["checkout", "-b", "feature"]);
        commit_file(temp.path(), "feature.txt", "feature\n", "feature commit");
        git(temp.path(), &["checkout", "main"]);
        commit_file(temp.path(), "main.txt", "main\n", "main commit");
        git(temp.path(), &["checkout", "feature"]);
        git(temp.path(), &["branch", "--set-upstream-to=main"]);
        let snapshot = collect_git_pipeline(temp.path(), 8, 12).unwrap();
        assert_eq!(snapshot.branch, "feature");
        assert_eq!(snapshot.upstream.as_deref(), Some("main"));
        assert_eq!(snapshot.unpushed_commits, 1);
        assert_eq!(snapshot.behind_commits, 1);
        assert_eq!(snapshot.uncommitted_files, 0);
        assert!(snapshot.commits.iter().any(|commit| commit.is_local_only));
        assert_eq!(snapshot.local_only_count, 1);
        assert!(snapshot.commits.iter().any(|commit| !commit.is_local_only));
    }

    #[test]
    fn rejects_a_directory_that_is_not_a_repository() {
        let temp = tempfile::tempdir().unwrap();
        let error = collect_git_pipeline(temp.path(), 8, 12).unwrap_err();
        assert!(!error.is_empty());
        let (ok, json) = render_git_pipeline_json(temp.path(), 0, 0);
        assert!(!ok);
        assert!(json.contains("\"ok\":false"));
    }
}
