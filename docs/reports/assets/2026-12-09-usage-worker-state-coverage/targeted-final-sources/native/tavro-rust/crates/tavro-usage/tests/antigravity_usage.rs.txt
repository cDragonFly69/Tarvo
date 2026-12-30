use rusqlite::Connection;
use serde_json::{Value, json};
use std::collections::HashMap;
use tavro_usage::{
    PendingAntigravityDatabase, read_antigravity_database, resolve_antigravity_candidates,
    scan_antigravity_journal, serve_antigravity_usage,
};
use tempfile::tempdir;

fn decode_base64(input: &str) -> Vec<u8> {
    fn val(b: u8) -> u8 {
        match b {
            b'A'..=b'Z' => b - b'A',
            b'a'..=b'z' => b - b'a' + 26,
            b'0'..=b'9' => b - b'0' + 52,
            b'+' => 62,
            b'/' => 63,
            _ => panic!("invalid base64 char {b}"),
        }
    }
    let bytes: Vec<u8> = input.bytes().filter(|b| !b.is_ascii_whitespace()).collect();
    let (chunks, remainder) = bytes.as_chunks::<4>();
    assert!(remainder.is_empty());
    let mut out = Vec::with_capacity(chunks.len() * 3);
    for chunk in chunks {
        let a = val(chunk[0]);
        let b = val(chunk[1]);
        out.push((a << 2) | (b >> 4));
        if chunk[2] != b'=' {
            let c = val(chunk[2]);
            out.push((b << 4) | (c >> 2));
            if chunk[3] != b'=' {
                let d = val(chunk[3]);
                out.push((c << 6) | d);
            }
        }
    }
    out
}

fn canonical(value: Value) -> Value {
    match value {
        Value::Array(items) => Value::Array(items.into_iter().map(canonical).collect()),
        Value::Object(map) => {
            let mut entries: Vec<(String, Value)> = map.into_iter().collect();
            entries.sort_by(|a, b| a.0.cmp(&b.0));
            let mut out = serde_json::Map::new();
            for (k, v) in entries {
                out.insert(k, canonical(v));
            }
            Value::Object(out)
        }
        other => other,
    }
}

fn canonical_db_data(data: &Option<tavro_usage::AntigravityDatabaseData>) -> Value {
    match data {
        None => Value::Null,
        Some(d) => {
            let mut models = serde_json::Map::new();
            for (id, model) in &d.models {
                models.insert(
                    id.to_string(),
                    match model {
                        Some(m) => Value::String(m.clone()),
                        None => Value::Null,
                    },
                );
            }
            canonical(json!({
                "candidates": d.candidates,
                "models": models,
            }))
        }
    }
}

