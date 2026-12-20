use rusqlite::Connection;
use serde_json::{Value, json};
use std::io::Cursor;
use tavro_history::serve_sqlite_history;

fn run_sqlite_req(req: Value) -> Value {
    let input = format!("{req}\n");
    let mut out = Vec::new();
    serve_sqlite_history(Cursor::new(input), &mut out).expect("serve_sqlite_history");
    let text = String::from_utf8(out).expect("utf8");
    let mut lines = text.lines();
    let first: Value = serde_json::from_str(lines.next().expect("result")).expect("json");
    let second: Value = serde_json::from_str(lines.next().expect("done")).expect("json");
    assert_eq!(second["kind"], "sqliteDone");
    first
}

#[test]
fn hermes_history_handles_compression_lineage_rewind_and_multimodal_content() {
    let dir = std::env::temp_dir().join(format!(
        "tavro-hermes-test-{}-{}",
        std::process::id(),
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .expect("time")
            .as_nanos()
    ));
    std::fs::create_dir_all(&dir).expect("mkdir");
    let db_path = dir.join("state.db");
    let conn = Connection::open(&db_path).expect("open");
    conn.execute_batch(
        "CREATE TABLE sessions (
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
            timestamp REAL NOT NULL,
            active INTEGER DEFAULT 1,
            compacted INTEGER DEFAULT 0,
            display_order INTEGER,
            message_uid TEXT
        );
        INSERT INTO sessions (id, parent_session_id, started_at, end_reason) VALUES ('s1', NULL, 100, 'compression');
        INSERT INTO sessions (id, parent_session_id, started_at) VALUES ('s2', 's1', 200);
        INSERT INTO messages (session_id, role, content, timestamp, active, compacted, display_order, message_uid)
          VALUES ('s1', 'user', char(0) || 'json:[{\"type\":\"text\",\"text\":\"hello\"},{\"type\":\"image_url\",\"image_url\":{\"url\":\"data:image/png;base64,AAA\"}}]', 101, 1, 0, 1, 'u1');
        INSERT INTO messages (session_id, role, content, timestamp, active, compacted, display_order, message_uid)
          VALUES ('s1', 'assistant', 'rewound', 102, 0, 0, 2, 'u2');
        INSERT INTO messages (session_id, role, content, reasoning, tool_calls, timestamp, active, compacted, display_order, message_uid)
          VALUES ('s2', 'assistant', 'done', 'thinking', '[{\"id\":\"c1\",\"function\":{\"name\":\"ls\",\"arguments\":\"{\\\"path\\\":\\\".\\\"}\"}}]', 201, 1, 0, 3, 'u3');",
    )
    .expect("seed");
    drop(conn);

    let db_str = db_path.to_string_lossy().to_string();
    let exists = run_sqlite_req(json!({
        "kind": "hermes-exists",
        "dbPath": db_str,
        "sessionId": "s1"
    }));
    assert_eq!(exists["kind"], "sqliteResult");
    assert_eq!(exists["value"]["exists"], true);

    let history = run_sqlite_req(json!({
        "kind": "hermes-history",
        "dbPath": db_str,
        "sessionId": "s1"
    }));
    assert_eq!(history["kind"], "sqliteResult");
    let msgs = history["value"].as_array().expect("messages");
    // u1 (user with text + [image]) + u3 split into reasoning, text, tool-call; u2 rewound hidden
    assert_eq!(msgs.len(), 4);
    assert_eq!(msgs[0]["role"], "user");
    assert_eq!(msgs[0]["blocks"][0]["text"], "hello");
    assert_eq!(msgs[0]["blocks"][1]["text"], "[image]");
    assert_eq!(msgs[1]["role"], "reasoning");
    assert_eq!(msgs[2]["role"], "assistant");
    assert_eq!(msgs[2]["blocks"][0]["text"], "done");
    assert_eq!(msgs[3]["blocks"][0]["type"], "tool-call");
    assert_eq!(msgs[3]["blocks"][0]["name"], "ls");

    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn opencode_v1_and_v2_signal_and_page_handle_pagination_and_omissions() {
    let dir = std::env::temp_dir().join(format!(
        "tavro-opencode-test-{}-{}",
        std::process::id(),
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .expect("time")
            .as_nanos()
    ));
    std::fs::create_dir_all(&dir).expect("mkdir");
    let db_path = dir.join("opencode.db");
    let conn = Connection::open(&db_path).expect("open");
    conn.execute_batch(
        "CREATE TABLE session (id TEXT PRIMARY KEY, directory TEXT);
         CREATE TABLE message (id TEXT PRIMARY KEY, session_id TEXT, time_created REAL, time_updated INTEGER, data TEXT);
         CREATE TABLE part (id TEXT PRIMARY KEY, session_id TEXT, message_id TEXT, time_updated INTEGER, data TEXT);
         INSERT INTO session (id, directory) VALUES ('oc1', '/repo/oc');
         INSERT INTO message (id, session_id, time_created, time_updated, data)
           VALUES ('m1', 'oc1', 1000, 1001, '{\"role\":\"user\"}');
         INSERT INTO part (id, session_id, message_id, time_updated, data)
           VALUES ('p1', 'oc1', 'm1', 1002, '{\"type\":\"text\",\"text\":\"hi\"}');
         INSERT INTO message (id, session_id, time_created, time_updated, data)
           VALUES ('m2', 'oc1', 2000, 2001, '{\"role\":\"assistant\",\"time\":{\"completed\":2005},\"finish\":\"stop\"}');
         INSERT INTO part (id, session_id, message_id, time_updated, data)
           VALUES ('p2', 'oc1', 'm2', 2002, '{\"type\":\"reasoning\",\"text\":\"plan\"}');
         INSERT INTO part (id, session_id, message_id, time_updated, data)
           VALUES ('p3', 'oc1', 'm2', 2003, '{\"type\":\"text\",\"text\":\"answer\"}');",
    )
    .expect("seed");
    drop(conn);

    let db_str = db_path.to_string_lossy().to_string();
    let sig = run_sqlite_req(json!({
        "kind": "opencode-signal",
        "dbPath": db_str,
        "sessionId": "oc1"
    }));
    assert_eq!(sig["kind"], "sqliteResult");
    assert_eq!(sig["value"]["cwd"], "/repo/oc");
    assert_eq!(sig["value"]["messageCount"], 2);
    assert_eq!(sig["value"]["partCount"], 3);

    // Limit 1 on m2 must keep both m2:reasoning and m2 together (cannot split reasoning/answer pair).
    let page1 = run_sqlite_req(json!({
        "kind": "opencode-page",
        "dbPath": db_str,
        "sessionId": "oc1",
        "limit": 1
    }));
    assert_eq!(page1["kind"], "sqliteResult");
    assert_eq!(page1["value"]["hasMore"], true);
    let items = page1["value"]["items"].as_array().expect("items");
    assert_eq!(items.len(), 2);
    assert_eq!(items[0]["message"]["id"], "m2:reasoning");
    assert_eq!(items[1]["message"]["id"], "m2");
    assert_eq!(page1["value"]["forkTip"][0]["terminal"], true);

    let _ = std::fs::remove_dir_all(&dir);
}
