use rusqlite::Connection;
use serde_json::{Value, json};
use std::io::Cursor;
use tavro_history::{
    AiVaultSessionRecord, JournalCursor, JournalCursorRange, JournalRowInsertInput, JournalStore,
    SessionCandidateFile, SessionFileCandidate, SessionSearchEngine, SessionSearchFilters,
    SessionSearchIndexStore, SessionSearchRequest, SessionSearchScope, SessionSearchSort,
    TranscriptMessage, TranscriptReadOutcome, TranscriptSessionIdentity, WriteMode, cwd_key,
    read_hermes_chat_transcript, read_journal_rows_after, resolve_journal_resume,
    serve_antigravity_history, serve_claude_history, serve_grok_history, serve_omp_history,
    serve_opencode_history, verify_journal_epoch,
};
use tempfile::tempdir;

fn push_chunk(buf: &mut Vec<u8>, cmd: &str, data: &[u8]) {
    buf.extend_from_slice(format!("{cmd} {}\n", data.len()).as_bytes());
    buf.extend_from_slice(data);
}

fn run_jsonl_protocol<F>(
    serve: F,
    prefix: &str,
    start_payload: Value,
    payload: &[u8],
    chunk_size: usize,
) -> Vec<Value>
where
    F: FnOnce(Cursor<Vec<u8>>, &mut Vec<u8>) -> Result<(), tavro_history::HistoryError>,
{
    let mut input = Vec::new();
    input.extend_from_slice(format!("@{prefix}_start {start_payload}\n").as_bytes());
    let cmd = format!("@{prefix}_chunk");
    for chunk in payload.chunks(chunk_size.max(1)) {
        push_chunk(&mut input, &cmd, chunk);
    }
    input.extend_from_slice(format!("@{prefix}_end\n").as_bytes());

    let mut output = Vec::new();
    serve(Cursor::new(input), &mut output).expect("protocol succeeds");
    String::from_utf8(output)
        .expect("utf8 output")
        .lines()
        .map(|line| serde_json::from_str(line).expect("json response"))
        .collect()
}

fn collect_events(responses: &[Value], batch_kind: &str) -> Vec<Value> {
    responses
        .iter()
        .filter(|r| r.get("kind").and_then(Value::as_str) == Some(batch_kind))
        .flat_map(|r| {
            r.get("events")
                .and_then(Value::as_array)
                .cloned()
                .unwrap_or_default()
        })
        .collect()
}

fn done_total_bytes(responses: &[Value], done_kind: &str) -> u64 {
    responses
        .iter()
        .find(|r| r.get("kind").and_then(Value::as_str) == Some(done_kind))
        .and_then(|r| r.get("totalBytes"))
        .and_then(Value::as_u64)
        .expect("done totalBytes present")
}

