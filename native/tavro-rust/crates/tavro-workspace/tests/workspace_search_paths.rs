use std::io::Cursor;
use tavro_workspace::{
    FailureKind, PathSearchSource, WorkspacePathSearchRequest, WorkspacePathSearchResponse,
    execute_workspace_search_paths,
    path_policy::{
        normalize_quick_open_rg_line, should_exclude_quick_open_rel_path,
        should_include_quick_open_path,
    },
    serve_workspace_search_paths,
};

fn run_stdin(
    root_path: &str,
    query: &str,
    limit: usize,
    exclude: &[&str],
    wsl_distro: Option<&str>,
    max_path_bytes: Option<usize>,
    raw_bytes: &[u8],
) -> WorkspacePathSearchResponse {
    let req = WorkspacePathSearchRequest {
        root_path: root_path.to_owned(),
        query: query.to_owned(),
        limit,
        exclude_path_prefixes: exclude.iter().map(|s| (*s).to_owned()).collect(),
        wsl_distro_for_output: wsl_distro.map(str::to_owned),
        max_path_bytes,
        timeout_ms: None,
        source: PathSearchSource::Stdin,
    };
    execute_workspace_search_paths(req, Cursor::new(raw_bytes.to_vec()))
}

#[test]
fn rejects_traversal_hidden_blocklist_and_excluded_prefixes() {
    let payload = [
        "./src/app.ts",
        "../secret.ts",
        "src/../escape/app.ts",
        "/etc/passwd",
        ".git/config",
        "node_modules/pkg/app.ts",
        ".local/share/app.ts",
        ".github/workflows/app.yml",
        "packages/app/index.ts",
        "packages/app2/index.ts",
        "..dotfile/app.ts",
    ]
    .join("\0");

    let response = run_stdin(
        "/repo",
        "app",
        50,
        &["packages/app"],
        None,
        None,
        payload.as_bytes(),
    );
    match response {
        WorkspacePathSearchResponse::Ok {
            paths,
            total_count,
            truncated,
        } => {
            assert!(!truncated);
            assert_eq!(total_count, 4);
            assert!(paths.contains(&"src/app.ts".to_owned()));
            assert!(paths.contains(&".github/workflows/app.yml".to_owned()));
            assert!(paths.contains(&"packages/app2/index.ts".to_owned()));
            assert!(paths.contains(&"..dotfile/app.ts".to_owned()));
            assert!(!paths.iter().any(|p| p.contains("secret")));
            assert!(!paths.iter().any(|p| p.contains("escape")));
            assert!(!paths.iter().any(|p| p.contains("node_modules")));
            assert!(!paths.iter().any(|p| p == "packages/app/index.ts"));
        }
        other => panic!("expected Ok, got {other:?}"),
    }
}

#[test]
fn rejects_invalid_utf8_without_replacement() {
    let mut bytes = b"src/ok.ts\0src/bad".to_vec();
    bytes.push(0xFF);
    bytes.extend_from_slice(b".ts\0");
    let response = run_stdin("/repo", "ts", 10, &[], None, None, &bytes);
    match response {
        WorkspacePathSearchResponse::Error { kind, .. } => {
            assert_eq!(kind, FailureKind::InvalidUtf8);
        }
        other => panic!("expected InvalidUtf8 error, got {other:?}"),
    }
}

#[test]
fn rejects_path_exceeding_max_bytes() {
    let long_path = format!("src/{}.ts\0", "a".repeat(256));
    let response = run_stdin("/repo", "a", 10, &[], None, Some(128), long_path.as_bytes());
    match response {
        WorkspacePathSearchResponse::Error { kind, .. } => {
            assert_eq!(kind, FailureKind::PathTooLarge);
        }
        other => panic!("expected PathTooLarge error, got {other:?}"),
    }
}

