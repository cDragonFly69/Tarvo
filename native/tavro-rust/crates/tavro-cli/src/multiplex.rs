use crate::base64;
use serde::Deserialize;
use serde_json::Value;
use serde_json::value::RawValue;
use std::collections::HashMap;
use std::io::{self, BufRead, Cursor, Write};
use std::time::Duration;
use tavro_tools::serve_tools_policy_ops;
use tavro_usage::{ClaudeProjectionSession, Projection, Provider, RawUsageSession};
use tavro_workspace::file_io::serve_workspace_file_io;
use tavro_workspace::path_safety::serve_workspace_file_auth;
use tavro_workspace::serve_workspace_catalog_ops;

pub const DEFAULT_MAX_LINE_BYTES: usize = 128 * 1024 * 1024;
const MAX_SESSIONS: usize = 128;
const MAX_SESSION_BUFFER_BYTES: usize = 256 * 1024 * 1024;
const MAX_PING_DELAY_MS: u64 = 2_000;

#[derive(Deserialize)]
struct Frame {
    id: Value,
    service: String,
    #[serde(default)]
    op: Option<String>,
    #[serde(default)]
    params: Option<Box<RawValue>>,
}

#[derive(Deserialize)]
#[serde(rename_all = "lowercase")]
enum ProjectionName {
    Retained,
    Sessions,
    Daily,
}

