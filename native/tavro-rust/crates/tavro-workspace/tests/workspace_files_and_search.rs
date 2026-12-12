use std::io::Cursor;
use tavro_workspace::{
    ListFilesFailureKind, ListFilesSource, MarkdownFailureKind, MarkdownListSource,
    TextSearchSource, WorkspaceListFilesRequest, WorkspaceListFilesResponse,
    WorkspaceListMarkdownRequest, WorkspaceListMarkdownResponse, WorkspaceTextSearchRequest,
    WorkspaceTextSearchResponse, execute_workspace_list_files, execute_workspace_list_markdown,
    execute_workspace_search_text,
    path_policy::{
        join_search_root, json_serialized_string_bytes, relative_to_search_root,
        resolve_search_result_path,
    },
};

#[test]
fn filtered_listing_still_bounds_unterminated_filename_streams() {
    let request = serde_json::from_str(
        r#"{"rootPath":"/repo","maxResults":1,"nameFilterTokens":["absent"],"source":{"kind":"stdin"}}"#,
    ).unwrap();
    let response = execute_workspace_list_files(request, Cursor::new(vec![b'a'; 65537]));
    assert!(matches!(
        response,
        WorkspaceListFilesResponse::Error {
            kind: ListFilesFailureKind::FileInventoryCapacity,
            ..
        }
    ));
}

#[test]
fn list_files_enforces_serialized_byte_budget_and_inventory_budget() {
    let stream = b"./a.ts\0./b.ts\0./c.ts\0./d.ts\0";
    // JSON array: ["a.ts","b.ts"] = 2 + 6 + 1 + 6 = 15 bytes; adding "c.ts" = 22 > 16
    let req = WorkspaceListFilesRequest {
        root_path: "/repo".to_owned(),
        exclude_path_prefixes: vec![],
        wsl_distro_for_output: None,
        max_results: None,
        max_serialized_bytes: Some(16),
        max_inventory_bytes: None,
        candidate_paths: None,
        name_filter_tokens: vec![],
        timeout_ms: None,
        source: ListFilesSource::Stdin,
    };
    let resp = execute_workspace_list_files(req, Cursor::new(stream.as_slice()));
    match resp {
        WorkspaceListFilesResponse::Ok {
            files,
            serialized_bytes,
            stopped_early,
            ..
        } => {
            assert_eq!(files, vec!["a.ts", "b.ts"]);
            assert_eq!(serialized_bytes, 15);
            assert!(stopped_early);
        }
        other => panic!("expected Ok, got {other:?}"),
    }

    // Tight inventory budget triggers FileInventoryCapacity
    let req_cap = WorkspaceListFilesRequest {
        root_path: "/repo".to_owned(),
        exclude_path_prefixes: vec![],
        wsl_distro_for_output: None,
        max_results: None,
        max_serialized_bytes: None,
        max_inventory_bytes: Some(120),
        candidate_paths: None,
        name_filter_tokens: vec![],
        timeout_ms: None,
        source: ListFilesSource::Stdin,
    };
    let resp_cap = execute_workspace_list_files(req_cap, Cursor::new(stream.as_slice()));
    match resp_cap {
        WorkspaceListFilesResponse::Error { kind, .. } => {
            assert_eq!(kind, ListFilesFailureKind::FileInventoryCapacity);
        }
        other => panic!("expected FileInventoryCapacity, got {other:?}"),
    }
}