#[test]
fn wsl_translation_and_backslash_rejection() {
    let good = b"/home/dev/repo/src/index.ts\0/mnt/c/outside/index.ts\0";
    let ok = run_stdin(
        r"\\wsl.localhost\Ubuntu\home\dev\repo",
        "index",
        10,
        &[],
        Some("Ubuntu"),
        None,
        good,
    );
    match ok {
        WorkspacePathSearchResponse::Ok {
            paths, total_count, ..
        } => {
            assert_eq!(paths, vec!["src/index.ts".to_owned()]);
            assert_eq!(total_count, 1);
        }
        other => panic!("expected Ok, got {other:?}"),
    }

    let bad = b"/home/dev/repo/bad\\name.ts\0";
    let err = run_stdin(
        r"\\wsl.localhost\Ubuntu\home\dev\repo",
        "bad",
        10,
        &[],
        Some("Ubuntu"),
        None,
        bad,
    );
    match err {
        WorkspacePathSearchResponse::Error { kind, .. } => {
            assert_eq!(kind, FailureKind::WslBackslash);
        }
        other => panic!("expected WslBackslash error, got {other:?}"),
    }
}

#[test]
fn ranks_camel_case_separators_unicode_nfc_and_numeric_collation() {
    // NFD "cafe\u{0301}" must match NFC "café", camelCase must match "user-profile", numeric 2 < 10.
    let payload = [
        "src/item10.ts",
        "src/item2.ts",
        "src/item02.ts",
        "src/UserProfileCard.ts",
        "docs/cafe\u{0301}-guide.md",
    ]
    .join("\0");

    let numeric = run_stdin("/repo", "item", 10, &[], None, None, payload.as_bytes());
    match numeric {
        WorkspacePathSearchResponse::Ok { paths, .. } => {
            assert_eq!(
                paths,
                vec![
                    "src/item02.ts".to_owned(),
                    "src/item2.ts".to_owned(),
                    "src/item10.ts".to_owned()
                ]
            );
        }
        other => panic!("expected Ok, got {other:?}"),
    }

    let camel = run_stdin(
        "/repo",
        "user-profile",
        10,
        &[],
        None,
        None,
        payload.as_bytes(),
    );
    match camel {
        WorkspacePathSearchResponse::Ok { paths, .. } => {
            assert_eq!(paths, vec!["src/UserProfileCard.ts".to_owned()]);
        }
        other => panic!("expected Ok, got {other:?}"),
    }

    let nfc = run_stdin("/repo", "café", 10, &[], None, None, payload.as_bytes());
    match nfc {
        WorkspacePathSearchResponse::Ok { paths, .. } => {
            assert_eq!(paths, vec!["docs/cafe\u{0301}-guide.md".to_owned()]);
        }
        other => panic!("expected Ok, got {other:?}"),
    }
}

#[test]
fn serve_protocol_handles_missing_cwd_and_invalid_request() {
    let mut out = Vec::new();
    let req = serde_json::json!({
        "rootPath": "/definitely-missing-tavro-workspace-dir-99999",
        "query": "app",
        "limit": 10,
        "source": { "kind": "rg", "program": "rg", "args": ["--files", "."] }
    });
    let input = format!("{req}\n");
    serve_workspace_search_paths(Cursor::new(input.into_bytes()), &mut out).unwrap();
    let parsed: serde_json::Value = serde_json::from_slice(&out).unwrap();
    assert_eq!(parsed["status"], "error");
    assert_eq!(parsed["kind"], "missing_cwd");

    let mut bad_out = Vec::new();
    serve_workspace_search_paths(Cursor::new(b"{bad json\n".to_vec()), &mut bad_out).unwrap();
    let bad_parsed: serde_json::Value = serde_json::from_slice(&bad_out).unwrap();
    assert_eq!(bad_parsed["status"], "error");
    assert_eq!(bad_parsed["kind"], "invalid_request");
}

#[test]
fn policy_helpers_match_boundaries() {
    assert!(!should_include_quick_open_path(".git/HEAD"));
    assert!(!should_include_quick_open_path("a/node_modules/b.js"));
    assert!(!should_include_quick_open_path("a/.local/share/x"));
    assert!(should_include_quick_open_path(".local/bin/tool"));
    assert!(should_exclude_quick_open_rel_path(
        "packages/app/a.ts",
        &["packages/app".to_owned()]
    ));
    assert!(!should_exclude_quick_open_rel_path(
        "packages/app2/a.ts",
        &["packages/app".to_owned()]
    ));
    assert_eq!(
        normalize_quick_open_rg_line("./a/b.ts", "/repo", None)
            .unwrap()
            .as_deref(),
        Some("a/b.ts")
    );
    assert_eq!(
        normalize_quick_open_rg_line("../escape.ts", "/repo", None).unwrap(),
        None
    );
}
