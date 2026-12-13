use crate::HistoryError;
use crate::journal_epoch::{
    find_sequence_gap, journal_context_epoch, read_journal_context_since, read_journal_rows_after,
    read_journal_session_epoch, resolve_journal_resume, verify_journal_epoch,
};
use crate::journal_store::JournalStore;
use crate::journal_types::{JournalCursor, JournalCursorRange, JournalRowInsertInput};
use serde::Deserialize;
use serde_json::{Value, json};
use std::io::{BufRead, Read, Write};
use std::path::Path;

const MAX_REQUEST_BYTES: usize = 16 * 1024 * 1024;

#[derive(Deserialize)]
#[serde(tag = "op")]
enum JournalCommand {
    #[serde(rename = "info")]
    Info { id: u64 },
    #[serde(rename = "readSessionEpoch")]
    ReadSessionEpoch {
        id: u64,
        #[serde(rename = "sessionId")]
        session_id: String,
    },
    #[serde(rename = "readRowsAfter")]
    ReadRowsAfter {
        id: u64,
        #[serde(rename = "sessionId")]
        session_id: String,
        epoch: String,
        #[serde(rename = "afterSeq")]
        after_seq: i64,
        #[serde(default)]
        limit: Option<i64>,
    },
    #[serde(rename = "verifyEpoch")]
    VerifyEpoch {
        id: u64,
        #[serde(rename = "sessionId")]
        session_id: String,
        #[serde(rename = "maxSupportedVersion", default)]
        max_supported_version: Option<i64>,
    },
    #[serde(rename = "contextEpoch")]
    ContextEpoch {
        id: u64,
        epoch: String,
        boundary: i64,
    },
    #[serde(rename = "resolveResume")]
    ResolveResume {
        id: u64,
        range: JournalCursorRange,
        cursor: JournalCursor,
    },
    #[serde(rename = "findSequenceGap")]
    FindSequenceGap {
        id: u64,
        sequences: Vec<i64>,
        #[serde(rename = "expectedFirst")]
        expected_first: i64,
    },
    #[serde(rename = "readContextSince")]
    ReadContextSince {
        id: u64,
        #[serde(rename = "sessionId")]
        session_id: String,
        cursor: JournalCursor,
        #[serde(default)]
        limit: Option<i64>,
        #[serde(rename = "oldestSequence", default)]
        oldest_sequence: Option<i64>,
    },
    #[serde(rename = "publishSessionEpoch")]
    PublishSessionEpoch {
        id: u64,
        #[serde(rename = "sessionId")]
        session_id: String,
        #[serde(rename = "workspaceId")]
        workspace_id: String,
        epoch: String,
    },
    #[serde(rename = "insertRow")]
    InsertRow {
        id: u64,
        #[serde(rename = "sessionId")]
        session_id: String,
        row: JournalRowInsertInput,
    },
    #[serde(rename = "insertRowsBatch")]
    InsertRowsBatch {
        id: u64,
        #[serde(rename = "sessionId")]
        session_id: String,
        rows: Vec<JournalRowInsertInput>,
    },
    #[serde(rename = "replaceEpoch")]
    ReplaceEpoch {
        id: u64,
        #[serde(rename = "sessionId")]
        session_id: String,
        #[serde(rename = "workspaceId")]
        workspace_id: String,
        #[serde(rename = "newEpoch")]
        new_epoch: String,
        rows: Vec<JournalRowInsertInput>,
        #[serde(rename = "deletePreviousEpoch", default)]
        delete_previous_epoch: bool,
    },
    #[serde(rename = "deleteEpochRows")]
    DeleteEpochRows {
        id: u64,
        #[serde(rename = "sessionId")]
        session_id: String,
        epoch: String,
    },
    #[serde(rename = "pruneExpiredOperations")]
    PruneExpiredOperations { id: u64, now: i64 },
    #[serde(rename = "pruneDomainRetiredPage")]
    PruneDomainRetiredPage {
        id: u64,
        #[serde(rename = "sessionId")]
        session_id: String,
        #[serde(default)]
        epoch: Option<String>,
        generation: i64,
        #[serde(rename = "heldEpochs", default)]
        held_epochs: Vec<String>,
    },
    #[serde(rename = "reclaimPage")]
    ReclaimPage { id: u64 },
    #[serde(rename = "compactionState")]
    CompactionState { id: u64 },
    #[serde(rename = "completeCompaction")]
    CompleteCompaction { id: u64, now: i64 },
    #[serde(rename = "writeDeletedChat")]
    WriteDeletedChat { id: u64, chat: Value },
    #[serde(rename = "readDeletedChats")]
    ReadDeletedChats { id: u64 },
    #[serde(rename = "close")]
    Close { id: u64 },
}

