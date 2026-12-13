use rusqlite::Connection;
use serde_json::{Value, json};
use std::io::Cursor;
use tavro_history::{
    JournalCursor, JournalCursorRange, JournalResume, JournalRowInsertInput, JournalStore,
    find_sequence_gap, journal_context_epoch, read_journal_context_since, read_journal_rows_after,
    resolve_journal_resume, serve_session_journal, verify_journal_epoch,
};
use tempfile::tempdir;

fn epoch_row(epoch: &str, seq: i64, ts: i64) -> JournalRowInsertInput {
    let val = json!({
        "v": 2,
        "kind": "epoch",
        "epoch": epoch,
        "seq": seq,
        "fence": 1,
        "ts": ts,
        "reason": "session_created",
        "providerHandle": { "provider": "codex", "threadId": "t-1" }
    });
    JournalRowInsertInput {
        epoch: epoch.to_string(),
        seq,
        ts,
        saved_at: Some(ts),
        row_json: val.to_string(),
    }
}

fn item_row(epoch: &str, seq: i64, ts: i64, item_id: &str) -> JournalRowInsertInput {
    let val = json!({
        "v": 2,
        "kind": "item",
        "epoch": epoch,
        "seq": seq,
        "fence": 1,
        "ts": ts,
        "itemId": item_id,
        "revision": 1,
        "body": { "kind": "message", "role": "user", "text": "hello" }
    });
    JournalRowInsertInput {
        epoch: epoch.to_string(),
        seq,
        ts,
        saved_at: Some(ts),
        row_json: val.to_string(),
    }
}

#[test]
fn journal_epoch_verification_context_cursor_and_replacement() {
    let dir = tempdir().unwrap();
    let db_path = dir.path().join("journal.sqlite");
    let store = JournalStore::open(&db_path).unwrap();
    assert!(!store.is_read_only());

    store.publish_session_epoch("s-1", "ws-1", "ep-1").unwrap();
    let (inserted, bytes) = store
        .insert_rows_batch(
            "s-1",
            &[
                epoch_row("ep-1", 1, 100),
                item_row("ep-1", 2, 101, "i-1"),
                epoch_row("ep-1", 3, 102),
                item_row("ep-1", 4, 103, "i-2"),
            ],
        )
        .unwrap();
    assert_eq!(inserted, 4);
    assert!(bytes > 0);

    let v = verify_journal_epoch(store.connection(), "s-1", None).unwrap();
    assert!(v.exists);
    assert_eq!(v.epoch.as_deref(), Some("ep-1"));
    assert_eq!(v.context_boundary, 3);
    assert_eq!(v.last_sequence, 4);
    assert_eq!(v.row_count, 4);
    assert!(v.damage.is_none());
    assert!(v.newer.is_none());

    let ctx_epoch = journal_context_epoch("ep-1", 3);
    assert!(ctx_epoch.starts_with("context-v1:"));
    assert_eq!(v.context_epoch.as_deref(), Some(ctx_epoch.as_str()));
    assert_eq!(journal_context_epoch("ep-1", 1), "ep-1");

    // Read context since seq 2 should return rows 3 and 4 projected with context_epoch.
    let since = read_journal_context_since(
        store.connection(),
        "s-1",
        &JournalCursor {
            epoch: ctx_epoch.clone(),
            sequence: 2,
        },
        None,
        None,
    )
    .unwrap();
    assert!(since.ok);
    let rows = since.rows.unwrap();
    assert_eq!(rows.len(), 2);
    assert_eq!(rows[0]["epoch"], ctx_epoch);
    assert_eq!(rows[1]["seq"], 4);

    // Stale epoch cursor forces reset.
    let stale = read_journal_context_since(
        store.connection(),
        "s-1",
        &JournalCursor {
            epoch: "ep-1".to_string(),
            sequence: 2,
        },
        None,
        None,
    )
    .unwrap();
    assert!(!stale.ok);
    assert_eq!(stale.reset.as_deref(), Some("epoch_changed"));

    // Atomic epoch replacement with previous epoch deletion.
    let rep = store
        .replace_epoch_atomic(
            "s-1",
            "ws-1",
            "ep-2",
            &[epoch_row("ep-2", 1, 200), item_row("ep-2", 2, 201, "i-3")],
            true,
        )
        .unwrap();
    assert_eq!(rep.previous_epoch.as_deref(), Some("ep-1"));
    assert_eq!(rep.rows_inserted, 2);
    assert_eq!(rep.previous_rows_deleted, 4);
    assert!(
        read_journal_rows_after(store.connection(), "s-1", "ep-1", 0, None)
            .unwrap()
            .is_empty()
    );
}

