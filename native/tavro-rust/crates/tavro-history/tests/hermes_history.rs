use rusqlite::Connection;
use std::io::Cursor;
use tavro_history::{has_hermes_session, read_hermes_chat_transcript, serve_hermes_history};

fn temp_db_path(name: &str) -> std::path::PathBuf {
    let dir = std::env::temp_dir().join(format!("tavro-hermes-test-{name}-{}", std::process::id()));
    let _ = std::fs::create_dir_all(&dir);
    dir.join("state.db")
}

#[test]
fn minimal_schema_and_multimodal_tool_decoding() {
    let db_path = temp_db_path("minimal");
    let _ = std::fs::remove_file(&db_path);
    let conn = Connection::open(&db_path).unwrap();
    conn.execute_batch(
        "
        CREATE TABLE sessions (
            id TEXT PRIMARY KEY,
            parent_session_id TEXT,
            started_at REAL NOT NULL
        );
        CREATE TABLE messages (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            session_id TEXT NOT NULL,
            role TEXT NOT NULL,
            content TEXT,
            timestamp REAL NOT NULL
        );
        INSERT INTO sessions (id, parent_session_id, started_at) VALUES ('s1', NULL, 100.0);
        INSERT INTO messages (session_id, role, content, timestamp) VALUES
            ('s1', 'user', 'hello', 101.0),
            ('s1', 'assistant', 'world', 102.0);
        ",
    )
    .unwrap();
    drop(conn);

    assert!(has_hermes_session(&db_path, "s1").unwrap());
    assert!(!has_hermes_session(&db_path, "missing").unwrap());

    let msgs = read_hermes_chat_transcript(&db_path, "s1")
        .unwrap()
        .expect("session should exist");
    assert_eq!(msgs.len(), 2);
    assert_eq!(msgs[0].id, "s1:1");
    assert_eq!(msgs[0].role, "user");
    assert_eq!(msgs[1].id, "s1:2");
    assert_eq!(msgs[1].role, "assistant");

    let _ = std::fs::remove_dir_all(db_path.parent().unwrap());
}

#[test]
fn full_schema_compression_lineage_dedup_and_protocol() {
    let db_path = temp_db_path("full");
    let _ = std::fs::remove_file(&db_path);
    let conn = Connection::open(&db_path).unwrap();
    conn.execute_batch(
        "
        CREATE TABLE state_meta (key TEXT PRIMARY KEY, value TEXT);
        CREATE TABLE sessions (
            id TEXT PRIMARY KEY,
            parent_session_id TEXT,
            started_at REAL NOT NULL,
            source TEXT,
            session_key TEXT,
            model TEXT,
            model_config TEXT,
            cwd TEXT,
            title TEXT,
            ended_at REAL,
            end_reason TEXT,
            last_activity_at REAL,
            hidden INTEGER DEFAULT 0,
            archived INTEGER DEFAULT 0,
            transcript_revision INTEGER DEFAULT 0
        );
        CREATE TABLE messages (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            session_id TEXT NOT NULL,
            role TEXT NOT NULL,
            content TEXT,
            tool_calls TEXT,
            tool_call_id TEXT,
            reasoning TEXT,
            reasoning_content TEXT,
            timestamp REAL NOT NULL,
            active INTEGER DEFAULT 1,
            compacted INTEGER DEFAULT 0,
            display_order INTEGER,
            message_uid TEXT,
            display_metadata TEXT
        );
        INSERT INTO sessions (id, parent_session_id, started_at, end_reason) VALUES
            ('root-old', NULL, 10.0, 'session_reset'),
            ('root-cur', 'root-old', 20.0, 'compression'),
            ('cont-1', 'root-cur', 30.0, NULL);
        INSERT INTO state_meta (key, value) VALUES
            ('gateway.local_policy.v1:owner-1', '{\"session_id\":\"owner-1\",\"lineage\":[\"root-old\",\"root-cur\"]}');
        INSERT INTO messages (session_id, role, content, tool_calls, tool_call_id, reasoning, timestamp, active, compacted, display_order, message_uid, display_metadata) VALUES
            ('root-cur', 'user', 'hidden-model-only', NULL, NULL, NULL, 21.0, 1, 0, 1, 'u1', '{\"model_only\":true}'),
            ('root-cur', 'user', 'rewound', NULL, NULL, NULL, 22.0, 0, 0, 2, 'u2', NULL),
            ('root-cur', 'assistant', 'step-1', '[{\"id\":\"c1\",\"function\":{\"name\":\"bash\",\"arguments\":\"{\\\"cmd\\\":\\\"ls\\\"}\"}}]', NULL, 'thinking...', 23.0, 1, 0, 3, 'a1', NULL),
            ('cont-1', 'tool', 'ok', NULL, 'c1', NULL, 31.0, 1, 0, 4, 't1', NULL);
        ",
    )
    .unwrap();
    drop(conn);

    let req = serde_json::json!({
        "kind": "hermesHistory",
        "dbPath": db_path.to_string_lossy(),
        "sessionId": "owner-1"
    });
    let mut out = Vec::new();
    serve_hermes_history(Cursor::new(format!("{req}\n").into_bytes()), &mut out).unwrap();
    let parsed: serde_json::Value = serde_json::from_slice(&out).unwrap();
    assert_eq!(parsed["kind"], "hermesHistory");
    let msgs = parsed["messages"].as_array().unwrap();
    // root-cur assistant splits into reasoning + text + call:0, plus cont-1 tool = 4 messages
    assert_eq!(msgs.len(), 4);
    assert_eq!(msgs[0]["id"], "root-cur:3:reasoning");
    assert_eq!(msgs[0]["role"], "reasoning");
    assert_eq!(msgs[1]["id"], "root-cur:3:text");
    assert_eq!(msgs[1]["role"], "assistant");
    assert_eq!(msgs[2]["id"], "root-cur:3:call:0");
    assert_eq!(msgs[2]["blocks"][0]["type"], "tool-call");
    assert_eq!(msgs[2]["blocks"][0]["input"]["cmd"], "ls");
    assert_eq!(msgs[3]["id"], "cont-1:4");
    assert_eq!(msgs[3]["role"], "tool");
    assert_eq!(msgs[3]["blocks"][0]["callId"], "c1");

    let _ = std::fs::remove_dir_all(db_path.parent().unwrap());
}
