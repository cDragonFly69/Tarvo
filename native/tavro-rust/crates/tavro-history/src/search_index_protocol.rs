use crate::HistoryError;
use crate::search_index_compaction::RECLAIM_PAGES_PER_STEP;
use crate::search_index_text::{SessionContentHash, TranscriptMessage};
use crate::search_index_writer::{
    SessionFileCandidate, SessionSearchFileIdentity, SessionSearchIndexStore,
    TranscriptReadOutcome, TranscriptSessionIdentity, WriteMode,
};
use serde::Deserialize;
use serde_json::json;
use std::io::{BufRead, Read, Write};
use std::path::Path;

const MAX_REQUEST_BYTES: usize = 16 * 1024 * 1024;

#[derive(Deserialize)]
#[serde(tag = "op")]
enum IndexCommand {
    #[serde(rename = "snapshot")]
    Snapshot {
        id: u64,
        #[serde(default)]
        path: Option<String>,
    },
    #[serde(rename = "indexedFile")]
    IndexedFile {
        id: u64,
        path: String,
        #[serde(default)]
        identity: Option<SessionSearchFileIdentity>,
    },
    #[serde(rename = "coversTranscript")]
    CoversTranscript {
        id: u64,
        candidate: SessionFileCandidate,
    },
    #[serde(rename = "resumableCursor")]
    ResumableCursor {
        id: u64,
        candidate: SessionFileCandidate,
    },
    #[serde(rename = "setRetentionCutoff")]
    SetRetentionCutoff {
        id: u64,
        #[serde(rename = "cutoffMs")]
        cutoff_ms: Option<f64>,
    },
    #[serde(rename = "begin")]
    Begin {
        id: u64,
        handle: u64,
        candidate: SessionFileCandidate,
        mode: WriteMode,
        offset: i64,
    },
    #[serde(rename = "addMessages")]
    AddMessages {
        id: u64,
        handle: u64,
        messages: Vec<TranscriptMessage>,
        #[serde(default)]
        identity: Option<TranscriptSessionIdentity>,
    },
    #[serde(rename = "batch")]
    Batch {
        id: u64,
        handle: u64,
        rows: Vec<TranscriptMessage>,
        hash: SessionContentHash,
        #[serde(default)]
        identity: Option<TranscriptSessionIdentity>,
    },
    #[serde(rename = "finish")]
    Finish {
        id: u64,
        handle: u64,
        outcome: TranscriptReadOutcome,
        #[serde(default)]
        hash: Option<SessionContentHash>,
        #[serde(rename = "markCurrent", default = "default_true")]
        mark_current: bool,
    },
    #[serde(rename = "discard")]
    Discard { id: u64, handle: u64 },
    #[serde(rename = "remove")]
    Remove { id: u64, path: String },
    #[serde(rename = "setFileState")]
    SetFileState {
        id: u64,
        path: String,
        state: String,
        #[serde(rename = "mtimeMs", default)]
        mtime_ms: Option<f64>,
    },
    #[serde(rename = "stateCounts")]
    StateCounts { id: u64 },
    #[serde(rename = "generation")]
    Generation { id: u64 },
    #[serde(rename = "compactionDue")]
    CompactionDue { id: u64 },
    #[serde(rename = "compact")]
    Compact {
        id: u64,
        #[serde(rename = "maxSteps", default)]
        max_steps: Option<usize>,
    },
    #[serde(rename = "reclaimFreePages")]
    ReclaimFreePages {
        id: u64,
        #[serde(default)]
        pages: Option<i64>,
    },
    #[serde(rename = "purgeOlderThan")]
    PurgeOlderThan {
        id: u64,
        #[serde(rename = "cutoffMs")]
        cutoff_ms: Option<f64>,
        #[serde(default = "default_true")]
        reclaim: bool,
    },
    #[serde(rename = "drainOrphans")]
    DrainOrphans {
        id: u64,
        #[serde(rename = "sessionRowId", default)]
        session_row_id: Option<i64>,
    },
    #[serde(rename = "toolPurge")]
    ToolPurge { id: u64 },
    #[serde(rename = "close")]
    Close { id: u64 },
}