#[test]
fn matches_frozen_baseline_external_databases_and_cross_db_merge() {
    let fixture_text = include_str!("fixtures/antigravity-usage.json");
    let fixture: Value = serde_json::from_str(fixture_text).expect("valid fixture json");
    let fallback_ms = fixture["fallbackMs"].as_f64().unwrap();
    let blobs = &fixture["externalBlobs"];
    let dir = tempdir().unwrap();

    // Build db1
    let db1_path = dir.path().join("session-alpha.db");
    {
        let conn = Connection::open(&db1_path).unwrap();
        conn.execute_batch(
            "CREATE TABLE gen_metadata(idx INTEGER, data BLOB);
             CREATE TABLE steps(idx INTEGER, metadata BLOB);
             CREATE TABLE trajectory_metadata_blob(data BLOB);",
        )
        .unwrap();
        for row in blobs["db1"]["genMetadata"].as_array().unwrap() {
            let idx = row["idx"].as_i64().unwrap();
            let bytes = decode_base64(row["dataBase64"].as_str().unwrap());
            conn.execute("INSERT INTO gen_metadata VALUES (?, ?)", (idx, bytes))
                .unwrap();
        }
        for row in blobs["db1"]["trajectoryBlobs"].as_array().unwrap() {
            let bytes = decode_base64(row.as_str().unwrap());
            conn.execute("INSERT INTO trajectory_metadata_blob VALUES (?)", (bytes,))
                .unwrap();
        }
        for row in blobs["db1"]["steps"].as_array().unwrap() {
            let idx = row["idx"].as_i64().unwrap();
            let bytes = row["dataBase64"].as_str().map(decode_base64);
            conn.execute("INSERT INTO steps VALUES (?, ?)", (idx, bytes))
                .unwrap();
        }
    }

    // Build db2
    let db2_path = dir.path().join("session-beta.db");
    {
        let conn = Connection::open(&db2_path).unwrap();
        conn.execute_batch("CREATE TABLE steps(idx INTEGER, metadata BLOB);")
            .unwrap();
        for row in blobs["db2"]["steps"].as_array().unwrap() {
            let idx = row["idx"].as_i64().unwrap();
            let bytes = decode_base64(row["dataBase64"].as_str().unwrap());
            conn.execute("INSERT INTO steps VALUES (?, ?)", (idx, bytes))
                .unwrap();
        }
    }

    // Build db3
    let db3_path = dir.path().join("session-gamma.db");
    {
        let conn = Connection::open(&db3_path).unwrap();
        conn.execute_batch("CREATE TABLE steps(idx INTEGER, metadata BLOB);")
            .unwrap();
        for row in blobs["db3"]["steps"].as_array().unwrap() {
            let idx = row["idx"].as_i64().unwrap();
            let bytes = decode_base64(row["dataBase64"].as_str().unwrap());
            conn.execute("INSERT INTO steps VALUES (?, ?)", (idx, bytes))
                .unwrap();
        }
    }

    // Build db4 (unrelated table -> None)
    let db4_path = dir.path().join("session-empty.db");
    {
        let conn = Connection::open(&db4_path).unwrap();
        conn.execute_batch("CREATE TABLE unrelated(id INTEGER);")
            .unwrap();
    }

    let db1_data = read_antigravity_database(&db1_path, "session-alpha", fallback_ms).unwrap();
    let db2_data = read_antigravity_database(&db2_path, "session-beta", fallback_ms).unwrap();
    let db3_data = read_antigravity_database(&db3_path, "session-gamma", fallback_ms).unwrap();
    let db4_data = read_antigravity_database(&db4_path, "session-empty", fallback_ms).unwrap();

    assert_eq!(canonical_db_data(&db1_data), fixture["expected"]["db1Data"]);
    assert_eq!(canonical_db_data(&db2_data), fixture["expected"]["db2Data"]);
    assert_eq!(canonical_db_data(&db3_data), fixture["expected"]["db3Data"]);
    assert_eq!(canonical_db_data(&db4_data), fixture["expected"]["db4Data"]);

    let merged = resolve_antigravity_candidates(vec![
        PendingAntigravityDatabase {
            root: "<TMP>/convA".into(),
            path: "<TMP>/convA/session-alpha.db".into(),
            data: db1_data.unwrap(),
        },
        PendingAntigravityDatabase {
            root: "<TMP>/convB".into(),
            path: "<TMP>/convB/session-beta.db".into(),
            data: db2_data.unwrap(),
        },
        PendingAntigravityDatabase {
            root: "<TMP>/convB".into(),
            path: "<TMP>/convB/session-gamma.db".into(),
            data: db3_data.unwrap(),
        },
    ]);
    assert_eq!(
        canonical(serde_json::to_value(&merged).unwrap()),
        fixture["expected"]["mergedFiles"]
    );
}

