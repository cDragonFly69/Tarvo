use serde_json::{Value, json};
use std::io::Cursor;
use tavro_history::{
    AiVaultSessionRecord, SessionCandidateFile, SessionContentHash, SessionFileCandidate,
    SessionSearchEngine, SessionSearchFilters, SessionSearchIndexStore, SessionSearchRequest,
    SessionSearchScope, TranscriptMessage, TranscriptReadOutcome,
    TranscriptSessionIdentity, WriteMode, cwd_key, fold_content_hash, identifier_shadow_text,
    serve_session_search_index,
};
use tempfile::tempdir;

fn make_candidate(path: &str, mtime_ms: f64, size_bytes: i64) -> SessionFileCandidate {
    SessionFileCandidate {
        agent: "codex".to_string(),
        file: SessionCandidateFile {
            path: path.to_string(),
            mtime_ms,
            modified_at: Some("2026-12-13T00:00:00.000Z".to_string()),
            size_bytes: Some(size_bytes),
            dev: Some(10.0),
            ino: Some(200.0),
        },
    }
}

fn make_session(path: &str, session_id: &str, title: &str, cwd: &str) -> AiVaultSessionRecord {
    AiVaultSessionRecord {
        agent: "codex".to_string(),
        session_id: session_id.to_string(),
        file_path: path.to_string(),
        codex_home: None,
        title: title.to_string(),
        cwd: Some(cwd.to_string()),
        branch: Some("main".to_string()),
        created_at: Some("2026-12-13T00:00:00.000Z".to_string()),
        updated_at: Some("2026-12-13T00:05:00.000Z".to_string()),
        modified_at: Some("2026-12-13T00:05:00.000Z".to_string()),
        message_count: 2,
        resume_command: format!("codex resume {session_id}"),
    }
}

