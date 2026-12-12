use crate::HistoryError;
use crate::search_engine::SessionSearchEngine;
use crate::search_retrieval::SessionSearchError;
use crate::search_types::{SessionSearchCursorError, SessionSearchRequest, SessionSearchResponse};
use serde::{Deserialize, Serialize};
use std::io::{BufRead, Read, Write};
use std::path::Path;

const MAX_REQUEST_BYTES: usize = 256 * 1024;

#[derive(Deserialize)]
#[serde(tag = "op")]
enum SearchCommand {
    #[serde(rename = "query")]
    Query {
        id: u64,
        request: SessionSearchRequest,
    },
    #[serde(rename = "generation")]
    Generation { id: u64 },
}

#[derive(Serialize)]
#[serde(untagged)]
enum SearchReply {
    Result {
        id: u64,
        ok: bool,
        result: SessionSearchResponse,
    },
    Generation {
        id: u64,
        ok: bool,
        generation: i64,
    },
    CursorError {
        id: u64,
        ok: bool,
        #[serde(rename = "cursorError")]
        cursor_error: SessionSearchCursorError,
    },
    Error {
        id: u64,
        ok: bool,
        error: String,
    },
}

pub fn serve_session_search<R: BufRead, W: Write>(
    database_path: &Path,
    retention_cutoff_ms: Option<f64>,
    mut input: R,
    mut output: W,
) -> Result<(), HistoryError> {
    let engine = SessionSearchEngine::open(database_path, retention_cutoff_ms, None)?;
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
                "Session search command exceeded limit or lacked newline".to_string(),
            ));
        }
        let line = std::str::from_utf8(&line_buf)
            .map_err(|_| HistoryError::Invalid("Invalid UTF-8 in session search command".to_string()))?
            .trim();
        if line.is_empty() {
            continue;
        }
        let cmd: SearchCommand = serde_json::from_str(line)?;
        let reply = match cmd {
            SearchCommand::Generation { id } => match engine.generation() {
                Ok(generation) => SearchReply::Generation {
                    id,
                    ok: true,
                    generation,
                },
                Err(err) => SearchReply::Error {
                    id,
                    ok: false,
                    error: err.to_string(),
                },
            },
            SearchCommand::Query { id, request } => match engine.search(&request) {
                Ok(result) => SearchReply::Result {
                    id,
                    ok: true,
                    result,
                },
                Err(SessionSearchError::Cursor(cursor_error)) => SearchReply::CursorError {
                    id,
                    ok: false,
                    cursor_error,
                },
                Err(SessionSearchError::History(err)) => SearchReply::Error {
                    id,
                    ok: false,
                    error: err.to_string(),
                },
            },
        };
        serde_json::to_writer(&mut output, &reply)?;
        output.write_all(b"\n")?;
        output.flush()?;
    }
}
