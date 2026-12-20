use std::io::{self, BufReader, Cursor, Read};
use tavro_workspace::{
    TextSearchFailureKind, TextSearchSource, WorkspaceTextSearchRequest, WorkspaceTextSearchResponse,
    execute_workspace_search_text,
    path_policy::{
        join_search_root, json_serialized_string_bytes, relative_to_search_root,
        resolve_search_result_path,
    },
    serve_workspace_search_text,
};

fn stdin_request(limit: usize) -> WorkspaceTextSearchRequest {
    WorkspaceTextSearchRequest {
        root_path: "/repo".to_owned(),
        result_root_path: "/repo".to_owned(),
        max_results: Some(limit),
        wsl_distro_for_output: None,
        skippable_path_os_errors: vec![],
        timeout_ms: None,
        max_line_bytes: None,
        source: TextSearchSource::Stdin,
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

    let req = stdin_request(10);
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

const ROW: &[u8] = concat!(
    r#"{"type":"match","data":{"path":{"text":"./a.txt"},"lines":{"text":"hit"},"#,
    r#""line_number":1,"submatches":[{"start":0,"end":3}]}}"#,
    "\n"
)
.as_bytes();

// Inject one read failure between two in-memory segments; never launch a process.
struct FaultOnce(Option<io::ErrorKind>);

impl Read for FaultOnce {
    fn read(&mut self, buffer: &mut [u8]) -> io::Result<usize> {
        if buffer.is_empty() {
            return Ok(0);
        }
        match self.0.take() {
            Some(kind) => Err(kind.into()),
            None => Ok(0),
        }
    }
}

fn read_with_fault(
    prefix: &'static [u8],
    fault: io::ErrorKind,
    suffix: &'static [u8],
    limit: usize,
) -> WorkspaceTextSearchResponse {
    let reader = prefix.chain(FaultOnce(Some(fault))).chain(suffix);
    execute_workspace_search_text(stdin_request(limit), BufReader::new(reader))
}

fn assert_read_failure(prefix: &'static [u8]) {
    let response = read_with_fault(prefix, io::ErrorKind::BrokenPipe, b"", 2);
    assert!(matches!(
        response,
        WorkspaceTextSearchResponse::Error {
            kind: TextSearchFailureKind::SearchFailed,
            message,
            ..
        } if message.starts_with("failed reading ripgrep search output:")
    ));
}

#[test]
fn read_error_before_any_record_is_not_an_empty_success() {
    assert_read_failure(b"");
}

#[test]
fn read_error_after_record_never_completes_the_search() {
    assert_read_failure(ROW);
    assert_read_failure(&ROW[..ROW.len() - 1]);
}

#[test]
fn interrupted_read_retries_with_pending_bytes_and_honors_clean_eof() {
    let (left, right) = ROW[..ROW.len() - 1].split_at(15);
    let response = read_with_fault(left, io::ErrorKind::Interrupted, right, 2);
    assert!(matches!(
        response,
        WorkspaceTextSearchResponse::Ok {
            total_matches: 1,
            truncated: false,
            ..
        }
    ));
}

#[test]
fn match_cap_returns_partial_results_without_reading_again() {
    let response = read_with_fault(ROW, io::ErrorKind::BrokenPipe, b"", 1);
    assert!(matches!(
        response,
        WorkspaceTextSearchResponse::Ok {
            total_matches: 1,
            truncated: true,
            ..
        }
    ));
}

#[test]
fn only_framed_stdin_requires_a_final_line_feed() {
    let tail = &ROW[..ROW.len() - 1];
    for (kind, input, expected) in [
        ("stdin", tail.to_vec(), 1),
        ("stdin_framed", tail.to_vec(), 0),
        ("stdin_framed", ROW.to_vec(), 1),
        ("stdin_framed", [ROW, b"\n"].concat(), 1),
        ("stdin_framed", [ROW, tail].concat(), 1),
    ] {
        // Use the public wire protocol, not a Rust-only enum construction.
        let header = serde_json::json!({
            "rootPath": "/repo",
            "resultRootPath": "/repo",
            "source": { "kind": kind }
        });
        let mut request = format!("{header}\n").into_bytes();
        request.extend(input);
        let mut output = Vec::new();
        serve_workspace_search_text(Cursor::new(request), &mut output).unwrap();
        let result: serde_json::Value = serde_json::from_slice(&output).unwrap();
        assert_eq!(result["status"], "ok", "{kind}: {result}");
        assert_eq!(result["totalMatches"], expected, "{kind}");
        assert_eq!(result["truncated"], false, "{kind}");
    }
}

#[test]
fn shuffled_submatches_skip_bad_offsets_without_spending_the_remaining_budget() {
    // The first start is inside é; the next three byte ranges are navigable.
    let next = concat!(
        r#"{"data":{"submatches":[{"end":2,"start":1},{"end":3,"start":2},"#,
        r#"{"start":3,"end":4},{"start":4,"end":5}],"line_number":2,"#,
        r#""lines":{"text":"éabc"},"path":{"text":"./b.txt"}},"type":"match"}"#,
        "\n"
    );
    for (limit, columns) in [(3, vec![2, 3]), (5, vec![2, 3, 4])] {
        let mut request = stdin_request(limit);
        request.source = TextSearchSource::StdinFramed;
        let input = Cursor::new([ROW, next.as_bytes()].concat());
        let WorkspaceTextSearchResponse::Ok {
            files,
            total_matches,
            truncated,
        } = execute_workspace_search_text(request, input)
        else {
            panic!("expected valid ranges")
        };
        assert!(truncated);
        assert_eq!(total_matches, 1 + columns.len());
        assert_eq!(files.len(), 2);
        assert_eq!(files[0].relative_path, "a.txt");
        assert_eq!(files[0].match_count, 1);
        assert_eq!(files[1].relative_path, "b.txt");
        assert_eq!(files[1].match_count, columns.len());
        assert_eq!(files[1].matches.len(), columns.len());
        for (hit, column) in files[1].matches.iter().zip(columns) {
            assert_eq!((hit.line, hit.column, hit.match_length), (2, column, 1));
        }
    }
}

#[test]
fn malformed_tail_after_a_would_be_final_hit_discards_only_that_record() {
    for array in [
        r#"[{"start":0,"end":1},{"start":1,"end":"2"}]"#,
        r#"[{"start":0,"end":1},]"#,
        "null",
    ] {
        let row = [
            r#"{"type":"match","data":{"path":{"text":"./bad.txt"},"line_number":1,"#,
            r#""lines":{"text":"xy"},"submatches":"#,
            array,
            "}}\n",
        ]
        .concat();
        let input = Cursor::new([ROW, row.as_bytes(), ROW].concat());
        let WorkspaceTextSearchResponse::Ok {
            files,
            total_matches,
            truncated,
        } = execute_workspace_search_text(stdin_request(2), input)
        else {
            panic!("expected search to continue")
        };
        assert!(truncated);
        assert_eq!(total_matches, 2);
        assert_eq!(files.len(), 1);
        assert_eq!(files[0].relative_path, "a.txt");
        assert_eq!(files[0].match_count, 2);
    }
}

#[test]
fn only_missing_or_empty_submatches_use_the_first_character_fallback() {
    for (field, count) in [
        ("", 1),
        (r#","submatches":[]"#, 1),
        (r#","submatches":[{"start":1,"end":2}]"#, 0),
    ] {
        let row = [
            r#"{"type":"match","data":{"path":{"text":"./a.txt"},"line_number":1,"#,
            r#""lines":{"text":"é"}"#,
            field,
            "}}\n",
        ]
        .concat();
        let WorkspaceTextSearchResponse::Ok {
            total_matches,
            truncated,
            ..
        } = execute_workspace_search_text(stdin_request(2), Cursor::new(row.into_bytes()))
        else {
            panic!("expected a parsed result")
        };
        assert_eq!(total_matches, count);
        assert_eq!(truncated, count == 0);
    }
}
