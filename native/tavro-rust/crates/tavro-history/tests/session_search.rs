use rusqlite::{Connection, params};
use std::io::Cursor;
use tavro_history::{
    SessionSearchEngine, SessionSearchFilters, SessionSearchRequest, SessionSearchScope,
    SessionSearchSort, serve_session_search,
};
use tempfile::NamedTempFile;

fn create_test_db() -> NamedTempFile {
    let file = NamedTempFile::new().unwrap();
    let db = Connection::open(file.path()).unwrap();
    db.execute_batch(
        r#"
        CREATE TABLE meta(key TEXT PRIMARY KEY, value TEXT NOT NULL);
        CREATE TABLE sessions(
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          agent TEXT NOT NULL,
          session_id TEXT NOT NULL,
          file_path TEXT NOT NULL,
          codex_home TEXT,
          title TEXT NOT NULL,
          cwd TEXT,
          cwd_key TEXT,
          branch TEXT,
          created_at TEXT,
          updated_at TEXT,
          message_count INTEGER NOT NULL DEFAULT 0,
          resume_command TEXT NOT NULL,
          content_hash TEXT,
          content_hash_count INTEGER NOT NULL DEFAULT 0
        );
        CREATE TABLE files(
          path TEXT PRIMARY KEY,
          dev INTEGER,
          ino INTEGER,
          byte_offset INTEGER NOT NULL,
          mtime_ms REAL NOT NULL,
          size_bytes INTEGER,
          session_row_id INTEGER,
          state TEXT NOT NULL DEFAULT 'current',
          fail_count INTEGER NOT NULL DEFAULT 0,
          failed_mtime_ms REAL,
          prefix_hash TEXT
        );
        CREATE TABLE messages(
          id INTEGER PRIMARY KEY,
          session_row_id INTEGER NOT NULL,
          role TEXT NOT NULL,
          ts TEXT,
          text_truncated INTEGER NOT NULL DEFAULT 0
        );
        CREATE VIRTUAL TABLE messages_fts USING fts5(
          user_text, assistant_text, tool_text, identifiers,
          tokenize="unicode61 tokenchars '_.-/+'", detail=full
        );
        INSERT INTO meta(key, value) VALUES ('schema_version', '8');
        INSERT INTO meta(key, value) VALUES ('index_incarnation', 'test-incarnation-1');
        INSERT INTO meta(key, value) VALUES ('index_maintenance_generation', '0');
        INSERT INTO meta(key, value) VALUES ('index_generation', '1');
        "#,
    )
    .unwrap();
    file
}

struct TestSession<'a> {
    id: i64,
    agent: &'a str,
    cwd: &'a str,
    updated_at: &'a str,
    user_text: &'a str,
    tool_text: &'a str,
    identifiers: &'a str,
    content_hash: Option<&'a str>,
    content_hash_count: i64,
}

fn insert_session(db: &Connection, s: TestSession<'_>) {
    db.execute(
        "INSERT INTO sessions(id, agent, session_id, file_path, title, cwd, cwd_key, updated_at, message_count, resume_command, content_hash, content_hash_count)
         VALUES (?, ?, ?, ?, 'Title', ?, ?, ?, 2, 'resume', ?, ?)",
        params![
            s.id,
            s.agent,
            format!("sess-{}", s.id),
            format!("/tmp/{}.jsonl", s.id),
            s.cwd,
            s.cwd,
            s.updated_at,
            s.content_hash,
            s.content_hash_count,
        ],
    )
    .unwrap();
    db.execute(
        "INSERT INTO files(path, byte_offset, mtime_ms, session_row_id) VALUES (?, 0, 1740000000000, ?)",
        params![format!("/tmp/{}.jsonl", s.id), s.id],
    )
    .unwrap();
    db.execute(
        "INSERT INTO messages(id, session_row_id, role, ts) VALUES (?, ?, 'user', ?)",
        params![s.id * 10, s.id, s.updated_at],
    )
    .unwrap();
    db.execute(
        "INSERT INTO messages_fts(rowid, user_text, assistant_text, tool_text, identifiers) VALUES (?, ?, '', ?, ?)",
        params![s.id * 10, s.user_text, s.tool_text, s.identifiers],
    )
    .unwrap();
}

