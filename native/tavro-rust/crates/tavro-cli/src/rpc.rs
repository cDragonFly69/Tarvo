use serde::{Deserialize, Serialize};
use serde_json::value::{RawValue, to_raw_value};
use serde_json::{Value, json};
use std::{
    io::{self, BufRead, Write},
    path::{Path, PathBuf},
};
use tavro_knowledge::{KnowledgeError, KnowledgeStore};

const MAX_REQUEST_BYTES: usize = 16 * 1024 * 1024;

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Request {
    jsonrpc: String,
    id: Value,
    method: String,
    params: Value,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct CardId {
    id: String,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct EntryId {
    card_id: String,
    entry_id: String,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct ImportPath {
    path: PathBuf,
}

fn failure(id: Value, code: i32, message: impl ToString) -> String {
    json!({"jsonrpc": "2.0", "id": id, "error": {"code": code, "message": message.to_string()}})
        .to_string()
}

#[derive(Serialize)]
struct Success {
    jsonrpc: &'static str,
    id: Value,
    result: Box<RawValue>,
}

fn dispatch(
    store: &mut KnowledgeStore,
    request: &Request,
) -> Result<Box<RawValue>, KnowledgeError> {
    let value = match request.method.as_str() {
        "knowledge.search" => {
            to_raw_value(&store.search(&serde_json::from_value(request.params.clone())?)?)?
        }
        "knowledge.save" => {
            to_raw_value(&store.save(&serde_json::from_value(request.params.clone())?)?)?
        }
        "knowledge.read" => {
            let params: CardId = serde_json::from_value(request.params.clone())?;
            to_raw_value(&store.read(&params.id)?)?
        }
        "knowledge.source" => {
            let params: EntryId = serde_json::from_value(request.params.clone())?;
            to_raw_value(&store.source(&params.card_id, &params.entry_id)?)?
        }
        "knowledge.revision" => {
            let params: EntryId = serde_json::from_value(request.params.clone())?;
            to_raw_value(&store.revision(&params.card_id, &params.entry_id)?)?
        }
        "knowledge.import" => {
            let params: ImportPath = serde_json::from_value(request.params.clone())?;
            to_raw_value(&store.import_legacy(&params.path)?)?
        }
        _ => unreachable!("method validated before dispatch"),
    };
    Ok(value)
}

fn respond(store: &mut KnowledgeStore, line: &[u8]) -> String {
    let raw: Value = match serde_json::from_slice(line) {
        Ok(value) => value,
        Err(error) => return failure(Value::Null, -32700, error),
    };
    let request: Request = match serde_json::from_value(raw) {
        Ok(value) => value,
        Err(error) => return failure(Value::Null, -32600, error),
    };
    if request.jsonrpc != "2.0" || (!request.id.is_string() && !request.id.is_number()) {
        return failure(
            Value::Null,
            -32600,
            "JSON-RPC 2.0 and a string or numeric id are required",
        );
    }
    if ![
        "knowledge.search",
        "knowledge.save",
        "knowledge.read",
        "knowledge.source",
        "knowledge.revision",
        "knowledge.import",
    ]
    .contains(&request.method.as_str())
    {
        return failure(
            request.id,
            -32601,
            "Method is not implemented by this Rust runtime",
        );
    }
    match dispatch(store, &request) {
        Ok(value) => serde_json::to_string(&Success {
            jsonrpc: "2.0",
            id: request.id,
            result: value,
        })
        .expect("validated raw JSON is serializable"),
        Err(error) => {
            let code = match error {
                KnowledgeError::RevisionConflict => -32010,
                KnowledgeError::Json(_) | KnowledgeError::Validation(_) => -32602,
                _ => -32000,
            };
            failure(request.id, code, error)
        }
    }
}

pub fn serve(database: &Path) -> Result<(), Box<dyn std::error::Error>> {
    let mut store = KnowledgeStore::open(database)?;
    let mut input = io::stdin().lock();
    let mut output = io::BufWriter::new(io::stdout().lock());
    let mut line = Vec::new();
    loop {
        line.clear();
        loop {
            let chunk = input.fill_buf()?;
            if chunk.is_empty() {
                break;
            }
            let newline = chunk.iter().position(|byte| *byte == b'\n');
            let size = newline.map_or(chunk.len(), |index| index + 1);
            if line.len() + size > MAX_REQUEST_BYTES {
                let error = failure(Value::Null, -32600, "request exceeds the 16 MiB limit");
                output.write_all(error.as_bytes())?;
                writeln!(output)?;
                output.flush()?;
                return Err("RPC input exceeded the framing limit".into());
            }
            line.extend_from_slice(&chunk[..size]);
            input.consume(size);
            if newline.is_some() {
                break;
            }
        }
        if line.is_empty() {
            break;
        }
        output.write_all(respond(&mut store, &line).as_bytes())?;
        writeln!(output)?;
        output.flush()?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::respond;
    use serde_json::Value;
    use tavro_knowledge::KnowledgeStore;

    #[test]
    fn lone_surrogate_json_rpc_frame_returns_parse_error_and_store_stays_healthy() {
        let dir = tempfile::tempdir().unwrap();
        let mut store = KnowledgeStore::open(dir.path().join("knowledge.sqlite")).unwrap();
        let bad = br#"{"jsonrpc":"2.0","id":"1","method":"knowledge.search","params":{"query":"\ud800"}}"#;
        let err_reply: Value = serde_json::from_str(&respond(&mut store, bad)).unwrap();
        assert_eq!(err_reply["error"]["code"], -32700);

        let good = br#"{"jsonrpc":"2.0","id":"2","method":"knowledge.search","params":{"query":""}}"#;
        let ok_reply: Value = serde_json::from_str(&respond(&mut store, good)).unwrap();
        assert_eq!(ok_reply["id"], "2");
        assert_eq!(ok_reply["result"]["total"], 0);
    }
}
