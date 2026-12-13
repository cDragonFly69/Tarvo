use crate::{
    HistoryError,
    hermes_messages::{HermesChatMessage, read_hermes_chat_transcript},
    hermes_sqlite::has_hermes_session,
};
use serde::{Deserialize, Serialize};
use std::{
    io::{BufRead, Read, Write},
    path::Path,
};

const MAX_REQUEST_BYTES: usize = 128 * 1024;

#[derive(Deserialize)]
#[serde(tag = "kind")]
enum HermesRequest {
    #[serde(rename = "hermesHistory")]
    History {
        #[serde(rename = "dbPath")]
        db_path: String,
        #[serde(rename = "sessionId")]
        session_id: String,
    },
    #[serde(rename = "hermesExists")]
    Exists {
        #[serde(rename = "dbPath")]
        db_path: String,
        #[serde(rename = "sessionId")]
        session_id: String,
    },
}

#[derive(Serialize)]
#[serde(tag = "kind")]
enum HermesResponse {
    #[serde(rename = "hermesHistory")]
    History {
        messages: Option<Vec<HermesChatMessage>>,
    },
    #[serde(rename = "hermesExists")]
    Exists { exists: bool },
    #[serde(rename = "hermesError")]
    Error { message: String },
}

pub fn serve_hermes_history<R: BufRead, W: Write>(
    mut input: R,
    mut output: W,
) -> Result<(), HistoryError> {
    let mut raw = Vec::new();
    let read = input
        .by_ref()
        .take((MAX_REQUEST_BYTES + 1) as u64)
        .read_until(b'\n', &mut raw)?;
    if read == 0 || read > MAX_REQUEST_BYTES {
        return Err(HistoryError::Invalid(
            "Invalid Hermes history request size".into(),
        ));
    }
    let line = std::str::from_utf8(&raw)
        .map_err(|_| HistoryError::Invalid("Invalid Hermes history request encoding".into()))?
        .trim_end_matches(['\r', '\n']);
    let request: HermesRequest = serde_json::from_str(line)
        .map_err(|_| HistoryError::Invalid("Invalid Hermes history request".into()))?;

    let response = match request {
        HermesRequest::History {
            db_path,
            session_id,
        } => match read_hermes_chat_transcript(Path::new(&db_path), &session_id) {
            Ok(messages) => HermesResponse::History { messages },
            Err(err) => HermesResponse::Error {
                message: err.to_string(),
            },
        },
        HermesRequest::Exists {
            db_path,
            session_id,
        } => match has_hermes_session(Path::new(&db_path), &session_id) {
            Ok(exists) => HermesResponse::Exists { exists },
            Err(err) => HermesResponse::Error {
                message: err.to_string(),
            },
        },
    };

    serde_json::to_writer(&mut output, &response)?;
    output.write_all(b"\n")?;
    output.flush()?;
    Ok(())
}