#[test]
fn fts5_search_scopes_typo_forks_operators_and_cursors() {
    let file = create_test_db();
    {
        let db = Connection::open(file.path()).unwrap();
        insert_session(
            &db,
            TestSession {
                id: 1,
                agent: "claude",
                cwd: "/repo/alpha",
                updated_at: "2026-09-01T00:00:00.000Z",
                user_text: "configure database connection pool",
                tool_text: "hidden_tool_token",
                identifiers: "configure database connection pool",
                content_hash: Some("fork-hash-1"),
                content_hash_count: 8,
            },
        );
        insert_session(
            &db,
            TestSession {
                id: 2,
                agent: "claude",
                cwd: "/repo/alpha",
                updated_at: "2026-09-03T00:00:00.000Z",
                user_text: "configure database connection pool",
                tool_text: "",
                identifiers: "configure database connection pool",
                content_hash: Some("fork-hash-1"),
                content_hash_count: 8,
            },
        );
        insert_session(
            &db,
            TestSession {
                id: 3,
                agent: "codex",
                cwd: "/repo/beta",
                updated_at: "2026-09-02T00:00:00.000Z",
                user_text: "investigate latency spike",
                tool_text: "tool_only_marker",
                identifiers: "tool_only_marker",
                content_hash: None,
                content_hash_count: 0,
            },
        );
    }

    let engine = SessionSearchEngine::open(file.path(), None, None).unwrap();

    // 1. Fork folding + snippet highlight
    let res = engine
        .search(&SessionSearchRequest {
            query: "database pool".to_string(),
            scope: Some(SessionSearchScope::All),
            limit: Some(10),
            cursor: None,
            filters: None,
        })
        .unwrap();
    assert_eq!(res.hits.len(), 1);
    assert_eq!(res.hits[0].session_id, "sess-2");
    assert_eq!(res.hits[0].duplicate_count, Some(2));
    let snippet = &res.hits[0].evidence.as_ref().unwrap().snippet;
    assert!(snippet.contains("[[database]]"), "snippet was: {snippet}");

    // 2. Scope isolation: tool_only_marker visible in All, hidden in Conversation
    let all_res = engine
        .search(&SessionSearchRequest {
            query: "tool_only_marker".to_string(),
            scope: Some(SessionSearchScope::All),
            limit: Some(10),
            cursor: None,
            filters: None,
        })
        .unwrap();
    assert_eq!(all_res.hits.len(), 1);

    let conv_res = engine
        .search(&SessionSearchRequest {
            query: "tool_only_marker".to_string(),
            scope: Some(SessionSearchScope::Conversation),
            limit: Some(10),
            cursor: None,
            filters: None,
        })
        .unwrap();
    assert_eq!(conv_res.hits.len(), 0);

    // 3. Typo repair (databse -> database, 2 sessions contain database)
    let typo_res = engine
        .search(&SessionSearchRequest {
            query: "databse".to_string(),
            scope: Some(SessionSearchScope::Conversation),
            limit: Some(10),
            cursor: None,
            filters: None,
        })
        .unwrap();
    assert_eq!(typo_res.hits.len(), 1);
    assert_eq!(typo_res.planner.route.as_str(), "typo+or");
    assert_eq!(
        typo_res.planner.repaired_terms.as_deref(),
        Some(&["database".to_string()][..])
    );

    // 4. Operator-only query + pagination cursor
    let op_page1 = engine
        .search(&SessionSearchRequest {
            query: "repo:repo".to_string(),
            scope: Some(SessionSearchScope::All),
            limit: Some(1),
            cursor: None,
            filters: Some(SessionSearchFilters {
                sort: Some(SessionSearchSort::Newest),
                ..Default::default()
            }),
        })
        .unwrap();
    assert_eq!(op_page1.hits.len(), 1);
    assert!(op_page1.page.has_more);
    let cursor = op_page1.page.cursor.clone().unwrap();
    assert!(cursor.starts_with("ss2."));

    let op_page2 = engine
        .search(&SessionSearchRequest {
            query: "repo:repo".to_string(),
            scope: Some(SessionSearchScope::All),
            limit: Some(1),
            cursor: Some(cursor.clone()),
            filters: Some(SessionSearchFilters {
                sort: Some(SessionSearchSort::Newest),
                ..Default::default()
            }),
        })
        .unwrap();
    assert_eq!(op_page2.hits.len(), 1);
    assert!(!op_page2.page.has_more);
    assert_ne!(op_page1.hits[0].session_id, op_page2.hits[0].session_id);

    // 5. Cursor rejects different query
    let diff_err = engine.search(&SessionSearchRequest {
        query: "repo:other".to_string(),
        scope: Some(SessionSearchScope::All),
        limit: Some(1),
        cursor: Some(cursor),
        filters: None,
    });
    assert!(diff_err.is_err());
}

#[test]
fn protocol_serves_queries_and_generation_and_exits_on_eof() {
    let file = create_test_db();
    {
        let db = Connection::open(file.path()).unwrap();
        insert_session(
            &db,
            TestSession {
                id: 1,
                agent: "claude",
                cwd: "/repo/app",
                updated_at: "2026-09-01T00:00:00.000Z",
                user_text: "rust fts5 search protocol",
                tool_text: "",
                identifiers: "rust fts5 search protocol",
                content_hash: None,
                content_hash_count: 0,
            },
        );
    }

    let input_data = concat!(
        r#"{"id":1,"op":"generation"}"#,
        "\n",
        r#"{"id":2,"op":"query","request":{"query":"fts5","scope":"all","limit":5}}"#,
        "\n",
        r#"{"id":3,"op":"query","request":{"query":"fts5","cursor":"invalid"}}"#,
        "\n",
    );
    let mut output = Vec::new();
    serve_session_search(
        file.path(),
        None,
        Cursor::new(input_data.as_bytes()),
        &mut output,
    )
    .unwrap();

    let text = String::from_utf8(output).unwrap();
    let lines: Vec<serde_json::Value> = text
        .lines()
        .map(|l| serde_json::from_str(l).unwrap())
        .collect();
    assert_eq!(lines.len(), 3);
    assert_eq!(lines[0]["ok"], true);
    assert!(lines[0]["generation"].as_i64().unwrap() >= 1);
    assert_eq!(lines[1]["ok"], true);
    assert_eq!(lines[1]["result"]["hits"].as_array().unwrap().len(), 1);
    assert_eq!(lines[2]["ok"], false);
    assert_eq!(lines[2]["cursorError"]["rejection"], "malformed");
}