fn default_true() -> bool {
    true
}

pub fn serve_session_search_index<R: BufRead, W: Write>(
    database_path: &Path,
    commit_chars: Option<usize>,
    mut input: R,
    mut output: W,
) -> Result<(), HistoryError> {
    let mut store = SessionSearchIndexStore::open(database_path, commit_chars)?;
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
                "Session search index command exceeded limit or lacked newline".to_string(),
            ));
        }
        let line = std::str::from_utf8(&line_buf)
            .map_err(|_| {
                HistoryError::Invalid("Invalid UTF-8 in session search index command".to_string())
            })?
            .trim();
        if line.is_empty() {
            continue;
        }
        let cmd: IndexCommand = serde_json::from_str(line)?;
        let (reply, should_exit) = dispatch_command(&mut store, cmd);
        serde_json::to_writer(&mut output, &reply)?;
        output.write_all(b"\n")?;
        output.flush()?;
        if should_exit {
            return Ok(());
        }
    }
}

fn dispatch_command(store: &mut SessionSearchIndexStore, cmd: IndexCommand) -> (serde_json::Value, bool) {
    match cmd {
        IndexCommand::Snapshot { id, path } => match (
            store.snapshot_rows(path.as_deref()),
            store.state_counts(),
            store.generation(),
        ) {
            (Ok(rows), Ok(counts), Ok(generation)) => (
                json!({ "id": id, "ok": true, "rows": rows, "counts": counts, "generation": generation }),
                false,
            ),
            (Err(e), _, _) | (_, Err(e), _) | (_, _, Err(e)) => {
                (json!({ "id": id, "ok": false, "error": e.to_string() }), false)
            }
        },
        IndexCommand::IndexedFile { id, path, identity } => {
            match store.indexed_file(&path, identity.as_ref()) {
                Ok(file) => (json!({ "id": id, "ok": true, "file": file }), false),
                Err(e) => (json!({ "id": id, "ok": false, "error": e.to_string() }), false),
            }
        }
        IndexCommand::CoversTranscript { id, candidate } => {
            match store.covers_transcript(&candidate) {
                Ok(covers) => (json!({ "id": id, "ok": true, "covers": covers }), false),
                Err(e) => (json!({ "id": id, "ok": false, "error": e.to_string() }), false),
            }
        }
        IndexCommand::ResumableCursor { id, candidate } => {
            match store.resumable_cursor(&candidate) {
                Ok(cursor) => (json!({ "id": id, "ok": true, "cursor": cursor }), false),
                Err(e) => (json!({ "id": id, "ok": false, "error": e.to_string() }), false),
            }
        }
        IndexCommand::SetRetentionCutoff { id, cutoff_ms } => {
            store.set_retention_cutoff_ms(cutoff_ms);
            (json!({ "id": id, "ok": true }), false)
        }
        IndexCommand::Begin {
            id,
            handle,
            candidate,
            mode,
            offset,
        } => match store.begin_write(handle, candidate, mode, offset) {
            Ok(accepted) => (json!({ "id": id, "ok": true, "accepted": accepted }), false),
            Err(e) => (json!({ "id": id, "ok": false, "error": e.to_string() }), false),
        },
        IndexCommand::AddMessages {
            id,
            handle,
            messages,
            identity,
        } => match store.add_messages(handle, &messages, identity.as_ref()) {
            Ok(result) => (json!({ "id": id, "ok": true, "result": result }), false),
            Err(e) => (json!({ "id": id, "ok": false, "error": e.to_string() }), false),
        },
        IndexCommand::Batch {
            id,
            handle,
            rows,
            hash,
            identity,
        } => match store.add_prepared(handle, rows, hash, identity.as_ref()) {
            Ok(result) => (json!({ "id": id, "ok": true, "result": result }), false),
            Err(e) => (json!({ "id": id, "ok": false, "error": e.to_string() }), false),
        },
        IndexCommand::Finish {
            id,
            handle,
            outcome,
            hash,
            mark_current,
        } => match store.finish_write(handle, &outcome, hash, mark_current) {
            Ok(result) => (json!({ "id": id, "ok": true, "result": result }), false),
            Err(e) => (json!({ "id": id, "ok": false, "error": e.to_string() }), false),
        },
        IndexCommand::Discard { id, handle } => {
            store.discard_write(handle);
            (json!({ "id": id, "ok": true }), false)
        }
        IndexCommand::Remove { id, path } => match (store.remove_file(&path), store.generation()) {
            (Ok(removed), Ok(generation)) => (
                json!({ "id": id, "ok": true, "removedMessages": removed, "generation": generation }),
                false,
            ),
            (Err(e), _) | (_, Err(e)) => {
                (json!({ "id": id, "ok": false, "error": e.to_string() }), false)
            }
        },
        IndexCommand::SetFileState {
            id,
            path,
            state,
            mtime_ms,
        } => match store.set_file_state(&path, &state, mtime_ms) {
            Ok(()) => (json!({ "id": id, "ok": true }), false),
            Err(e) => (json!({ "id": id, "ok": false, "error": e.to_string() }), false),
        },
        IndexCommand::StateCounts { id } => match store.state_counts() {
            Ok(counts) => (json!({ "id": id, "ok": true, "counts": counts }), false),
            Err(e) => (json!({ "id": id, "ok": false, "error": e.to_string() }), false),
        },
        IndexCommand::Generation { id } => match (
            store.generation(),
            store.content_revision(),
            store.incarnation(),
        ) {
            (Ok(generation), Ok(content_revision), Ok(incarnation)) => (
                json!({
                    "id": id,
                    "ok": true,
                    "generation": generation,
                    "contentRevision": content_revision,
                    "incarnation": incarnation
                }),
                false,
            ),
            (Err(e), _, _) | (_, Err(e), _) | (_, _, Err(e)) => {
                (json!({ "id": id, "ok": false, "error": e.to_string() }), false)
            }
        },
        IndexCommand::CompactionDue { id } => match store.compaction_due() {
            Ok(due) => (json!({ "id": id, "ok": true, "due": due }), false),
            Err(e) => (json!({ "id": id, "ok": false, "error": e.to_string() }), false),
        },
        IndexCommand::Compact { id, max_steps } => match store.compact(max_steps) {
            Ok(result) => (json!({ "id": id, "ok": true, "result": result }), false),
            Err(e) => (json!({ "id": id, "ok": false, "error": e.to_string() }), false),
        },
        IndexCommand::ReclaimFreePages { id, pages } => {
            match store.reclaim_free_pages(pages.unwrap_or(RECLAIM_PAGES_PER_STEP)) {
                Ok(reclaimed) => (
                    json!({ "id": id, "ok": true, "reclaimedPages": reclaimed }),
                    false,
                ),
                Err(e) => (json!({ "id": id, "ok": false, "error": e.to_string() }), false),
            }
        }
        IndexCommand::PurgeOlderThan {
            id,
            cutoff_ms,
            reclaim,
        } => match store.purge_older_than(cutoff_ms, reclaim) {
            Ok(result) => (json!({ "id": id, "ok": true, "result": result }), false),
            Err(e) => (json!({ "id": id, "ok": false, "error": e.to_string() }), false),
        },
        IndexCommand::DrainOrphans { id, session_row_id } => {
            match (store.drain_orphans(session_row_id), store.generation()) {
                (Ok(deleted), Ok(generation)) => (
                    json!({ "id": id, "ok": true, "deletedMessages": deleted, "generation": generation }),
                    false,
                ),
                (Err(e), _) | (_, Err(e)) => {
                    (json!({ "id": id, "ok": false, "error": e.to_string() }), false)
                }
            }
        }
        IndexCommand::ToolPurge { id } => match store.purge_tool_messages() {
            Ok(result) => (json!({ "id": id, "ok": true, "result": result }), false),
            Err(e) => (json!({ "id": id, "ok": false, "error": e.to_string() }), false),
        },
        IndexCommand::Close { id } => (json!({ "id": id, "ok": true }), true),
    }
}
