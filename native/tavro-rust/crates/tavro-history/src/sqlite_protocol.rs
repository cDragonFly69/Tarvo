use crate::{
    HistoryError,
    hermes_history::{has_hermes_session, read_hermes_history},
    opencode_history::{read_opencode_page, read_opencode_signal},
};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::io::{BufRead, Read, Write};

const MAX_REQUEST_BYTES: usize = 64 * 1024;

#[derive(Deserialize)]
#[serde(tag = "kind")]
enum SqliteHistoryRequest {
    #[serde(rename = "hermes-history")]
    HermesHistory {
        #[serde(rename = "dbPath")]
        db_path: String,
        #[serde(rename = "sessionId")]
        session_id: String,
    },
    #[serde(rename = "hermes-exists")]
    HermesExists {
        #[serde(rename = "dbPath")]
        db_path: String,
        #[serde(rename = "sessionId")]
        session_id: String,
    },
    #[serde(rename = "opencode-signal")]
    OpenCodeSignal {
        #[serde(rename = "dbPath")]
        db_path: String,
        #[serde(rename = "sessionId")]
        session_id: String,
        agent: Option<String>,
    },
    #[serde(rename = "opencode-page")]
    OpenCodePage {
        #[serde(rename = "dbPath")]
        db_path: String,
        #[serde(rename = "sessionId")]
        session_id: String,
        limit: i64,
        #[serde(rename = "beforeMessageRowId")]
        before_message_rowid: Option<i64>,
        agent: Option<String>,
    },
}

#[derive(Serialize)]
#[serde(tag = "kind")]
enum SqliteHistoryResponse {
    #[serde(rename = "sqliteResult")]
    Result { value: Value },
    #[serde(rename = "sqliteError")]
    Error { message: String },
    #[serde(rename = "sqliteDone")]
    Done,
}

pub fn serve_sqlite_history<R: BufRead, W: Write>(
    mut input: R,
    mut output: W,
) -> Result<(), HistoryError> {
    let mut line_buf = Vec::new();
    loop {
        line_buf.clear();
        let count = input
            .by_ref()
            .take((MAX_REQUEST_BYTES + 1) as u64)
            .read_until(b'\n', &mut line_buf)?;
        if count == 0 {
            write_response(&mut output, &SqliteHistoryResponse::Done)?;
            return Ok(());
        }
        if count > MAX_REQUEST_BYTES || !line_buf.ends_with(b"\n") {
            return Err(HistoryError::Invalid(
                "Invalid SQLite history request line".into(),
            ));
        }
        let line = std::str::from_utf8(&line_buf)
            .map_err(|_| HistoryError::Invalid("Invalid SQLite history request encoding".into()))?
            .trim();
        if line.is_empty() {
            continue;
        }
        let req: SqliteHistoryRequest = serde_json::from_str(line)?;
        let result = match req {
            SqliteHistoryRequest::HermesHistory {
                db_path,
                session_id,
            } => read_hermes_history(&db_path, &session_id)
                .map(|opt| opt.map_or(Value::Null, Value::Array)),
            SqliteHistoryRequest::HermesExists {
                db_path,
                session_id,
            } => has_hermes_session(&db_path, &session_id)
                .map(|exists| serde_json::json!({ "exists": exists })),
            SqliteHistoryRequest::OpenCodeSignal {
                db_path,
                session_id,
                agent,
            } => read_opencode_signal(&db_path, &session_id, agent.as_deref())
                .map(|opt| opt.unwrap_or(Value::Null)),
            SqliteHistoryRequest::OpenCodePage {
                db_path,
                session_id,
                limit,
                before_message_rowid,
                agent,
            } => read_opencode_page(
                &db_path,
                &session_id,
                limit,
                before_message_rowid,
                agent.as_deref(),
            )
            .map(|opt| opt.unwrap_or(Value::Null)),
        };
        match result {
            Ok(value) => write_response(&mut output, &SqliteHistoryResponse::Result { value })?,
            Err(err) => write_response(
                &mut output,
                &SqliteHistoryResponse::Error {
                    message: err.to_string(),
                },
            )?,
        }
    }
}

fn write_response<W: Write>(
    output: &mut W,
    response: &SqliteHistoryResponse,
) -> Result<(), HistoryError> {
    serde_json::to_writer(&mut *output, response)?;
    output.write_all(b"\n")?;
    output.flush()?;
    Ok(())
}