#[test]
fn matches_frozen_baseline_journal_scan_and_incremental_reuse() {
    let fixture_text = include_str!("fixtures/antigravity-usage.json");
    let fixture: Value = serde_json::from_str(fixture_text).expect("valid fixture json");
    let dir = tempdir().unwrap();
    let db_path = dir.path().join("agent-session-domain.db");

    {
        let conn = Connection::open(&db_path).unwrap();
        conn.execute_batch(
            "CREATE TABLE agent_session_records(session_id TEXT, record_json TEXT);
             CREATE TABLE journal_chat_state(session_id TEXT, epoch TEXT, last_sequence INTEGER);
             CREATE TABLE journal_items(session_id TEXT, item_id TEXT, revision INTEGER, kind TEXT, root INTEGER, payload_json TEXT);",
        )
        .unwrap();
        conn.execute(
            "INSERT INTO agent_session_records VALUES (?, ?)",
            ("s-agy-1", r#"{"provider":"antigravity"}"#),
        )
        .unwrap();
        conn.execute(
            "INSERT INTO agent_session_records VALUES (?, ?)",
            ("s-claude-ignored", r#"{"provider":"claude"}"#),
        )
        .unwrap();
        conn.execute(
            "INSERT INTO journal_chat_state VALUES (?, ?, ?)",
            ("s-agy-1", "ep-1", 4i64),
        )
        .unwrap();

        let long_model = format!("model-{}", "x".repeat(260));
        let rows: Vec<(&str, &str, i64, &str, i64, String)> = vec![
            (
                "s-agy-1",
                "turn-1",
                1,
                "turn",
                1,
                json!({
                    "body": {
                        "kind": "turn",
                        "state": "completed",
                        "completedAt": 1796644800000i64,
                        "tokenUsage": {
                            "scope": "turn",
                            "model": "old-model",
                            "tokens": { "inputTokens": 10, "cacheReadInputTokens": 1, "cacheCreationInputTokens": 2, "outputTokens": 3 }
                        }
                    }
                })
                .to_string(),
            ),
            (
                "s-agy-1",
                "turn-1",
                2,
                "turn",
                1,
                json!({
                    "body": {
                        "kind": "turn",
                        "state": "completed",
                        "completedAt": 1796644800000i64,
                        "tokenUsage": {
                            "scope": "turn",
                            "model": long_model,
                            "tokens": { "inputTokens": 100, "cacheReadInputTokens": 20, "cacheCreationInputTokens": 10, "outputTokens": 5 }
                        }
                    }
                })
                .to_string(),
            ),
            (
                "s-agy-1",
                "turn-missing-scope",
                1,
                "turn",
                1,
                json!({
                    "observedAt": 1796645100000i64,
                    "body": {
                        "kind": "turn",
                        "state": "interrupted",
                        "tokenUsage": {
                            "scope": "last-request",
                            "model": "gemini-3.1-pro",
                            "tokens": { "inputTokens": 50, "cacheReadInputTokens": 0, "cacheCreationInputTokens": 0, "outputTokens": 5 }
                        }
                    }
                })
                .to_string(),
            ),
            (
                "s-agy-1",
                "turn-unverifiable",
                1,
                "turn",
                1,
                json!({
                    "observedAt": 1796645400000i64,
                    "body": {
                        "kind": "turn",
                        "state": "unverifiable",
                        "contextUsage": { "used": { "tokens": 999999 } }
                    }
                })
                .to_string(),
            ),
            (
                "s-agy-1",
                "turn-running-ignored",
                1,
                "turn",
                1,
                json!({
                    "observedAt": 1796645700000i64,
                    "body": { "kind": "turn", "state": "running" }
                })
                .to_string(),
            ),
            (
                "s-agy-1",
                "turn-nonroot-ignored",
                1,
                "turn",
                0,
                json!({
                    "observedAt": 1796645760000i64,
                    "body": { "kind": "turn", "state": "completed" }
                })
                .to_string(),
            ),
            (
                "s-agy-1",
                "turn-negative-token",
                1,
                "turn",
                1,
                json!({
                    "observedAt": 1796645820000i64,
                    "body": {
                        "kind": "turn",
                        "state": "completed",
                        "tokenUsage": {
                            "scope": "turn",
                            "tokens": { "inputTokens": 10, "cacheReadInputTokens": 0, "cacheCreationInputTokens": 0, "outputTokens": -1 }
                        }
                    }
                })
                .to_string(),
            ),
        ];
        for (sid, iid, rev, kind, root, payload) in rows {
            conn.execute(
                "INSERT INTO journal_items VALUES (?, ?, ?, ?, ?, ?)",
                (sid, iid, rev, kind, root, payload),
            )
            .unwrap();
        }
    }

    let first = scan_antigravity_journal(&db_path, &HashMap::new()).unwrap();
    assert_eq!(first.updated_sessions.len(), 1);
    assert_eq!(first.reused_session_ids.len(), 0);
    assert_eq!(
        canonical(serde_json::to_value(&first.updated_sessions[0].events).unwrap()),
        fixture["expected"]["journalScanResult"]["events"]
    );

    // Incremental reuse when stamp matches
    let mut known = HashMap::new();
    known.insert(
        first.updated_sessions[0].session_id.clone(),
        first.updated_sessions[0].stamp.clone(),
    );
    let second = scan_antigravity_journal(&db_path, &known).unwrap();
    assert_eq!(second.updated_sessions.len(), 0);
    assert_eq!(second.reused_session_ids, vec!["s-agy-1".to_string()]);
}

#[test]
fn rejects_corrupted_and_truncated_protobuf_and_isolates_db_errors_in_protocol() {
    let dir = tempdir().unwrap();
    let bad_cases: &[(&str, &[u8])] = &[
        ("truncated-varint.db", &[0x80]),
        ("truncated-bytes.db", &[0x4a, 0x05, 0x01, 0x02]),
        ("unsupported-wire.db", &[0x0b]), // field 1, wire type 3
        (
            "invalid-utf8.db",
            &[0x4a, 0x06, 0x10, 0x05, 0x5a, 0x02, 0xff, 0xfe],
        ),
    ];

    for (name, blob) in bad_cases {
        let path = dir.path().join(name);
        let conn = Connection::open(&path).unwrap();
        conn.execute_batch("CREATE TABLE steps(idx INTEGER, metadata BLOB);")
            .unwrap();
        conn.execute("INSERT INTO steps VALUES (0, ?)", (blob,))
            .unwrap();
        assert!(
            read_antigravity_database(&path, "bad", 1_000.0).is_err(),
            "expected error for {name}"
        );
    }

    // Protocol isolates bad DB (ok: false) while succeeding on sibling empty DB
    let empty_path = dir.path().join("empty.db");
    {
        let conn = Connection::open(&empty_path).unwrap();
        conn.execute_batch("CREATE TABLE unrelated(id INTEGER);")
            .unwrap();
    }
    let bad_path = dir.path().join("truncated-varint.db");
    let req = format!(
        "{}\n{}\n",
        json!({
            "op": "readDb",
            "index": 0,
            "root": "/r",
            "path": bad_path,
            "sessionId": "bad",
            "fallbackTimestamp": 1000.0,
            "returnCacheData": true
        }),
        json!({
            "op": "readDb",
            "index": 1,
            "root": "/r",
            "path": empty_path,
            "sessionId": "empty",
            "fallbackTimestamp": 1000.0,
            "returnCacheData": true
        }),
    );
    let mut out = Vec::new();
    serve_antigravity_usage(req.as_bytes(), &mut out).unwrap();
    let resp: Value = serde_json::from_slice(&out).unwrap();
    assert_eq!(resp["kind"], "external");
    assert_eq!(resp["readResults"][0]["ok"], false);
    assert_eq!(resp["readResults"][1]["ok"], true);
    assert!(resp["readResults"][1]["data"].is_null());

    let start = "{\"op\":\"externalStart\",\"encoding\":\"compact-v1\"}\n";
    let mut compact_out = Vec::new();
    serve_antigravity_usage(format!("{start}{req}").as_bytes(), &mut compact_out).unwrap();
    let compact: Value = serde_json::from_slice(&compact_out).unwrap();
    assert_eq!(compact["encoding"], "compact-v1");
    assert_eq!(compact["readResults"], resp["readResults"]);
    assert_eq!(compact["files"], json!([]));

    // A failed request must not publish bytes before the input has been accepted.
    for suffix in [
        "{\"op\":\"readDb\"",
        "{\"op\":\"journalStart\",\"dbPath\":\"ignored\"}\n",
        start,
    ] {
        let mut partial = Vec::new();
        assert!(
            serve_antigravity_usage(format!("{start}{suffix}").as_bytes(), &mut partial).is_err()
        );
        assert!(partial.is_empty());
    }

    // Truncated request frame without trailing newline is rejected
    let mut err_out = Vec::new();
    assert!(serve_antigravity_usage(&b"{\"op\":\"journalStart\""[..], &mut err_out).is_err());
}