#[test]
fn jsonl_providers_recover_from_invalid_utf8_truncated_lines_missing_meta_and_out_of_order_ts() {
    // Claude: invalid UTF-8 (\xff\xfe) + split 3-byte UTF-8 ("中"), broken JSON, out-of-order ts, truncated EOF
    let mut claude_bytes = Vec::new();
    claude_bytes.extend_from_slice(br#"{"type":"user","message":{"role":"user","content":"bad "#);
    claude_bytes.extend_from_slice(&[0xff, 0xfe]);
    claude_bytes.extend_from_slice("中\"}}".as_bytes());
    claude_bytes.push(b'\n');
    let line1_len = claude_bytes.len() as u64;
    claude_bytes.extend_from_slice(br#"{"type":"assistant","broken":true"#);
    claude_bytes.push(b'\n');
    let line2_end = claude_bytes.len() as u64;
    claude_bytes.extend_from_slice(
        br#"{"type":"assistant","uuid":"a2","timestamp":100,"message":{"role":"assistant","content":[{"type":"text","text":"older ts"}]}}"#,
    );
    claude_bytes.push(b'\n');
    claude_bytes.extend_from_slice(br#"{"type":"user","message":{"role":"user","content":"trunc"#);

    let claude_res = run_jsonl_protocol(
        |r, w| serve_claude_history(r, w),
        "claude",
        json!({ "filePath": "/tmp/claude.jsonl", "mode": "chat", "emitLine": false }),
        &claude_bytes,
        3,
    );
    let claude_events = collect_events(&claude_res, "claudeBatch");
    assert_eq!(claude_events.len(), 2);
    assert_eq!(claude_events[0]["offset"], 0);
    assert_eq!(
        claude_events[0]["message"]["blocks"][0]["text"],
        "bad \u{FFFD}\u{FFFD}中"
    );
    assert_eq!(claude_events[1]["offset"], line2_end);
    assert_eq!(claude_events[1]["message"]["timestamp"], 100_000);
    assert!(line1_len < line2_end);
    assert_eq!(
        done_total_bytes(&claude_res, "claudeHistoryDone"),
        claude_bytes.len() as u64
    );

    // OMP: truncated 3-byte UTF-8 + broken line + missing id/timestamp + truncated EOF
    let mut omp_bytes = Vec::new();
    omp_bytes.extend_from_slice(
        br#"{"type":"message","message":{"role":"user","content":[{"type":"text","text":"hi "#,
    );
    omp_bytes.extend_from_slice(&[0xe4, 0xb8]);
    omp_bytes.extend_from_slice(br#""}]}}"#);
    omp_bytes.push(b'\n');
    omp_bytes.extend_from_slice(b"{not-json}\n");
    let omp_line3_offset = omp_bytes.len() as u64;
    omp_bytes.extend_from_slice(
        br#"{"type":"message","timestamp":"not-a-date","message":{"role":"assistant","content":[{"type":"text","text":"recovered"}]}}"#,
    );
    omp_bytes.push(b'\n');
    omp_bytes.extend_from_slice(br#"{"type":"compaction","id":"c"#);

    let omp_res = run_jsonl_protocol(
        |r, w| serve_omp_history(r, w),
        "omp",
        json!({ "filePath": "/tmp/omp.jsonl", "emitLine": false }),
        &omp_bytes,
        5,
    );
    let omp_events = collect_events(&omp_res, "ompBatch");
    assert_eq!(omp_events.len(), 2);
    assert_eq!(omp_events[0]["offset"], 0);
    assert_eq!(omp_events[0]["message"]["blocks"][0]["text"], "hi \u{FFFD}");
    assert_eq!(omp_events[1]["offset"], omp_line3_offset);
    assert!(omp_events[1]["message"]["timestamp"].is_null());
    assert_eq!(
        done_total_bytes(&omp_res, "ompHistoryDone"),
        omp_bytes.len() as u64
    );

    // Grok: invalid UTF-8 + broken line + out-of-order timestamps + truncated EOF
    let mut grok_bytes = Vec::new();
    grok_bytes.extend_from_slice(br#"{"type":"user","timestamp":2000,"content":"x"#);
    grok_bytes.extend_from_slice(&[0x80]);
    grok_bytes.extend_from_slice(br#"y"}"#);
    grok_bytes.push(b'\n');
    grok_bytes.extend_from_slice(br#"{"type":"assistant","content":[}"#);
    grok_bytes.push(b'\n');
    let grok_line3_offset = grok_bytes.len() as u64;
    grok_bytes.extend_from_slice(
        br#"{"type":"assistant","id":"g2","timestamp":1000,"content":"earlier"}"#,
    );
    grok_bytes.push(b'\n');
    grok_bytes.extend_from_slice(br#"{"type":"reasoning","text":"cut"#);

    let grok_res = run_jsonl_protocol(
        |r, w| serve_grok_history(r, w),
        "grok",
        json!({ "filePath": "/tmp/grok.jsonl", "emitLine": false }),
        &grok_bytes,
        7,
    );
    let grok_events = collect_events(&grok_res, "grokBatch");
    assert_eq!(grok_events.len(), 2);
    assert_eq!(grok_events[0]["message"]["blocks"][0]["text"], "x\u{FFFD}y");
    assert_eq!(grok_events[1]["offset"], grok_line3_offset);
    assert_eq!(grok_events[1]["message"]["timestamp"], 1_000_000);
    assert_eq!(
        done_total_bytes(&grok_res, "grokHistoryDone"),
        grok_bytes.len() as u64
    );

    // Antigravity: unclosed <USER_REQUEST> + invalid UTF-8 + missing step_index + truncated EOF
    let mut ag_bytes = Vec::new();
    ag_bytes.extend_from_slice(
        br#"{"step_index":0,"source":"USER_EXPLICIT","type":"USER_INPUT","content":"<USER_REQUEST>unclosed "#,
    );
    ag_bytes.extend_from_slice(&[0xc3, 0x28]);
    ag_bytes.extend_from_slice(br#""}"#);
    ag_bytes.push(b'\n');
    ag_bytes.extend_from_slice(
        br#"{"source":"MODEL","type":"PLANNER_RESPONSE","content":"missing step_index"}"#,
    );
    ag_bytes.push(b'\n');
    let ag_line3_offset = ag_bytes.len() as u64;
    ag_bytes.extend_from_slice(
        br#"{"step_index":"2","source":"MODEL","type":"PLANNER_RESPONSE","content":"ok"}"#,
    );
    ag_bytes.push(b'\n');
    ag_bytes.extend_from_slice(br#"{"step_index":3,"source":"MODEL""#);

    let ag_res = run_jsonl_protocol(
        |r, w| serve_antigravity_history(r, w),
        "antigravity",
        json!({ "emitLine": false }),
        &ag_bytes,
        4,
    );
    let ag_events = collect_events(&ag_res, "antigravityBatch");
    assert_eq!(ag_events.len(), 2);
    assert_eq!(ag_events[0]["recordId"], "step:0");
    assert_eq!(
        ag_events[0]["message"]["blocks"][0]["text"],
        "<USER_REQUEST>unclosed \u{FFFD}("
    );
    assert_eq!(ag_events[1]["offset"], ag_line3_offset);
    assert_eq!(ag_events[1]["recordId"], "step:2");
    assert_eq!(
        done_total_bytes(&ag_res, "antigravityHistoryDone"),
        ag_bytes.len() as u64
    );
}

fn run_oversized_jsonl_protocol<F>(
    serve: F,
    prefix: &str,
    start_payload: Value,
    payload: &[u8],
) -> Vec<Value>
where
    F: FnOnce(Cursor<Vec<u8>>, &mut Vec<u8>) -> Result<(), tavro_history::HistoryError>,
{
    let mut input = Vec::new();
    input.extend_from_slice(format!("@{prefix}_start {start_payload}\n").as_bytes());
    let cmd = format!("@{prefix}_chunk");
    for chunk in payload.chunks(1024 * 1024) {
        push_chunk(&mut input, &cmd, chunk);
    }
    let mut output = Vec::new();
    serve(Cursor::new(input), &mut output).expect("protocol succeeds");
    String::from_utf8(output)
        .expect("utf8 output")
        .lines()
        .map(|line| serde_json::from_str(line).expect("json response"))
        .collect()
}

#[test]
fn jsonl_providers_reject_oversized_single_line_over_16mib() {
    let mut oversized = br#"{"type":"user","message":{"role":"user","content":""#.to_vec();
    oversized.resize(16 * 1024 * 1024 + 128, b'a');
    oversized.extend_from_slice(br#""}}"#);
    oversized.push(b'\n');

    let claude_res = run_oversized_jsonl_protocol(
        |r, w| serve_claude_history(r, w),
        "claude",
        json!({ "filePath": "/tmp/big.jsonl", "mode": "chat", "emitLine": false }),
        &oversized,
    );
    let omp_res = run_oversized_jsonl_protocol(
        |r, w| serve_omp_history(r, w),
        "omp",
        json!({ "filePath": "/tmp/big.jsonl", "emitLine": false }),
        &oversized,
    );
    let grok_res = run_oversized_jsonl_protocol(
        |r, w| serve_grok_history(r, w),
        "grok",
        json!({ "filePath": "/tmp/big.jsonl", "emitLine": false }),
        &oversized,
    );
    let ag_res = run_oversized_jsonl_protocol(
        |r, w| serve_antigravity_history(r, w),
        "antigravity",
        json!({ "emitLine": false }),
        &oversized,
    );

    for (res, err_kind) in [
        (claude_res, "claudeError"),
        (omp_res, "ompError"),
        (grok_res, "grokError"),
        (ag_res, "antigravityError"),
    ] {
        let err = res
            .iter()
            .find(|r| r.get("kind").and_then(Value::as_str) == Some(err_kind))
            .expect("oversized line must fail closed");
        assert!(
            err["message"]
                .as_str()
                .unwrap_or_default()
                .contains("16777216")
        );
    }
}

#[test]
fn opencode_and_hermes_sqlite_recover_from_corrupt_utf8_blobs_null_timestamps_and_cycles() {
    let dir = tempdir().expect("tempdir");

    // 1. OpenCode v1 with invalid UTF-8 BLOB in data & directory, float/NULL timestamps, truncated JSON
    let oc_db = dir.path().join("opencode.db");
    {
        let conn = Connection::open(&oc_db).expect("open opencode");
        conn.execute_batch(
            "CREATE TABLE session (id TEXT PRIMARY KEY, directory BLOB);
             CREATE TABLE message (id TEXT PRIMARY KEY, session_id TEXT, time_created, time_updated, data BLOB);
             CREATE TABLE part (id TEXT PRIMARY KEY, message_id TEXT, session_id TEXT, time_updated, data BLOB);",
        )
        .expect("schema");
        conn.execute(
            "INSERT INTO session (id, directory) VALUES ('s1', ?1)",
            [&[0x2f, 0x74, 0x6d, 0x70, 0x2f, 0xff][..]],
        )
        .expect("session");
        let mut msg1 = br#"{"role":"user","text":"bad "#.to_vec();
        msg1.extend_from_slice(&[0xff, 0xfe]);
        msg1.extend_from_slice(br#""}"#);
        conn.execute(
            "INSERT INTO message (id, session_id, time_created, time_updated, data) VALUES ('m1', 's1', 100.5, NULL, ?1)",
            [&msg1[..]],
        )
        .expect("m1");
        conn.execute(
            "INSERT INTO part (id, message_id, session_id, time_updated, data) VALUES ('p1', 'm1', 's1', NULL, ?1)",
            [br#"{"type":"text","text":"hello"}"#.as_slice()],
        )
        .expect("p1");
        conn.execute(
            "INSERT INTO message (id, session_id, time_created, time_updated, data) VALUES ('m2', 's1', 50, 50, ?1)",
            [br#"{"role":"assistant""#.as_slice()],
        )
        .expect("m2");
    }

    let req = format!(
        "{}\n{}\n",
        json!({ "kind": "signal", "dbPath": oc_db, "sessionId": "s1", "agent": "opencode" }),
        json!({ "kind": "page", "dbPath": oc_db, "sessionId": "s1", "agent": "opencode", "limit": 10 })
    );
    let mut out = Vec::new();
    serve_opencode_history(Cursor::new(req.as_bytes()), &mut out).expect("opencode protocol");
    let responses: Vec<Value> = String::from_utf8(out)
        .unwrap()
        .lines()
        .map(|l| serde_json::from_str(l).unwrap())
        .collect();
    assert_eq!(responses[0]["kind"], "opencodeSignal");
    assert_eq!(responses[0]["signal"]["messageCount"], 2);
    assert_eq!(responses[1]["kind"], "opencodePage");
    assert_eq!(responses[1]["page"]["items"].as_array().unwrap().len(), 1);
    assert_eq!(responses[1]["page"]["forkTip"].as_array().unwrap().len(), 2);

    // 2. Hermes with cycle in parent_session_id, invalid UTF-8 BLOB content, and 64 KiB UTF-16 truncation
    let hermes_db = dir.path().join("hermes.db");
    {
        let conn = Connection::open(&hermes_db).expect("open hermes");
        conn.execute_batch(
            "CREATE TABLE sessions (
                id TEXT PRIMARY KEY,
                parent_session_id TEXT,
                end_reason TEXT,
                started_at REAL
             );
             CREATE TABLE messages (
                id INTEGER PRIMARY KEY,
                session_id TEXT,
                role TEXT,
                content BLOB,
                reasoning BLOB,
                tool_calls TEXT,
                tool_call_id TEXT,
                timestamp REAL
             );",
        )
        .expect("hermes schema");
        conn.execute(
            "INSERT INTO sessions (id, parent_session_id, end_reason, started_at) VALUES ('h1', 'h2', 'compression', 10.0)",
            [],
        )
        .unwrap();
        conn.execute(
            "INSERT INTO sessions (id, parent_session_id, end_reason, started_at) VALUES ('h2', 'h1', 'compression', 20.0)",
            [],
        )
        .unwrap();
        let mut bad_blob = b"hello ".to_vec();
        bad_blob.extend_from_slice(&[0xff, 0xfe]);
        conn.execute(
            "INSERT INTO messages (id, session_id, role, content, tool_calls, timestamp) VALUES (1, 'h1', 'user', ?1, '{bad-json', 100.0)",
            [&bad_blob[..]],
        )
        .unwrap();
        let huge = "😀".repeat(40_000);
        conn.execute(
            "INSERT INTO messages (id, session_id, role, content, timestamp) VALUES (2, 'h1', 'assistant', ?1, 50.0)",
            [&huge],
        )
        .unwrap();
    }
    let hermes_msgs = read_hermes_chat_transcript(&hermes_db, "h1")
        .expect("hermes read")
        .expect("session exists");
    assert_eq!(hermes_msgs.len(), 2);
    let first_json = serde_json::to_value(&hermes_msgs[0]).unwrap();
    assert_eq!(first_json["blocks"][0]["text"], "hello \u{FFFD}\u{FFFD}");
    let second_json = serde_json::to_value(&hermes_msgs[1]).unwrap();
    let truncated_text = second_json["blocks"][0]["text"].as_str().unwrap();
    assert!(truncated_text.encode_utf16().count() <= 64 * 1024);
}

#[test]
fn journal_power_loss_cursor_recovery_and_fts_cross_platform_cwd_key() {
    let dir = tempdir().expect("tempdir");

    // 1. Journal incremental cursor recovery after partial/corrupt row & epoch replacement
    let journal_db = dir.path().join("journal.db");
    let store = JournalStore::open(&journal_db).expect("open journal");
    store
        .publish_session_epoch("s1", "ws1", "context-v1:old")
        .expect("publish epoch");
    store
        .insert_rows_batch(
            "s1",
            &[
                JournalRowInsertInput {
                    epoch: "context-v1:old".into(),
                    seq: 1,
                    ts: 100,
                    saved_at: Some(100),
                    row_json: json!({
                        "v": 2, "kind": "item", "epoch": "context-v1:old", "seq": 1, "fence": 1, "ts": 100,
                        "itemId": "r1", "revision": 1, "body": { "kind": "message", "role": "user", "text": "ok" }
                    }).to_string(),
                },
                JournalRowInsertInput {
                    epoch: "context-v1:old".into(),
                    seq: 3, // gap at seq 2 simulating crash
                    ts: 102,
                    saved_at: Some(102),
                    row_json: json!({
                        "v": 2, "kind": "item", "epoch": "context-v1:old", "seq": 3, "fence": 1, "ts": 102,
                        "itemId": "r3", "revision": 1, "body": { "kind": "message", "role": "user", "text": "after gap" }
                    }).to_string(),
                },
            ],
        )
        .expect("append rows");

    let verification = verify_journal_epoch(store.connection(), "s1", None).expect("verify epoch");
    assert!(verification.damage.is_some());

    let stale_resume = resolve_journal_resume(
        &JournalCursorRange {
            epoch: "context-v1:old".into(),
            oldest_sequence: 3,
            last_sequence: 3,
        },
        &JournalCursor {
            epoch: "context-v1:old".into(),
            sequence: 1,
        },
    );
    assert!(matches!(stale_resume, tavro_history::JournalResume::Reset { .. }));

    store
        .replace_epoch_atomic(
            "s1",
            "ws1",
            "context-v1:new",
            &[JournalRowInsertInput {
                epoch: "context-v1:new".into(),
                seq: 1,
                ts: 200,
                saved_at: Some(200),
                row_json: json!({
                    "v": 2, "kind": "item", "epoch": "context-v1:new", "seq": 1, "fence": 1, "ts": 200,
                    "itemId": "r1", "revision": 1, "body": { "kind": "message", "role": "user", "text": "recovered" }
                }).to_string(),
            }],
            true,
        )
        .expect("atomic replace");
    let rows = read_journal_rows_after(store.connection(), "s1", "context-v1:new", 0, Some(10))
        .expect("read recovered rows");
    assert_eq!(rows.len(), 1);
    assert_eq!(rows[0].seq, 1);

    // 2. Cross-platform cwd_key & FTS5 search cursor corruption rejection
    assert_eq!(
        cwd_key(Some("C:\\Users\\Alice\\Repo\\")),
        cwd_key(Some("c:/users/alice/repo"))
    );
    assert_eq!(
        cwd_key(Some("\\\\wsl.localhost\\Ubuntu\\home\\Alice\\Repo\\")),
        cwd_key(Some("\\\\wsl$\\UBUNTU\\home\\Alice\\Repo"))
    );
    assert_ne!(
        cwd_key(Some("//wsl.localhost/Ubuntu/home/Alice/Repo")),
        cwd_key(Some("//wsl.localhost/Ubuntu/home/alice/repo"))
    );
    assert_eq!(
        cwd_key(Some("/Users/alice/Cafe\u{0301}")),
        cwd_key(Some("/Users/alice/Caf\u{00e9}"))
    );

    let search_db = dir.path().join("search.db");
    let mut index_store = SessionSearchIndexStore::open(&search_db, Some(64)).expect("open search index");
    let cand = SessionFileCandidate {
        agent: "claude".into(),
        file: SessionCandidateFile {
            path: "\\\\wsl.localhost\\Ubuntu\\home\\Alice\\Repo\\s.jsonl".into(),
            mtime_ms: 2_000.0,
            modified_at: Some("2026-12-14T00:00:00.000Z".into()),
            size_bytes: Some(128),
            dev: Some(1.0),
            ino: Some(2.0),
        },
    };
    assert!(index_store.begin_write(1, cand, WriteMode::Replace, 0).unwrap());
    let messages = vec![TranscriptMessage {
        role: "user".into(),
        text: "cross platform wsl path recovery token".into(),
        timestamp: Some("2026-12-14T00:00:00.000Z".into()),
        text_truncated: false,
    }];
    let identity = TranscriptSessionIdentity {
        session_id: "sess-win".into(),
        title: Some("Windows WSL Session".into()),
        cwd: Some("\\\\wsl.localhost\\Ubuntu\\home\\Alice\\Repo".into()),
        created_at: Some("2026-12-14T00:00:00.000Z".into()),
        updated_at: Some("2026-12-14T00:00:00.000Z".into()),
    };
    assert!(index_store.add_messages(1, &messages, Some(&identity)).unwrap().accepted);
    assert!(
        index_store
            .finish_write(
                1,
                &TranscriptReadOutcome {
                    byte_offset: 128,
                    prefix_hash: Some("p1".into()),
                    session: Some(AiVaultSessionRecord {
                        agent: "claude".into(),
                        session_id: "sess-win".into(),
                        file_path: "\\\\wsl.localhost\\Ubuntu\\home\\Alice\\Repo\\s.jsonl".into(),
                        codex_home: None,
                        title: "Windows WSL Session".into(),
                        cwd: Some("\\\\wsl.localhost\\Ubuntu\\home\\Alice\\Repo".into()),
                        branch: Some("main".into()),
                        created_at: Some("2026-12-14T00:00:00.000Z".into()),
                        updated_at: Some("2026-12-14T00:00:00.000Z".into()),
                        modified_at: Some("2026-12-14T00:00:00.000Z".into()),
                        message_count: 1,
                        resume_command: "claude --resume sess-win".into(),
                    }),
                },
                None,
                true,
            )
            .unwrap()
            .accepted
    );

    let engine = SessionSearchEngine::open(&search_db, None, None).expect("open search engine");
    let found = engine
        .search(&SessionSearchRequest {
            query: "recovery".into(),
            limit: Some(10),
            cursor: None,
            scope: Some(SessionSearchScope::All),
            filters: Some(SessionSearchFilters {
                agents: None,
                scope_paths: Some(vec!["\\\\wsl$\\UBUNTU\\home\\Alice\\Repo".into()]),
                since: None,
                sort: Some(SessionSearchSort::Relevance),
            }),
        })
        .expect("search by wsl alias");
    assert_eq!(found.hits.len(), 1);
    assert_eq!(found.hits[0].session_id, "sess-win");

    let bad_cursor = engine.search(&SessionSearchRequest {
        query: "recovery".into(),
        limit: Some(10),
        cursor: Some("ss2.!!!corrupt-base64!!!".into()),
        scope: Some(SessionSearchScope::All),
        filters: None,
    });
    assert!(bad_cursor.is_err());
    let _ = SessionSearchSort::Newest;
}
