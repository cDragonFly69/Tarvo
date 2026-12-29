use std::io::Cursor;
use tavro_usage::aggregate_opencode_database;

#[test]
fn missing_database_is_never_created_by_usage_scan() {
    let directory = tempfile::tempdir().unwrap();
    let missing = directory.path().join("missing.db");
    let mut output = Vec::new();
    let result =
        aggregate_opencode_database(&missing, Cursor::new(b"@next\n"), &mut output, 0, "en-US");
    assert!(result.is_err());
    assert!(!missing.exists());
    assert!(output.is_empty());
}

#[test]
fn sparse_generations_keep_single_metadata_columns_without_invalid_coalesce() {
    let directory = tempfile::tempdir().unwrap();
    let path = directory.path().join("sparse.db");
    let database = rusqlite::Connection::open(&path).unwrap();
    database.execute_batch("CREATE TABLE session(id TEXT PRIMARY KEY, directory TEXT, time_created INTEGER, time_updated INTEGER, cost REAL, tokens_input REAL, tokens_output REAL, tokens_reasoning REAL, tokens_cache_read REAL); CREATE TABLE session_v2(id TEXT PRIMARY KEY); INSERT INTO session VALUES('shared', '/legacy', 1796601600000, 1796601600000, NULL, 5, 0, 0, 1); INSERT INTO session_v2 VALUES('shared');").unwrap();
    drop(database);
    let mut output = Vec::new();
    let input = b"@next\n@attribute {\"index\":0,\"day\":\"2026-12-07\",\"projectKey\":\"p\",\"projectLabel\":\"p\",\"repoId\":null,\"worktreeId\":null}\n@next\n";
    let result = aggregate_opencode_database(
        &path,
        Cursor::new(input),
        &mut output,
        1796601600000,
        "en-US",
    )
    .unwrap();
    let result = serde_json::to_value(result).unwrap();
    assert_eq!(result["sessions"][0]["totalTokens"], 6.0);
    assert_eq!(
        result["sessions"][0]["estimatedCostUsd"],
        serde_json::Value::Null
    );
    let first = String::from_utf8(output).unwrap();
    let first: serde_json::Value = serde_json::from_str(first.lines().next().unwrap()).unwrap();
    assert_eq!(first["events"][0]["cwd"], "/legacy");
}
