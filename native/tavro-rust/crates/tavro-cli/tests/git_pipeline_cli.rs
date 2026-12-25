use std::{fs, path::PathBuf, process::Command};

/// Cargo does not always expose `CARGO_BIN_EXE_*` to this integration test.
/// The package binary is still built beside the test executable.
fn cli_binary() -> PathBuf {
    if let Some(path) = option_env!("CARGO_BIN_EXE_tavro-rust") {
        return PathBuf::from(path);
    }
    if let Some(path) = option_env!("CARGO_BIN_EXE_tavro_rust") {
        return PathBuf::from(path);
    }
    let mut path = std::env::current_exe().expect("test executable");
    path.pop();
    if path.file_name().and_then(|name| name.to_str()) == Some("deps") {
        path.pop();
    }
    path.push("tavro-rust");
    path
}

fn git(dir: &std::path::Path, args: &[&str]) {
    let status = Command::new("git")
        .arg("-C")
        .arg(dir)
        .args(args)
        .status()
        .expect("git starts");
    assert!(status.success(), "git {args:?}");
}

#[test]
fn workspace_git_pipeline_prints_a_snapshot() {
    let temp = tempfile::tempdir().expect("temp dir");
    git(temp.path(), &["init", "-b", "main"]);
    git(temp.path(), &["config", "user.email", "pipeline@example.com"]);
    git(temp.path(), &["config", "user.name", "Pipeline Test"]);
    git(temp.path(), &["config", "commit.gpgsign", "false"]);
    fs::write(temp.path().join("README.md"), "hello\n").unwrap();
    git(temp.path(), &["add", "--", "README.md"]);
    git(temp.path(), &["commit", "-m", "init"]);
    fs::write(temp.path().join("README.md"), "hello\nagain\n").unwrap();

    let binary = cli_binary();
    assert!(binary.is_file(), "missing cli binary at {}", binary.display());
    let output = Command::new(&binary)
        .args([
            "workspace-git-pipeline",
            "--worktree",
            temp.path().to_str().unwrap(),
            "--change-limit",
            "8",
            "--commit-limit",
            "5",
        ])
        .output()
        .expect("cli starts");
    assert!(
        output.status.success(),
        "stderr {}",
        String::from_utf8_lossy(&output.stderr)
    );
    let stdout = String::from_utf8(output.stdout).unwrap();
    let parsed: serde_json::Value = serde_json::from_str(stdout.trim()).unwrap();
    assert_eq!(parsed["ok"], true);
    assert_eq!(parsed["snapshot"]["branch"], "main");
    assert_eq!(parsed["snapshot"]["uncommittedFiles"], 1);
    assert_eq!(parsed["snapshot"]["changes"][0]["path"], "README.md");
    assert_eq!(parsed["snapshot"]["changes"][0]["status"], "M");
    assert!(parsed["snapshot"]["insertions"].as_u64().unwrap() >= 1);
}