#[test]
fn list_files_filters_candidates_name_tokens_traversal_and_invalid_utf8() {
    let stream = b"./src/App.tsx\0./src/utils.ts\0./../escape.ts\0./node_modules/pkg/index.js\0";
    let req = WorkspaceListFilesRequest {
        root_path: "/repo".to_owned(),
        exclude_path_prefixes: vec![],
        wsl_distro_for_output: None,
        max_results: Some(10),
        max_serialized_bytes: None,
        max_inventory_bytes: None,
        candidate_paths: Some(vec!["src/App.tsx".to_owned(), "src/utils.ts".to_owned()]),
        name_filter_tokens: vec!["app".to_owned(), "tsx".to_owned()],
        timeout_ms: None,
        source: ListFilesSource::Stdin,
    };
    let resp = execute_workspace_list_files(req, Cursor::new(stream.as_slice()));
    match resp {
        WorkspaceListFilesResponse::Ok {
            files,
            serialized_bytes,
            ..
        } => {
            assert_eq!(files, vec!["src/App.tsx"]);
            assert_eq!(serialized_bytes, 15);
        }
        other => panic!("expected Ok, got {other:?}"),
    }

    let bad_utf8: &[u8] = b"./ok.ts\0./bad\xff.ts\0";
    let req_bad = WorkspaceListFilesRequest {
        root_path: "/repo".to_owned(),
        exclude_path_prefixes: vec![],
        wsl_distro_for_output: None,
        max_results: Some(10),
        max_serialized_bytes: None,
        max_inventory_bytes: None,
        candidate_paths: None,
        name_filter_tokens: vec![],
        timeout_ms: None,
        source: ListFilesSource::Stdin,
    };
    match execute_workspace_list_files(req_bad, Cursor::new(bad_utf8)) {
        WorkspaceListFilesResponse::Error { kind, .. } => {
            assert_eq!(kind, ListFilesFailureKind::InvalidUtf8);
        }
        other => panic!("expected InvalidUtf8, got {other:?}"),
    }
}

#[test]
fn text_search_decodes_utf8_base64_and_clamps_long_lines() {
    let long_prefix = "a".repeat(300);
    let long_suffix = "b".repeat(300);
    let long_line = format!("{long_prefix}NEEDLE{long_suffix}\n");
    let start_byte = long_prefix.len();
    let end_byte = start_byte + "NEEDLE".len();
    let line1 = serde_json::json!({
        "type": "match",
        "data": {
            "path": { "text": "./src/long.ts" },
            "lines": { "text": long_line },
            "line_number": 7,
            "submatches": [{ "start": start_byte, "end": end_byte }]
        }
    })
    .to_string();
    // Base64 of "hi \xff NEEDLE\n" -> "aGkg/yBORUVETEU=" (without newline)
    let line2 = serde_json::json!({
        "type": "match",
        "data": {
            "path": { "text": "./src/raw.bin" },
            "lines": { "bytes": "aGkg/yBORUVETEU=" },
            "line_number": 2,
            "submatches": [{ "start": 5, "end": 11 }]
        }
    })
    .to_string();
    let payload = format!("{line1}\n{line2}\n");

    let req = WorkspaceTextSearchRequest {
        root_path: "/repo".to_owned(),
        result_root_path: "/repo".to_owned(),
        max_results: Some(10),
        wsl_distro_for_output: None,
        skippable_path_os_errors: vec![],
        timeout_ms: None,
        max_line_bytes: None,
        source: TextSearchSource::Stdin,
    };
    match execute_workspace_search_text(req, Cursor::new(payload.into_bytes())) {
        WorkspaceTextSearchResponse::Ok {
            files,
            total_matches,
            truncated,
        } => {
            assert_eq!(total_matches, 2);
            assert!(!truncated);
            assert_eq!(files.len(), 2);
            let m0 = &files[0].matches[0];
            assert_eq!(files[0].file_path, "/repo/src/long.ts");
            assert_eq!(files[0].relative_path, "src/long.ts");
            assert_eq!(m0.column, 301);
            assert_eq!(m0.match_length, 6);
            assert!(m0.line_content.starts_with('\u{2026}'));
            assert!(m0.line_content.ends_with('\u{2026}'));
            assert!(m0.display_column.is_some());
            assert_eq!(m0.display_match_length, Some(6));

            let m1 = &files[1].matches[0];
            assert_eq!(m1.line_content, "hi \u{fffd} NEEDLE");
            assert_eq!(m1.column, 6);
            assert_eq!(m1.match_length, 6);
        }
        other => panic!("expected Ok, got {other:?}"),
    }
}