#[test]
fn index_writer_replace_append_fence_and_search_roundtrip() {
    let dir = tempdir().unwrap();
    let db_path = dir.path().join("search-index.sqlite");
    let mut store = SessionSearchIndexStore::open(&db_path, Some(64)).unwrap();

    let cand = make_candidate("/tmp/sessions/s1.jsonl", 1_700_000_000_000.0, 500);
    assert!(store.begin_write(1, cand.clone(), WriteMode::Replace, 0).unwrap());

    let msg1 = TranscriptMessage {
        role: "user".to_string(),
        text: "Investigate getUserProfile_v2 in src/auth/tokenHandler.ts".to_string(),
        timestamp: Some("2026-12-13T00:00:01.000Z".to_string()),
        text_truncated: false,
    };
    let msg2 = TranscriptMessage {
        role: "assistant".to_string(),
        text: "Found OAuth2TokenRefresh bug in tokenHandler.ts".to_string(),
        timestamp: Some("2026-12-13T00:00:02.000Z".to_string()),
        text_truncated: false,
    };
    let tool_msg = TranscriptMessage {
        role: "tool".to_string(),
        text: "raw tool stdout should not be indexed".to_string(),
        timestamp: None,
        text_truncated: false,
    };

    let identity = TranscriptSessionIdentity {
        session_id: "sess-1".to_string(),
        title: Some("Auth debug".to_string()),
        cwd: Some("/Users/dev/project/".to_string()),
        created_at: Some("2026-12-13T00:00:00.000Z".to_string()),
        updated_at: Some("2026-12-13T00:00:02.000Z".to_string()),
    };

    let add_res = store
        .add_messages(1, &[msg1.clone(), msg2.clone(), tool_msg], Some(&identity))
        .unwrap();
    assert!(add_res.accepted);

    let finish_res = store
        .finish_write(
            1,
            &TranscriptReadOutcome {
                byte_offset: 500,
                prefix_hash: Some("abc123prefix".to_string()),
                session: Some(make_session(
                    "/tmp/sessions/s1.jsonl",
                    "sess-1",
                    "Auth debug",
                    "/Users/dev/project/",
                )),
            },
            None,
            true,
        )
        .unwrap();
    assert!(finish_res.accepted);
    assert!(store.covers_transcript(&cand).unwrap());

    let resumable = store.resumable_cursor(&cand).unwrap().unwrap();
    assert_eq!(resumable.byte_offset, 500);
    assert_eq!(resumable.prefix_hash, "abc123prefix");

    // Append with wrong offset must be rejected.
    let cand_grown = make_candidate("/tmp/sessions/s1.jsonl", 1_700_000_001_000.0, 800);
    assert!(!store.begin_write(2, cand_grown.clone(), WriteMode::Append, 123).unwrap());
    // Append with matching offset succeeds.
    assert!(store.begin_write(3, cand_grown.clone(), WriteMode::Append, 500).unwrap());
    let msg3 = TranscriptMessage {
        role: "user".to_string(),
        text: "Add regression test for RefreshToken".to_string(),
        timestamp: Some("2026-12-13T00:01:00.000Z".to_string()),
        text_truncated: false,
    };
    assert!(store.add_messages(3, &[msg3], None).unwrap().accepted);
    let append_finish = store
        .finish_write(
            3,
            &TranscriptReadOutcome {
                byte_offset: 800,
                prefix_hash: Some("def456prefix".to_string()),
                session: Some(make_session(
                    "/tmp/sessions/s1.jsonl",
                    "sess-1",
                    "Auth debug",
                    "/Users/dev/project",
                )),
            },
            None,
            true,
        )
        .unwrap();
    assert!(append_finish.accepted);

    // Query with 4.2c.1 SessionSearchEngine to prove full FTS5/schema/identifier equivalence!
    let engine = SessionSearchEngine::open(&db_path, None, None).unwrap();
    // Identifier shadow column matches split path/camelCase token in All scope.
    let resp_all = engine
        .search(&SessionSearchRequest {
            query: "tokenHandler".to_string(),
            scope: Some(SessionSearchScope::All),
            limit: Some(10),
            cursor: None,
            filters: Some(SessionSearchFilters::default()),
        })
        .unwrap();
    assert_eq!(resp_all.hits.len(), 1);
    assert_eq!(resp_all.hits[0].session_id, "sess-1");

    // Conversation scope matches appended user_text directly.
    let resp_conv = engine
        .search(&SessionSearchRequest {
            query: "RefreshToken".to_string(),
            scope: Some(SessionSearchScope::Conversation),
            limit: Some(10),
            cursor: None,
            filters: Some(SessionSearchFilters::default()),
        })
        .unwrap();
    assert_eq!(resp_conv.hits.len(), 1);
    assert_eq!(resp_conv.hits[0].session_id, "sess-1");

    // Verify tool output was skipped.
    let tool_resp = engine
        .search(&SessionSearchRequest {
            query: "raw tool stdout".to_string(),
            scope: Some(SessionSearchScope::All),
            limit: Some(10),
            cursor: None,
            filters: Some(SessionSearchFilters::default()),
        })
        .unwrap();
    assert!(tool_resp.hits.is_empty());

    // Replace creates an orphaned session that drain_orphans cleans up.
    assert!(store.begin_write(4, cand_grown.clone(), WriteMode::Replace, 0).unwrap());
    let replace_finish = store
        .finish_write(
            4,
            &TranscriptReadOutcome {
                byte_offset: 800,
                prefix_hash: None,
                session: Some(make_session(
                    "/tmp/sessions/s1.jsonl",
                    "sess-1",
                    "Auth debug v2",
                    "/Users/dev/project",
                )),
            },
            None,
            true,
        )
        .unwrap();
    assert!(replace_finish.accepted);
    assert!(replace_finish.orphaned_session_row_id.is_some());
    let drained = store.drain_orphans(replace_finish.orphaned_session_row_id).unwrap();
    assert_eq!(drained, 3);

    // Remove file fences concurrent write.
    assert!(store.begin_write(5, cand_grown.clone(), WriteMode::Replace, 0).unwrap());
    let _ = store.remove_file("/tmp/sessions/s1.jsonl").unwrap();
    let fenced_finish = store
        .finish_write(
            5,
            &TranscriptReadOutcome {
                byte_offset: 800,
                prefix_hash: None,
                session: Some(make_session(
                    "/tmp/sessions/s1.jsonl",
                    "sess-1",
                    "Should be fenced",
                    "/Users/dev/project",
                )),
            },
            None,
            true,
        )
        .unwrap();
    assert!(!fenced_finish.accepted);
}