pub fn serve_session_journal<R: BufRead, W: Write>(
    database_path: &Path,
    mut input: R,
    mut output: W,
) -> Result<(), HistoryError> {
    let store = JournalStore::open(database_path)?;
    let mut line_buf = Vec::new();

    loop {
        line_buf.clear();
        let read = (&mut input)
            .take((MAX_REQUEST_BYTES + 1) as u64)
            .read_until(b'\n', &mut line_buf)?;
        if read == 0 {
            return Ok(());
        }
        if read > MAX_REQUEST_BYTES || !line_buf.ends_with(b"\n") {
            return Err(HistoryError::Invalid(
                "Session journal command exceeded limit or lacked newline".to_string(),
            ));
        }
        let line = std::str::from_utf8(&line_buf)
            .map_err(|_| {
                HistoryError::Invalid("Invalid UTF-8 in session journal command".to_string())
            })?
            .trim();
        if line.is_empty() {
            continue;
        }
        let cmd: JournalCommand = serde_json::from_str(line)?;
        let (reply, should_exit) = dispatch_command(&store, cmd);
        serde_json::to_writer(&mut output, &reply)?;
        output.write_all(b"\n")?;
        output.flush()?;
        if should_exit {
            return Ok(());
        }
    }
}

fn dispatch_command(store: &JournalStore, cmd: JournalCommand) -> (Value, bool) {
    match cmd {
        JournalCommand::Info { id } => (
            json!({ "id": id, "ok": true, "readOnly": store.is_read_only() }),
            false,
        ),
        JournalCommand::ReadSessionEpoch { id, session_id } => {
            match read_journal_session_epoch(store.connection(), &session_id) {
                Ok(epoch) => (json!({ "id": id, "ok": true, "epoch": epoch }), false),
                Err(e) => (json!({ "id": id, "ok": false, "error": e.to_string() }), false),
            }
        }
        JournalCommand::ReadRowsAfter {
            id,
            session_id,
            epoch,
            after_seq,
            limit,
        } => match read_journal_rows_after(store.connection(), &session_id, &epoch, after_seq, limit)
        {
            Ok(rows) => (json!({ "id": id, "ok": true, "rows": rows }), false),
            Err(e) => (json!({ "id": id, "ok": false, "error": e.to_string() }), false),
        },
        JournalCommand::VerifyEpoch {
            id,
            session_id,
            max_supported_version,
        } => match verify_journal_epoch(store.connection(), &session_id, max_supported_version) {
            Ok(verification) => (
                json!({ "id": id, "ok": true, "verification": verification }),
                false,
            ),
            Err(e) => (json!({ "id": id, "ok": false, "error": e.to_string() }), false),
        },
        JournalCommand::ContextEpoch {
            id,
            epoch,
            boundary,
        } => (
            json!({ "id": id, "ok": true, "contextEpoch": journal_context_epoch(&epoch, boundary) }),
            false,
        ),
        JournalCommand::ResolveResume { id, range, cursor } => (
            json!({ "id": id, "ok": true, "resume": resolve_journal_resume(&range, &cursor) }),
            false,
        ),
        JournalCommand::FindSequenceGap {
            id,
            sequences,
            expected_first,
        } => {
            let gap = find_sequence_gap(&sequences, expected_first).map(|gap_at| json!({ "gapAt": gap_at }));
            (json!({ "id": id, "ok": true, "gap": gap }), false)
        }
        JournalCommand::ReadContextSince {
            id,
            session_id,
            cursor,
            limit,
            oldest_sequence,
        } => match read_journal_context_since(
            store.connection(),
            &session_id,
            &cursor,
            limit,
            oldest_sequence,
        ) {
            Ok(result) => (json!({ "id": id, "ok": true, "result": result }), false),
            Err(e) => (json!({ "id": id, "ok": false, "error": e.to_string() }), false),
        },
        JournalCommand::PublishSessionEpoch {
            id,
            session_id,
            workspace_id,
            epoch,
        } => match store.publish_session_epoch(&session_id, &workspace_id, &epoch) {
            Ok(()) => (json!({ "id": id, "ok": true }), false),
            Err(e) => (json!({ "id": id, "ok": false, "error": e.to_string() }), false),
        },
        JournalCommand::InsertRow {
            id,
            session_id,
            row,
        } => match store.insert_row(&session_id, &row) {
            Ok(bytes) => (json!({ "id": id, "ok": true, "bytes": bytes }), false),
            Err(e) => (json!({ "id": id, "ok": false, "error": e.to_string() }), false),
        },
        JournalCommand::InsertRowsBatch {
            id,
            session_id,
            rows,
        } => match store.insert_rows_batch(&session_id, &rows) {
            Ok((count, bytes)) => (
                json!({ "id": id, "ok": true, "inserted": count, "bytes": bytes }),
                false,
            ),
            Err(e) => (json!({ "id": id, "ok": false, "error": e.to_string() }), false),
        },
        JournalCommand::ReplaceEpoch {
            id,
            session_id,
            workspace_id,
            new_epoch,
            rows,
            delete_previous_epoch,
        } => match store.replace_epoch_atomic(
            &session_id,
            &workspace_id,
            &new_epoch,
            &rows,
            delete_previous_epoch,
        ) {
            Ok(result) => (json!({ "id": id, "ok": true, "result": result }), false),
            Err(e) => (json!({ "id": id, "ok": false, "error": e.to_string() }), false),
        },
        JournalCommand::DeleteEpochRows {
            id,
            session_id,
            epoch,
        } => match store.delete_epoch_rows(&session_id, &epoch) {
            Ok(deleted) => (json!({ "id": id, "ok": true, "deleted": deleted }), false),
            Err(e) => (json!({ "id": id, "ok": false, "error": e.to_string() }), false),
        },
        JournalCommand::PruneExpiredOperations { id, now } => {
            match store.prune_expired_operations(now) {
                Ok(keys) => (json!({ "id": id, "ok": true, "prunedKeys": keys }), false),
                Err(e) => (json!({ "id": id, "ok": false, "error": e.to_string() }), false),
            }
        }
        JournalCommand::PruneDomainRetiredPage {
            id,
            session_id,
            epoch,
            generation,
            held_epochs,
        } => match store.prune_domain_retired_page(
            &session_id,
            epoch.as_deref(),
            generation,
            &held_epochs,
        ) {
            Ok(result) => (json!({ "id": id, "ok": true, "result": result }), false),
            Err(e) => (json!({ "id": id, "ok": false, "error": e.to_string() }), false),
        },
        JournalCommand::ReclaimPage { id } => match store.reclaim_domain_page() {
            Ok(result) => (json!({ "id": id, "ok": true, "result": result }), false),
            Err(e) => (json!({ "id": id, "ok": false, "error": e.to_string() }), false),
        },
        JournalCommand::CompactionState { id } => match store.compaction_state() {
            Ok(result) => (json!({ "id": id, "ok": true, "result": result }), false),
            Err(e) => (json!({ "id": id, "ok": false, "error": e.to_string() }), false),
        },
        JournalCommand::CompleteCompaction { id, now } => match store.complete_compaction(now) {
            Ok(result) => (json!({ "id": id, "ok": true, "result": result }), false),
            Err(e) => (json!({ "id": id, "ok": false, "error": e.to_string() }), false),
        },
        JournalCommand::WriteDeletedChat { id, chat } => match store.write_deleted_chat(&chat) {
            Ok(()) => (json!({ "id": id, "ok": true }), false),
            Err(e) => (json!({ "id": id, "ok": false, "error": e.to_string() }), false),
        },
        JournalCommand::ReadDeletedChats { id } => match store.read_deleted_chats() {
            Ok(chats) => (json!({ "id": id, "ok": true, "chats": chats }), false),
            Err(e) => (json!({ "id": id, "ok": false, "error": e.to_string() }), false),
        },
        JournalCommand::Close { id } => (json!({ "id": id, "ok": true }), true),
    }
}