#[test]
fn markdown_list_sorts_filters_and_enforces_limits_and_path_safety() {
    let stream = b"./docs/b.md\0./README.MD\0./notes/a.mdx\0./src/index.ts\0";
    let req = WorkspaceListMarkdownRequest {
        root_path: "/repo".to_owned(),
        wsl_distro_for_output: None,
        allow_partial_listing: true,
        max_documents: Some(10),
        max_metadata_bytes: None,
        max_path_bytes: None,
        timeout_ms: None,
        source: MarkdownListSource::Stdin,
    };
    match execute_workspace_list_markdown(req, Cursor::new(stream.as_slice())) {
        WorkspaceListMarkdownResponse::Ok { documents } => {
            let rels: Vec<&str> = documents.iter().map(|d| d.relative_path.as_str()).collect();
            assert_eq!(rels, vec!["docs/b.md", "notes/a.mdx", "README.MD"]);
            assert_eq!(documents[0].file_path, "/repo/docs/b.md");
            assert_eq!(documents[0].basename, "b.md");
            assert_eq!(documents[0].name, "b");
        }
        other => panic!("expected Ok, got {other:?}"),
    }

    // Traversal rejected
    let bad_stream = b"./docs/../secret.md\0";
    let req_bad = WorkspaceListMarkdownRequest {
        root_path: "/repo".to_owned(),
        wsl_distro_for_output: None,
        allow_partial_listing: true,
        max_documents: Some(10),
        max_metadata_bytes: None,
        max_path_bytes: None,
        timeout_ms: None,
        source: MarkdownListSource::Stdin,
    };
    match execute_workspace_list_markdown(req_bad, Cursor::new(bad_stream.as_slice())) {
        WorkspaceListMarkdownResponse::Error { kind, .. } => {
            assert_eq!(kind, MarkdownFailureKind::InvalidPath);
        }
        other => panic!("expected InvalidPath, got {other:?}"),
    }

    // Incomplete trailing path without NUL rejected
    let incomplete = b"./docs/a.md";
    let req_inc = WorkspaceListMarkdownRequest {
        root_path: "/repo".to_owned(),
        wsl_distro_for_output: None,
        allow_partial_listing: true,
        max_documents: Some(10),
        max_metadata_bytes: None,
        max_path_bytes: None,
        timeout_ms: None,
        source: MarkdownListSource::Stdin,
    };
    match execute_workspace_list_markdown(req_inc, Cursor::new(incomplete.as_slice())) {
        WorkspaceListMarkdownResponse::Error { kind, .. } => {
            assert_eq!(kind, MarkdownFailureKind::IncompletePath);
        }
        other => panic!("expected IncompletePath, got {other:?}"),
    }
}

#[test]
fn path_policy_helpers_match_posix_and_win32_rules() {
    assert_eq!(json_serialized_string_bytes("a.ts"), 6);
    assert_eq!(json_serialized_string_bytes("a\"b\\c"), 9);
    assert_eq!(
        resolve_search_result_path("/repo/root", "./src/main.ts"),
        "/repo/root/src/main.ts"
    );
    assert_eq!(
        relative_to_search_root("/repo/root", "/repo/root/src/main.ts"),
        "src/main.ts"
    );
    assert_eq!(
        join_search_root("C:\\repo\\root", "docs/readme.md"),
        "C:\\repo\\root\\docs\\readme.md"
    );
    assert_eq!(
        relative_to_search_root(
            "\\\\wsl.localhost\\Ubuntu\\repo",
            "\\\\wsl.localhost\\Ubuntu\\repo\\src\\a.ts"
        ),
        "src\\a.ts"
    );
}