#[test]
fn compaction_retention_purge_and_ndjson_protocol() {
    let dir = tempdir().unwrap();
    let db_path = dir.path().join("compact.sqlite");

    // Drive via NDJSON protocol.
    let reqs = [
        json!({
            "id": 1,
            "op": "begin",
            "handle": 1,
            "candidate": make_candidate("/tmp/old.jsonl", 1000.0, 100),
            "mode": "replace",
            "offset": 0
        }),
        json!({
            "id": 2,
            "op": "addMessages",
            "handle": 1,
            "messages": [{ "role": "user", "text": "legacy session alpha_beta", "timestamp": null, "textTruncated": false }]
        }),
        json!({
            "id": 3,
            "op": "finish",
            "handle": 1,
            "outcome": {
                "byteOffset": 100,
                "session": make_session("/tmp/old.jsonl", "old-1", "Old", "/tmp")
            }
        }),
        json!({
            "id": 4,
            "op": "purgeOlderThan",
            "cutoffMs": 5000.0,
            "reclaim": true
        }),
        json!({ "id": 5, "op": "compact" }),
        json!({ "id": 6, "op": "stateCounts" }),
        json!({ "id": 7, "op": "close" }),
    ];

    let mut input = String::new();
    for r in &reqs {
        input.push_str(&serde_json::to_string(r).unwrap());
        input.push('\n');
    }

    let mut output = Vec::new();
    serve_session_search_index(&db_path, None, Cursor::new(input.as_bytes()), &mut output).unwrap();
    let lines: Vec<Value> = String::from_utf8(output)
        .unwrap()
        .lines()
        .map(|l| serde_json::from_str(l).unwrap())
        .collect();

    assert_eq!(lines.len(), 7);
    assert_eq!(lines[0]["ok"], true);
    assert_eq!(lines[2]["result"]["accepted"], true);
    assert_eq!(lines[3]["result"]["expiredFilesRemoved"], 1);
    assert_eq!(lines[3]["result"]["orphanedMessagesDeleted"], 1);
    assert_eq!(lines[4]["result"]["completed"], true);
    assert_eq!(lines[5]["counts"]["messages"], 0);
}

#[test]
fn text_helpers_match_ts_semantics() {
    assert_eq!(
        identifier_shadow_text("getUserProfile_v2 OAuth2Client foo/bar-baz"),
        "getuserprofile get user profile v2 oauth2client auth2 client foo bar baz"
    );
    assert_eq!(cwd_key(Some("/Users/Dev/Repo/")), Some("/Users/Dev/Repo".to_string()));
    assert_eq!(
        cwd_key(Some("C:\\Users\\Dev\\Repo\\")),
        Some("c:/users/dev/repo".to_string())
    );
    assert_eq!(
        cwd_key(Some("\\\\wsl.localhost\\Ubuntu\\home\\Dev\\")),
        Some("//wsl/ubuntu/home/Dev".to_string())
    );

    let h = fold_content_hash(
        &SessionContentHash::default(),
        &[TranscriptMessage {
            role: "user".to_string(),
            text: "hello".to_string(),
            timestamp: None,
            text_truncated: false,
        }],
    );
    assert_eq!(h.count, 1);
    assert!(h.hash.is_some());
}