impl From<ProjectionName> for Projection {
    fn from(value: ProjectionName) -> Self {
        match value {
            ProjectionName::Retained => Projection::Retained,
            ProjectionName::Sessions => Projection::Sessions,
            ProjectionName::Daily => Projection::Daily,
        }
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ClaudeOpenParams {
    fallback_session_id: String,
    input_bytes: u64,
    locale: String,
    #[serde(default)]
    data: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct UsageOpenParams {
    provider: Provider,
    projection: Option<ProjectionName>,
    now_ms: i64,
    locale: String,
    raw_records: Option<bool>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct UsageOpenBatchParams {
    provider: Provider,
    projection: Option<ProjectionName>,
    now_ms: i64,
    locale: String,
    raw_records: Option<bool>,
    data: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct RollupOpenParams {
    projection: ProjectionName,
    merge: Option<bool>,
    locale: String,
}

#[derive(Deserialize)]
struct DataParams {
    session: String,
    data: String,
}

#[derive(Deserialize)]
struct SessionParams {
    session: String,
}

#[derive(Deserialize)]
struct UsageFinalizeParams {
    session: String,
    #[serde(default)]
    data: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ClaudeProjectParams {
    session: String,
    context: Box<RawValue>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct PingParams {
    delay_ms: Option<u64>,
}

struct RollupSession {
    projection: Projection,
    merge: bool,
    locale: String,
    input: Vec<u8>,
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum SessionService {
    ClaudeProjection,
    Usage,
    ClaudeRollups,
}

enum Session {
    ClaudeProjection(ClaudeProjectionSession),
    Usage(Box<RawUsageSession>),
    ClaudeRollups(RollupSession),
}

impl Session {
    fn service(&self) -> SessionService {
        match self {
            Self::ClaudeProjection(_) => SessionService::ClaudeProjection,
            Self::Usage(_) => SessionService::Usage,
            Self::ClaudeRollups(_) => SessionService::ClaudeRollups,
        }
    }
}

struct MultiplexState {
    sessions: HashMap<String, Session>,
    next_session: u64,
}

enum BoundedLine {
    Eof,
    Line(Vec<u8>),
    TooLong,
}

pub fn serve<R: BufRead, W: Write>(
    mut reader: R,
    mut writer: W,
    max_line_bytes: usize,
) -> io::Result<()> {
    let mut state = MultiplexState {
        sessions: HashMap::new(),
        next_session: 1,
    };
    loop {
        let line = match read_bounded_line(&mut reader, max_line_bytes)? {
            BoundedLine::Eof => break,
            BoundedLine::TooLong => {
                write_response(
                    &mut writer,
                    &Value::Null,
                    &Err(format!(
                        "multiplex request exceeds {max_line_bytes} byte line limit"
                    )),
                )?;
                continue;
            }
            BoundedLine::Line(line) => line,
        };
        if line.iter().all(|byte| byte.is_ascii_whitespace()) {
            continue;
        }
        let frame: Frame = match serde_json::from_slice(&line) {
            Ok(frame) => frame,
            Err(error) => {
                write_response(
                    &mut writer,
                    &Value::Null,
                    &Err(format!("invalid multiplex frame: {error}")),
                )?;
                continue;
            }
        };
        if !matches!(&frame.id, Value::String(_) | Value::Number(_)) {
            write_response(
                &mut writer,
                &Value::Null,
                &Err("multiplex frame requires a string or numeric id".into()),
            )?;
            continue;
        }
        if frame.service == "system" && frame.op.as_deref() == Some("shutdown") {
            write_response(&mut writer, &frame.id, &Ok(b"{}".to_vec()))?;
            break;
        }
        let result = handle_frame(&mut state, &frame);
        write_response(&mut writer, &frame.id, &result)?;
    }
    state.sessions.clear();
    Ok(())
}

fn read_bounded_line<R: BufRead>(reader: &mut R, limit: usize) -> io::Result<BoundedLine> {
    let mut line = Vec::new();
    let mut too_long = false;
    loop {
        let available = reader.fill_buf()?;
        if available.is_empty() {
            return Ok(if too_long {
                BoundedLine::TooLong
            } else if line.is_empty() {
                BoundedLine::Eof
            } else {
                BoundedLine::Line(line)
            });
        }
        if let Some(position) = available.iter().position(|byte| *byte == b'\n') {
            let take = position + 1;
            if !too_long {
                if line.len() + take > limit {
                    too_long = true;
                    line = Vec::new();
                } else {
                    line.extend_from_slice(&available[..take]);
                }
            }
            reader.consume(take);
            return Ok(if too_long {
                BoundedLine::TooLong
            } else {
                BoundedLine::Line(line)
            });
        }
        let take = available.len();
        if !too_long {
            if line.len() + take > limit {
                too_long = true;
                line = Vec::new();
            } else {
                line.extend_from_slice(available);
            }
        }
        reader.consume(take);
    }
}

fn write_response<W: Write>(
    writer: &mut W,
    id: &Value,
    result: &Result<Vec<u8>, String>,
) -> io::Result<()> {
    writer.write_all(b"{\"id\":")?;
    serde_json::to_writer(&mut *writer, id)?;
    match result {
        Ok(raw) => {
            writer.write_all(b",\"ok\":true,\"result\":")?;
            if raw.is_empty() {
                writer.write_all(b"{}")?;
            } else {
                writer.write_all(raw)?;
            }
        }
        Err(message) => {
            writer.write_all(b",\"ok\":false,\"error\":")?;
            serde_json::to_writer(&mut *writer, message)?;
        }
    }
    writer.write_all(b"}\n")?;
    writer.flush()
}

fn trim_ascii(bytes: &[u8]) -> &[u8] {
    let start = bytes
        .iter()
        .position(|byte| !byte.is_ascii_whitespace())
        .unwrap_or(bytes.len());
    let end = bytes
        .iter()
        .rposition(|byte| !byte.is_ascii_whitespace())
        .map_or(start, |index| index + 1);
    &bytes[start..end]
}

fn handle_frame(state: &mut MultiplexState, frame: &Frame) -> Result<Vec<u8>, String> {
    let op = frame.op.as_deref().unwrap_or("call");
    match frame.service.as_str() {
        "workspace-file-io"
        | "workspace-file-auth"
        | "workspace-catalog-ops"
        | "tools-policy-ops"
        | "opencode-history" => {
            if op != "call" {
                return Err(format!("unsupported op {op} for {}", frame.service));
            }
            let params = frame
                .params
                .as_ref()
                .ok_or_else(|| format!("{} requires params", frame.service))?;
            if frame.service == "opencode-history" {
                return tavro_history::handle_opencode_history_request(params.get())
                    .map_err(|error| format!("opencode-history failed: {error}"));
            }
            call_line_service(&frame.service, params.get().as_bytes())
        }
        "claude-projection" | "usage" | "claude-rollups" => handle_session_op(state, frame, op),
        "system" => match op {
            "ping" => {
                let params: PingParams = parse_params(frame)?;
                if let Some(delay) = params.delay_ms
                    && delay > 0
                {
                    std::thread::sleep(Duration::from_millis(delay.min(MAX_PING_DELAY_MS)));
                }
                Ok(br#"{"pong":true}"#.to_vec())
            }
            _ => Err(format!("unsupported system op {op}")),
        },
        other => Err(format!("unknown multiplex service: {other}")),
    }
}

fn call_line_service(service: &str, params: &[u8]) -> Result<Vec<u8>, String> {
    let mut input = Vec::with_capacity(params.len() + 1);
    input.extend_from_slice(params);
    input.push(b'\n');
    let mut output = Vec::new();
    let result = match service {
        "workspace-file-io" => serve_workspace_file_io(Cursor::new(&input), &mut output),
        "workspace-file-auth" => serve_workspace_file_auth(Cursor::new(&input), &mut output),
        "workspace-catalog-ops" => serve_workspace_catalog_ops(Cursor::new(&input), &mut output),
        "tools-policy-ops" => serve_tools_policy_ops(Cursor::new(&input), &mut output),
        other => return Err(format!("unknown multiplex service: {other}")),
    };
    result.map_err(|error| format!("{service} failed: {error}"))?;
    let trimmed = trim_ascii(&output);
    if trimmed.is_empty() {
        return Err(format!("{service} returned no response"));
    }
    Ok(trimmed.to_vec())
}

fn parse_params<T: for<'de> Deserialize<'de>>(frame: &Frame) -> Result<T, String> {
    let raw = frame.params.as_ref().map_or("{}", |value| value.get());
    serde_json::from_str(raw).map_err(|error| {
        format!(
            "invalid params for {}/{}: {error}",
            frame.service,
            frame.op.as_deref().unwrap_or("call")
        )
    })
}

fn decode_data(data: &str) -> Result<Vec<u8>, String> {
    base64::decode(data).map_err(|error| format!("invalid base64 data: {error}"))
}

fn open_session(state: &mut MultiplexState, session: Session) -> Result<Vec<u8>, String> {
    if state.sessions.len() >= MAX_SESSIONS {
        return Err(format!(
            "multiplex session limit reached ({MAX_SESSIONS} concurrent sessions)"
        ));
    }
    let id = format!("s{}", state.next_session);
    state.next_session += 1;
    state.sessions.insert(id.clone(), session);
    serde_json::to_vec(&serde_json::json!({ "session": id }))
        .map_err(|error| format!("failed to serialize session id: {error}"))
}

fn take_service_session(
    state: &mut MultiplexState,
    session_id: &str,
    service: SessionService,
) -> Result<Session, String> {
    let Some(session) = state.sessions.get(session_id) else {
        return Err(format!("unknown multiplex session: {session_id}"));
    };
    if session.service() != service {
        return Err("session belongs to another service".into());
    }
    state
        .sessions
        .remove(session_id)
        .ok_or_else(|| format!("unknown multiplex session: {session_id}"))
}

fn close_service_session(
    state: &mut MultiplexState,
    session_id: &str,
    service: SessionService,
) -> Result<(), String> {
    if let Some(session) = state.sessions.get(session_id)
        && session.service() != service
    {
        return Err("session belongs to another service".into());
    }
    state.sessions.remove(session_id);
    Ok(())
}

fn handle_session_op(
    state: &mut MultiplexState,
    frame: &Frame,
    op: &str,
) -> Result<Vec<u8>, String> {
    match frame.service.as_str() {
        "claude-projection" => handle_claude_projection(state, frame, op),
        "usage" => handle_usage(state, frame, op),
        "claude-rollups" => handle_rollups(state, frame, op),
        other => Err(format!("unknown multiplex service: {other}")),
    }
}

fn handle_claude_projection(
    state: &mut MultiplexState,
    frame: &Frame,
    op: &str,
) -> Result<Vec<u8>, String> {
    match op {
        "open" => {
            let params: ClaudeOpenParams = parse_params(frame)?;
            let mut session = ClaudeProjectionSession::new(
                params.fallback_session_id,
                params.input_bytes,
                params.locale,
            )
            .map_err(|error| error.to_string())?;
            if let Some(data) = params.data {
                let bytes = decode_data(&data)?;
                session.write(&bytes).map_err(|error| error.to_string())?;
            }
            open_session(state, Session::ClaudeProjection(session))
        }
        "write" => {
            let params: DataParams = parse_params(frame)?;
            let session_id = params.session;
            let bytes = decode_data(&params.data)?;
            let mut session =
                take_service_session(state, &session_id, SessionService::ClaudeProjection)?;
            let Session::ClaudeProjection(projection) = &mut session else {
                return Err("session belongs to another service".into());
            };
            projection
                .write(&bytes)
                .map_err(|error| error.to_string())?;
            state.sessions.insert(session_id, session);
            Ok(b"{}".to_vec())
        }
        "prepare" => {
            let params: SessionParams = parse_params(frame)?;
            let session_id = params.session;
            let mut session =
                take_service_session(state, &session_id, SessionService::ClaudeProjection)?;
            let Session::ClaudeProjection(projection) = &mut session else {
                return Err("session belongs to another service".into());
            };
            let prepared = projection.prepare().map_err(|error| error.to_string())?;
            state.sessions.insert(session_id, session);
            Ok(prepared)
        }
        "project" => {
            let params: ClaudeProjectParams = parse_params(frame)?;
            let session_id = params.session;
            let mut session =
                take_service_session(state, &session_id, SessionService::ClaudeProjection)?;
            let Session::ClaudeProjection(projection) = &mut session else {
                return Err("session belongs to another service".into());
            };
            projection
                .project(params.context.get().as_bytes())
                .map_err(|error| error.to_string())
        }
        "close" => {
            let params: SessionParams = parse_params(frame)?;
            close_service_session(state, &params.session, SessionService::ClaudeProjection)?;
            Ok(b"{}".to_vec())
        }
        other => Err(format!("unsupported op {other} for claude-projection")),
    }
}

fn usage_batch_response(output: &[u8]) -> Result<Vec<u8>, String> {
    let trimmed = trim_ascii(output);
    if trimmed.is_empty() {
        return Err("Rust usage batch produced no output".into());
    }
    if std::str::from_utf8(trimmed)
        .map_err(|error| error.to_string())?
        .contains('\n')
    {
        return Err("Unexpected multiple Rust usage batch responses.".into());
    }
    Ok(trimmed.to_vec())
}

fn handle_usage(state: &mut MultiplexState, frame: &Frame, op: &str) -> Result<Vec<u8>, String> {
    match op {
        "open" => {
            let params: UsageOpenParams = parse_params(frame)?;
            let projection: Projection =
                params.projection.unwrap_or(ProjectionName::Retained).into();
            let session = RawUsageSession::new(
                params.provider,
                projection,
                params.now_ms,
                &params.locale,
                params.raw_records.unwrap_or(false),
            )
            .map_err(|error| error.to_string())?;
            open_session(state, Session::Usage(Box::new(session)))
        }
        "openBatch" => {
            let params: UsageOpenBatchParams = parse_params(frame)?;
            let projection: Projection =
                params.projection.unwrap_or(ProjectionName::Retained).into();
            let mut session = RawUsageSession::new(
                params.provider,
                projection,
                params.now_ms,
                &params.locale,
                params.raw_records.unwrap_or(false),
            )
            .map_err(|error| error.to_string())?;
            let bytes = decode_data(&params.data)?;
            let output = session.feed(&bytes).map_err(|error| error.to_string())?;
            if state.sessions.len() >= MAX_SESSIONS {
                return Err(format!(
                    "multiplex session limit reached ({MAX_SESSIONS} concurrent sessions)"
                ));
            }
            let batch = usage_batch_response(&output)?;
            let id = format!("s{}", state.next_session);
            state.next_session += 1;
            state
                .sessions
                .insert(id.clone(), Session::Usage(Box::new(session)));
            let mut response = b"{\"session\":".to_vec();
            serde_json::to_writer(&mut response, &id)
                .map_err(|error| format!("failed to serialize session id: {error}"))?;
            response.extend_from_slice(b",\"batch\":");
            response.extend_from_slice(&batch);
            response.push(b'}');
            Ok(response)
        }
        "write" | "batch" => {
            let params: DataParams = parse_params(frame)?;
            let session_id = params.session;
            let bytes = decode_data(&params.data)?;
            let mut session = take_service_session(state, &session_id, SessionService::Usage)?;
            let Session::Usage(usage) = &mut session else {
                return Err("session belongs to another service".into());
            };
            let output = usage.feed(&bytes).map_err(|error| error.to_string())?;
            state.sessions.insert(session_id, session);
            if op == "batch" {
                usage_batch_response(&output)
            } else {
                if !trim_ascii(&output).is_empty() {
                    return Err("Unsolicited Rust usage output before finalization.".into());
                }
                Ok(b"{}".to_vec())
            }
        }
        "finalize" => {
            let params: UsageFinalizeParams = parse_params(frame)?;
            let mut session = take_service_session(state, &params.session, SessionService::Usage)?;
            let Session::Usage(usage) = &mut session else {
                return Err("session belongs to another service".into());
            };
            if let Some(data) = params.data {
                let bytes = decode_data(&data)?;
                let output = usage.feed(&bytes).map_err(|error| error.to_string())?;
                if !trim_ascii(&output).is_empty() {
                    return Err("Unsolicited Rust usage output before finalization.".into());
                }
            }
            let Session::Usage(usage) = session else {
                return Err("session belongs to another service".into());
            };
            let (aggregation, output) = (*usage).finish().map_err(|error| error.to_string())?;
            debug_assert!(output.is_empty());
            serde_json::to_vec(&aggregation)
                .map_err(|error| format!("failed to serialize usage aggregation: {error}"))
        }
        "close" => {
            let params: SessionParams = parse_params(frame)?;
            close_service_session(state, &params.session, SessionService::Usage)?;
            Ok(b"{}".to_vec())
        }
        other => Err(format!("unsupported op {other} for usage")),
    }
}

fn handle_rollups(state: &mut MultiplexState, frame: &Frame, op: &str) -> Result<Vec<u8>, String> {
    match op {
        "open" => {
            let params: RollupOpenParams = parse_params(frame)?;
            let session = RollupSession {
                projection: params.projection.into(),
                merge: params.merge.unwrap_or(false),
                locale: params.locale,
                input: Vec::new(),
            };
            open_session(state, Session::ClaudeRollups(session))
        }
        "write" => {
            let params: DataParams = parse_params(frame)?;
            let session_id = params.session;
            let bytes = decode_data(&params.data)?;
            let mut session =
                take_service_session(state, &session_id, SessionService::ClaudeRollups)?;
            let Session::ClaudeRollups(rollups) = &mut session else {
                return Err("session belongs to another service".into());
            };
            if rollups.input.len() + bytes.len() > MAX_SESSION_BUFFER_BYTES {
                return Err("rollup input exceeds 256 MiB".into());
            }
            rollups.input.extend_from_slice(&bytes);
            state.sessions.insert(session_id, session);
            Ok(b"{}".to_vec())
        }
        "finalize" => {
            let params: SessionParams = parse_params(frame)?;
            let session =
                take_service_session(state, &params.session, SessionService::ClaudeRollups)?;
            let Session::ClaudeRollups(rollups) = session else {
                return Err("session belongs to another service".into());
            };
            let aggregation = tavro_usage::aggregate_claude_input(
                &rollups.input[..],
                rollups.projection,
                rollups.merge,
                &rollups.locale,
            )
            .map_err(|error| error.to_string())?;
            let mut output = Vec::new();
            aggregation
                .write(&mut output)
                .map_err(|error| error.to_string())?;
            output.write_all(b"\n").map_err(|error| error.to_string())?;
            let payload = base64::encode(&output);
            serde_json::to_vec(&serde_json::json!({ "data": payload }))
                .map_err(|error| format!("failed to serialize rollups response: {error}"))
        }
        "close" => {
            let params: SessionParams = parse_params(frame)?;
            close_service_session(state, &params.session, SessionService::ClaudeRollups)?;
            Ok(b"{}".to_vec())
        }
        other => Err(format!("unsupported op {other} for claude-rollups")),
    }
}

#[cfg(test)]
mod tests {
    use super::{BoundedLine, Frame, MultiplexState, handle_frame, read_bounded_line, serve};
    use crate::base64;
    use serde_json::Value;
    use std::io::Cursor;

    fn frame(line: &str) -> Frame {
        serde_json::from_str(line).unwrap()
    }

    fn response(lines: &str, max_line_bytes: usize) -> Vec<Value> {
        let mut output = Vec::new();
        serve(Cursor::new(lines.as_bytes()), &mut output, max_line_bytes).unwrap();
        String::from_utf8(output)
            .unwrap()
            .lines()
            .map(|line| serde_json::from_str(line).unwrap())
            .collect()
    }

    #[test]
    fn bounded_line_reader_reports_overflow_without_retaining_data() {
        let mut input = Cursor::new(b"1234567890\nok\n".as_slice());
        assert!(matches!(
            read_bounded_line(&mut input, 4).unwrap(),
            BoundedLine::TooLong
        ));
        match read_bounded_line(&mut input, 4).unwrap() {
            BoundedLine::Line(line) => assert_eq!(line, b"ok\n"),
            _ => panic!("expected next line after overflowing line"),
        }
        assert!(matches!(
            read_bounded_line(&mut input, 4).unwrap(),
            BoundedLine::Eof
        ));
    }

    #[test]
    fn oversized_and_malformed_frames_respond_and_keep_session_alive() {
        let big = "x".repeat(200);
        let reject_line =
            "{\"id\":1,\"service\":\"system\",\"op\":\"ping\",\"params\":{\"delayMs\":0}}\n";
        let replies = response(
            &format!("{big}\nnot-json\n{reject_line}"),
            reject_line.len(),
        );
        assert_eq!(replies.len(), 3);
        assert_eq!(replies[0]["ok"], false);
        assert_eq!(replies[0]["id"], Value::Null);
        assert!(
            replies[0]["error"]
                .as_str()
                .unwrap()
                .contains("byte line limit")
        );
        assert_eq!(replies[1]["ok"], false);
        assert_eq!(replies[2]["ok"], true);
        assert_eq!(replies[2]["id"], 1);
        assert_eq!(replies[2]["result"]["pong"], true);
    }

    #[test]
    fn calls_existing_line_services_through_the_multiplex_envelope() {
        let mut state = MultiplexState {
            sessions: Default::default(),
            next_session: 1,
        };
        let request = frame(
            r#"{"id":"a","service":"workspace-file-auth","op":"call","params":{"op":"is_descendant_or_equal","targetPath":"/tmp/a/b","basePath":"/tmp/a"}}"#,
        );
        let result = handle_frame(&mut state, &request).unwrap();
        let value: Value = serde_json::from_slice(&result).unwrap();
        assert_eq!(value["ok"], true);
        assert_eq!(value["result"], true);

        let unknown = frame(r#"{"id":"b","service":"missing","op":"call","params":{}}"#);
        assert!(handle_frame(&mut state, &unknown).is_err());
    }

    #[test]
    fn usage_session_aggregates_normalized_events_and_frees_on_close() {
        let mut state = MultiplexState {
            sessions: Default::default(),
            next_session: 1,
        };
        let open = frame(
            r#"{"id":1,"service":"usage","op":"open","params":{"provider":"muse","projection":"retained","nowMs":1765152000000,"locale":"en-US","rawRecords":false}}"#,
        );
        let opened: Value =
            serde_json::from_slice(&handle_frame(&mut state, &open).unwrap()).unwrap();
        let session = opened["session"].as_str().unwrap().to_string();
        let event = serde_json::json!({
            "sessionId":"s1","timestamp":"2026-12-07T00:00:00.000Z","day":"2026-12-07",
            "model":null,"projectKey":"p","projectLabel":"P","repoId":null,"worktreeId":null,
            "inputTokens":10,"cachedInputTokens":0,"outputTokens":5,"reasoningOutputTokens":0,"totalTokens":15
        });
        let data = base64::encode(format!("{event}\n").as_bytes());
        let write = frame(&format!(
            r#"{{"id":2,"service":"usage","op":"write","params":{{"session":"{session}","data":"{data}"}}}}"#
        ));
        assert_eq!(
            serde_json::from_slice::<Value>(&handle_frame(&mut state, &write).unwrap()).unwrap(),
            serde_json::json!({})
        );
        let finalize = frame(&format!(
            r#"{{"id":3,"service":"usage","op":"finalize","params":{{"session":"{session}"}}}}"#
        ));
        let result: Value =
            serde_json::from_slice(&handle_frame(&mut state, &finalize).unwrap()).unwrap();
        assert_eq!(result["sessions"].as_array().unwrap().len(), 1);
        assert_eq!(result["sessions"][0]["totalTokens"].as_f64(), Some(15.0));
        assert!(state.sessions.is_empty());
    }

    #[test]
    fn cross_service_ops_reject_and_preserve_the_owner_session() {
        let mut state = MultiplexState {
            sessions: Default::default(),
            next_session: 1,
        };
        let open_usage = frame(
            r#"{"id":1,"service":"usage","op":"open","params":{"provider":"muse","projection":"retained","nowMs":1765152000000,"locale":"en-US","rawRecords":false}}"#,
        );
        let opened: Value =
            serde_json::from_slice(&handle_frame(&mut state, &open_usage).unwrap()).unwrap();
        let usage_session = opened["session"].as_str().unwrap().to_string();
        let wrong_write = frame(&format!(
            r#"{{"id":2,"service":"claude-projection","op":"write","params":{{"session":"{usage_session}","data":""}}}}"#
        ));
        assert!(
            handle_frame(&mut state, &wrong_write)
                .unwrap_err()
                .contains("another service")
        );
        assert!(state.sessions.contains_key(&usage_session));
        let wrong_close = frame(&format!(
            r#"{{"id":3,"service":"claude-projection","op":"close","params":{{"session":"{usage_session}"}}}}"#
        ));
        assert!(
            handle_frame(&mut state, &wrong_close)
                .unwrap_err()
                .contains("another service")
        );
        assert!(state.sessions.contains_key(&usage_session));
        let finalize = frame(&format!(
            r#"{{"id":4,"service":"usage","op":"finalize","params":{{"session":"{usage_session}"}}}}"#
        ));
        let aggregate: Value =
            serde_json::from_slice(&handle_frame(&mut state, &finalize).unwrap()).unwrap();
        assert_eq!(aggregate["sessions"].as_array().unwrap().len(), 0);
        assert!(state.sessions.is_empty());

        let open_claude = frame(
            r#"{"id":5,"service":"claude-projection","op":"open","params":{"fallbackSessionId":"fallback","inputBytes":0,"locale":"en-US"}}"#,
        );
        let claude_opened: Value =
            serde_json::from_slice(&handle_frame(&mut state, &open_claude).unwrap()).unwrap();
        let claude_session = claude_opened["session"].as_str().unwrap().to_string();
        let usage_write = frame(&format!(
            r#"{{"id":6,"service":"usage","op":"write","params":{{"session":"{claude_session}","data":""}}}}"#
        ));
        assert!(
            handle_frame(&mut state, &usage_write)
                .unwrap_err()
                .contains("another service")
        );
        assert!(state.sessions.contains_key(&claude_session));
        let close_claude = frame(&format!(
            r#"{{"id":7,"service":"claude-projection","op":"close","params":{{"session":"{claude_session}"}}}}"#
        ));
        handle_frame(&mut state, &close_claude).unwrap();
        assert!(!state.sessions.contains_key(&claude_session));
    }

    #[test]
    fn opencode_history_service_matches_one_shot_response() {
        let mut state = MultiplexState {
            sessions: Default::default(),
            next_session: 1,
        };
        let request_json =
            r#"{"kind":"signal","dbPath":"/nonexistent/opencode-perf2.db","sessionId":"s1"}"#;
        let one_shot = tavro_history::handle_opencode_history_request(request_json).unwrap();
        let expected: Value = serde_json::from_slice(&one_shot).unwrap();
        let request_frame = frame(&format!(
            r#"{{"id":1,"service":"opencode-history","op":"call","params":{request_json}}}"#
        ));
        let multiplexed: Value =
            serde_json::from_slice(&handle_frame(&mut state, &request_frame).unwrap()).unwrap();
        assert_eq!(multiplexed, expected);
        assert_eq!(multiplexed["kind"], "opencodeError");

        let wrong_op = frame(
            r#"{"id":2,"service":"opencode-history","op":"open","params":{"kind":"signal"}}"#,
        );
        assert!(
            handle_frame(&mut state, &wrong_op)
                .unwrap_err()
                .contains("unsupported op")
        );
        let invalid = frame(
            r#"{"id":3,"service":"opencode-history","op":"call","params":{"kind":"signal"}}"#,
        );
        assert!(
            handle_frame(&mut state, &invalid)
                .unwrap_err()
                .contains("opencode-history failed")
        );
    }

    #[test]
    fn claude_projection_session_reports_truncated_range() {
        let mut state = MultiplexState {
            sessions: Default::default(),
            next_session: 1,
        };
        let open = frame(
            r#"{"id":1,"service":"claude-projection","op":"open","params":{"fallbackSessionId":"f","inputBytes":5,"locale":"en-US"}}"#,
        );
        let opened: Value =
            serde_json::from_slice(&handle_frame(&mut state, &open).unwrap()).unwrap();
        let session = opened["session"].as_str().unwrap();
        let prepare = frame(&format!(
            r#"{{"id":2,"service":"claude-projection","op":"prepare","params":{{"session":"{session}"}}}}"#
        ));
        let error = handle_frame(&mut state, &prepare).unwrap_err();
        assert!(error.contains("truncated snapshot range"));
        assert!(state.sessions.is_empty());
    }
}
