use rusqlite::Connection;
use serde_json::Value;
use std::io::Cursor;
use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, Ordering};
use tavro_history::serve_opencode_history;

struct TempDir(PathBuf);

impl TempDir {
    fn new() -> Self {
        static COUNTER: AtomicU64 = AtomicU64::new(0);
        let id = COUNTER.fetch_add(1, Ordering::Relaxed);
        let path = std::env::temp_dir().join(format!(
            "tavro-opencode-hist-test-{}-{id}",
            std::process::id()
        ));
        std::fs::create_dir_all(&path).expect("create tmpdir");
        Self(path)
    }
    fn path(&self) -> &std::path::Path {
        &self.0
    }
}

impl Drop for TempDir {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

fn run_opencode_protocol(input: &[u8]) -> Vec<Value> {
    let mut output = Vec::new();
    serve_opencode_history(Cursor::new(input), &mut output).expect("opencode protocol ok");
    String::from_utf8(output)
        .expect("utf8")
        .lines()
        .map(|l| serde_json::from_str(l).expect("json"))
        .collect()
}

#[test]
fn reads_v1_signal_and_paginated_messages_with_oversized_parts() {
    let dir = TempDir::new();
    let db_path = dir.path().join("opencode-v1.db");
    let conn = Connection::open(&db_path).expect("open sqlite");
    conn.execute_batch(
        "CREATE TABLE session (id TEXT PRIMARY KEY, directory TEXT);
         CREATE TABLE message (id TEXT PRIMARY KEY, session_id TEXT NOT NULL, time_created INTEGER NOT NULL, time_updated INTEGER NOT NULL, data TEXT NOT NULL);
         CREATE TABLE part (id TEXT PRIMARY KEY, message_id TEXT NOT NULL, session_id TEXT NOT NULL, time_updated INTEGER NOT NULL, data TEXT NOT NULL);
         INSERT INTO session (id, directory) VALUES ('ses-1', '/workspace/demo');
         INSERT INTO message (id, session_id, time_created, time_updated, data) VALUES
           ('m1', 'ses-1', 100, 100, '{\"role\":\"user\"}'),
           ('m2', 'ses-1', 200, 250, '{\"role\":\"assistant\",\"time\":{\"completed\":250}}');
         INSERT INTO part (id, message_id, session_id, time_updated, data) VALUES
           ('p1', 'm1', 'ses-1', 100, '{\"type\":\"text\",\"text\":\"hello\"}'),
           ('p2', 'm2', 'ses-1', 220, '{\"type\":\"reasoning\",\"text\":\"thinking\"}'),
           ('p3', 'm2', 'ses-1', 250, '{\"type\":\"text\",\"text\":\"world\"}');",
    )
    .expect("seed v1");
    drop(conn);

    let db_str = db_path.to_string_lossy();
    let req = format!(
        "{}\n{}\n{}\n",
        serde_json::json!({"kind": "signal", "dbPath": db_str, "sessionId": "ses-1"}),
        serde_json::json!({"kind": "page", "dbPath": db_str, "sessionId": "ses-1", "limit": 10}),
        serde_json::json!({"kind": "signal", "dbPath": db_str, "sessionId": "missing"})
    );
    let resps = run_opencode_protocol(req.as_bytes());
    assert_eq!(resps[0]["kind"], "opencodeSignal");
    assert_eq!(resps[0]["signal"]["cwd"], "/workspace/demo");
    assert_eq!(resps[0]["signal"]["messageCount"], 2);
    assert_eq!(resps[0]["signal"]["partCount"], 3);

    assert_eq!(resps[1]["kind"], "opencodePage");
    let items = resps[1]["page"]["items"].as_array().unwrap();
    assert_eq!(items.len(), 3);
    assert_eq!(items[0]["message"]["id"], "m1");
    assert_eq!(items[1]["message"]["id"], "m2:reasoning");
    assert_eq!(items[1]["message"]["role"], "reasoning");
    assert_eq!(items[2]["message"]["id"], "m2");
    assert_eq!(items[2]["message"]["role"], "assistant");

    assert_eq!(resps[2]["kind"], "opencodeSignal");
    assert!(resps[2]["signal"].is_null());
    assert_eq!(resps[3]["kind"], "opencodeHistoryDone");
}

#[test]
fn reads_v2_session_parts_in_ordinal_order() {
    let dir = TempDir::new();
    let db_path = dir.path().join("opencode-v2.db");
    let conn = Connection::open(&db_path).expect("open sqlite");
    conn.execute_batch(
        "CREATE TABLE session_v2 (id TEXT PRIMARY KEY, directory TEXT, title TEXT, time_created INTEGER NOT NULL, time_updated INTEGER NOT NULL);
         CREATE TABLE session_message (id TEXT PRIMARY KEY, session_id TEXT NOT NULL, type TEXT NOT NULL, seq INTEGER NOT NULL, time_created INTEGER NOT NULL, time_updated INTEGER NOT NULL, data TEXT NOT NULL);
         CREATE TABLE session_part (message_id TEXT NOT NULL, session_id TEXT NOT NULL, ordinal INTEGER NOT NULL, type TEXT NOT NULL, call_id TEXT, time_created INTEGER NOT NULL, time_updated INTEGER NOT NULL, data TEXT NOT NULL, PRIMARY KEY (message_id, ordinal));
         INSERT INTO session_v2 VALUES ('ses_2', '/tmp/p', 'T', 1, 5);
         INSERT INTO session_message VALUES
           ('msg_u', 'ses_2', 'user', 1, 1, 1, '{\"text\":\"hi\"}'),
           ('msg_a', 'ses_2', 'assistant', 2, 2, 2, '{\"content\":[]}');
         INSERT INTO session_part VALUES
           ('msg_a', 'ses_2', 1, 'text', NULL, 2, 11, '{\"type\":\"text\",\"text\":\"answer\"}'),
           ('msg_a', 'ses_2', 0, 'reasoning', NULL, 2, 10, '{\"type\":\"reasoning\",\"text\":\"plan\"}');",
    )
    .expect("seed v2");
    drop(conn);

    let db_str = db_path.to_string_lossy();
    let req = format!(
        "{}\n",
        serde_json::json!({"kind": "page", "dbPath": db_str, "sessionId": "ses_2", "limit": 50})
    );
    let resps = run_opencode_protocol(req.as_bytes());
    let items = resps[0]["page"]["items"].as_array().unwrap();
    assert_eq!(items.len(), 3);
    assert_eq!(items[0]["message"]["id"], "opencode:msg_u");
    assert_eq!(items[1]["message"]["id"], "opencode:msg_a:reasoning");
    assert_eq!(items[2]["message"]["id"], "opencode:msg_a");
}