#[test]
fn journal_damage_newer_version_and_readonly_protection() {
    let dir = tempdir().unwrap();
    let db_path = dir.path().join("damage.sqlite");
    let store = JournalStore::open(&db_path).unwrap();
    store.publish_session_epoch("s-gap", "ws-1", "ep-1").unwrap();
    store.insert_row("s-gap", &epoch_row("ep-1", 1, 100)).unwrap();
    store
        .insert_row("s-gap", &item_row("ep-1", 3, 102, "i-gap"))
        .unwrap();

    let v = verify_journal_epoch(store.connection(), "s-gap", None).unwrap();
    assert_eq!(v.damage.as_ref().map(|d| d.cause.as_str()), Some("sequence-gap"));
    assert_eq!(v.damage.as_ref().map(|d| d.sequence), Some(2));

    // Reject bad read-back row on insert.
    let bad = JournalRowInsertInput {
        epoch: "ep-1".to_string(),
        seq: 4,
        ts: 103,
        saved_at: None,
        row_json: "{not-json".to_string(),
    };
    assert!(store.insert_row("s-gap", &bad).is_err());

    // Newer row version inserted directly outranks earlier damage.
    store
        .connection()
        .execute(
            "INSERT INTO journal_rows (session_id, epoch, seq, ts, row_json) VALUES (?, ?, ?, ?, ?)",
            rusqlite::params![
                "s-gap",
                "ep-1",
                4,
                104,
                json!({ "v": 99, "kind": "future", "epoch": "ep-1", "seq": 4, "fence": 1, "ts": 104 }).to_string()
            ],
        )
        .unwrap();
    let v_newer = verify_journal_epoch(store.connection(), "s-gap", None).unwrap();
    assert_eq!(v_newer.newer.as_ref().map(|n| n.sequence), Some(4));
    assert!(v_newer.damage.is_none());
    drop(store);

    // Newer user_version (> 4) opens strictly read-only.
    let future_db = dir.path().join("future.sqlite");
    {
        let conn = Connection::open(&future_db).unwrap();
        conn.pragma_update(None, "user_version", 9).unwrap();
    }
    let ro_store = JournalStore::open(&future_db).unwrap();
    assert!(ro_store.is_read_only());
    assert!(ro_store.publish_session_epoch("s-1", "ws-1", "ep-1").is_err());

    // Unreleased user_version (1 or 2) is rejected.
    let old_db = dir.path().join("unreleased.sqlite");
    {
        let conn = Connection::open(&old_db).unwrap();
        conn.pragma_update(None, "user_version", 2).unwrap();
    }
    assert!(JournalStore::open(&old_db).is_err());
}

#[test]
fn journal_retention_deleted_chats_and_ndjson_protocol() {
    let dir = tempdir().unwrap();
    let db_path = dir.path().join("retention.sqlite");
    let store = JournalStore::open(&db_path).unwrap();

    // Seed expired readable op, unexpired readable op, and expired unreadable op.
    let expired_key = "callerA\0op-1";
    let expired_row = json!({
        "callerKey": "callerA",
        "operationId": "op-1",
        "fingerprint": "fp-1",
        "operationTimestamp": 100,
        "recordedAt": 100,
        "expiresAt": 500,
        "outcome": { "status": "succeeded", "sessionId": "s-1" }
    });
    let live_key = "callerA\0op-2";
    let live_row = json!({
        "callerKey": "callerA",
        "operationId": "op-2",
        "fingerprint": "fp-2",
        "operationTimestamp": 100,
        "recordedAt": 100,
        "expiresAt": 5000,
        "outcome": { "status": "pending" }
    });
    let unknown_key = "callerA\0op-3";
    let unknown_row = json!({
        "callerKey": "callerA",
        "operationId": "op-3",
        "expiresAt": 400,
        "outcome": { "status": "future_status" }
    });
    for (k, r) in [
        (expired_key, expired_row),
        (live_key, live_row),
        (unknown_key, unknown_row),
    ] {
        store
            .connection()
            .execute(
                "INSERT INTO agent_session_operations(operation_key, row_json) VALUES (?, ?)",
                rusqlite::params![k, r.to_string()],
            )
            .unwrap();
    }
    drop(store);

    // Exercise via NDJSON protocol.
    let reqs = [
        json!({ "id": 1, "op": "info" }),
        json!({ "id": 2, "op": "pruneExpiredOperations", "now": 1000 }),
        json!({
            "id": 3,
            "op": "writeDeletedChat",
            "chat": {
                "chatId": "chat-9",
                "sessionIds": ["s-9"],
                "conversations": [{ "provider": "codex", "providerSessionId": "c-9" }]
            }
        }),
        json!({ "id": 4, "op": "readDeletedChats" }),
        json!({ "id": 5, "op": "completeCompaction", "now": 123456 }),
        json!({ "id": 6, "op": "compactionState" }),
        json!({ "id": 7, "op": "reclaimPage" }),
        json!({ "id": 8, "op": "close" }),
    ];
    let mut input = String::new();
    for r in &reqs {
        input.push_str(&serde_json::to_string(r).unwrap());
        input.push('\n');
    }
    let mut output = Vec::new();
    serve_session_journal(&db_path, Cursor::new(input.as_bytes()), &mut output).unwrap();
    let lines: Vec<Value> = String::from_utf8(output)
        .unwrap()
        .lines()
        .map(|l| serde_json::from_str(l).unwrap())
        .collect();

    assert_eq!(lines[0]["readOnly"], false);
    assert_eq!(lines[1]["prunedKeys"], json!([expired_key]));
    assert_eq!(lines[3]["chats"].as_array().unwrap().len(), 1);
    assert_eq!(lines[3]["chats"][0]["chatId"], "chat-9");
    assert_eq!(lines[5]["result"]["completedAt"], 123456);
    assert_eq!(lines[6]["result"]["kind"], "page-reclaim");

    // Direct resume/gap checks.
    assert_eq!(find_sequence_gap(&[1, 2, 4], 1), Some(3));
    assert_eq!(find_sequence_gap(&[1, 2, 3], 1), None);
    let range = JournalCursorRange {
        epoch: "ep-1".to_string(),
        last_sequence: 10,
        oldest_sequence: 5,
    };
    assert_eq!(
        resolve_journal_resume(
            &range,
            &JournalCursor {
                epoch: "ep-1".to_string(),
                sequence: 3
            }
        ),
        JournalResume::Reset {
            ok: false,
            reset: "cursor_compacted".to_string()
        }
    );
    assert_eq!(
        resolve_journal_resume(
            &range,
            &JournalCursor {
                epoch: "ep-1".to_string(),
                sequence: 4
            }
        ),
        JournalResume::Ok {
            ok: true,
            after_sequence: 4
        }
    );
}
