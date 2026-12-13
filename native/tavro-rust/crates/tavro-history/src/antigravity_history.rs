use crate::{
    HistoryError,
    chat_types::{NativeChatBlock, NativeChatMessage, extract_js_trimmed, is_js_whitespace_char},
    claude_history::parse_timestamp,
    codex_line::{CodexLineFramer, FramedLine, MAX_RECORD_BYTES},
};
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use std::{
    collections::VecDeque,
    io::{BufRead, Read, Write},
};

const MAX_COMMAND_BYTES: usize = 64 * 1024;
const MAX_CHUNK_BYTES: usize = 1024 * 1024;
const MAX_BATCH_EVENTS: usize = 256;
const MAX_BATCH_BYTES: usize = 128 * 1024;

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AntigravityStreamConfig {
    #[serde(default)]
    pub emit_line: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AntigravityHistoryEvent {
    pub offset: u64,
    pub line_index: u64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub record_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub message: Option<NativeChatMessage>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub line: Option<String>,
}

#[derive(Serialize)]
#[serde(tag = "kind")]
enum AntigravityResponse {
    #[serde(rename = "antigravityBatch")]
    Batch {
        events: Vec<AntigravityHistoryEvent>,
        more: bool,
        #[serde(rename = "consumedBytes", skip_serializing_if = "Option::is_none")]
        consumed_bytes: Option<u64>,
    },
    #[serde(rename = "antigravityError")]
    Error { message: String },
    #[serde(rename = "antigravityHistoryDone")]
    Done {
        #[serde(rename = "totalBytes")]
        total_bytes: u64,
    },
}

struct AntigravityStreamProcessor {
    config: AntigravityStreamConfig,
    framer: CodexLineFramer,
    offset: u64,
    line_index: u64,
    pending: VecDeque<AntigravityHistoryEvent>,
}

impl AntigravityStreamProcessor {
    fn new(config: AntigravityStreamConfig) -> Self {
        Self {
            config,
            framer: CodexLineFramer::new(MAX_RECORD_BYTES),
            offset: 0,
            line_index: 0,
            pending: VecDeque::new(),
        }
    }

    fn push_chunk(&mut self, chunk: &[u8]) -> Result<(), String> {
        let mut lines = Vec::new();
        self.framer.push_chunk(chunk, |framed| {
            lines.push(framed);
            Ok(())
        })?;
        for framed in lines {
            self.process_line(framed);
        }
        Ok(())
    }

    fn finish(&mut self) -> Result<u64, String> {
        let mut lines = Vec::new();
        self.framer.finish(|framed| {
            lines.push(framed);
            Ok(())
        })?;
        for framed in lines {
            self.process_line(framed);
        }
        Ok(self.offset)
    }

    fn process_line(&mut self, framed: FramedLine) {
        let line_offset = self.offset;
        self.offset = self.offset.saturating_add(framed.byte_length as u64);
        if framed.line.trim_matches(is_js_whitespace_char).is_empty() {
            return;
        }
        let line_index = self.line_index;
        self.line_index += 1;

        let decoded = serde_json::from_str::<Value>(&framed.line)
            .ok()
            .and_then(|v| match v {
                Value::Object(m) => decode_antigravity_record(&m),
                _ => None,
            });

        if !self.config.emit_line && decoded.is_none() {
            return;
        }

        let (record_id, message) = match decoded {
            Some((id, msg)) => (Some(id), Some(msg)),
            None => (None, None),
        };

        self.pending.push_back(AntigravityHistoryEvent {
            offset: line_offset,
            line_index,
            record_id,
            message,
            line: self.config.emit_line.then_some(framed.line),
        });
    }

    fn drain_page(&mut self) -> (Vec<AntigravityHistoryEvent>, bool) {
        let mut events = Vec::new();
        let mut bytes = 0usize;
        while let Some(front) = self.pending.front() {
            let est = front.line.as_ref().map_or(0, String::len)
                + front.record_id.as_ref().map_or(0, String::len)
                + front
                    .message
                    .as_ref()
                    .and_then(|m| serde_json::to_vec(m).ok())
                    .map_or(0, |v| v.len())
                + 64;
            if !events.is_empty()
                && (events.len() >= MAX_BATCH_EVENTS || bytes + est > MAX_BATCH_BYTES)
            {
                break;
            }
            bytes += est;
            if let Some(event) = self.pending.pop_front() {
                events.push(event);
            }
        }
        (events, !self.pending.is_empty())
    }
}

pub fn serve_antigravity_history<R: BufRead, W: Write>(
    mut input: R,
    mut output: W,
) -> Result<(), HistoryError> {
    let mut header_buf = Vec::new();
    let mut chunk_buf = Vec::new();
    let mut active: Option<AntigravityStreamProcessor> = None;
    let mut total_bytes = 0u64;

    loop {
        header_buf.clear();
        let count = input
            .by_ref()
            .take((MAX_COMMAND_BYTES + 1) as u64)
            .read_until(b'\n', &mut header_buf)?;
        if count == 0 {
            if active.is_some() {
                return Err(HistoryError::Invalid(
                    "Antigravity history input ended with an incomplete stream".into(),
                ));
            }
            write_response(&mut output, &AntigravityResponse::Done { total_bytes })?;
            return Ok(());
        }
        if count > MAX_COMMAND_BYTES || !header_buf.ends_with(b"\n") {
            return Err(HistoryError::Invalid(
                "Invalid Antigravity history command header".into(),
            ));
        }
        let command = std::str::from_utf8(&header_buf)
            .map_err(|_| {
                HistoryError::Invalid("Invalid Antigravity history command encoding".into())
            })?
            .trim_end_matches('\n');

        if let Some(rest) = command.strip_prefix("@antigravity_start ") {
            if active.is_some() {
                return Err(HistoryError::Invalid(
                    "Unexpected @antigravity_start while another stream is active".into(),
                ));
            }
            let config: AntigravityStreamConfig = serde_json::from_str(rest)?;
            active = Some(AntigravityStreamProcessor::new(config));
            continue;
        }

        if let Some(rest) = command.strip_prefix("@antigravity_chunk ") {
            let len = rest
                .parse::<usize>()
                .ok()
                .filter(|l| *l <= MAX_CHUNK_BYTES)
                .ok_or_else(|| HistoryError::Invalid("Invalid Antigravity chunk length".into()))?;
            chunk_buf.resize(len, 0);
            input.read_exact(&mut chunk_buf)?;
            let Some(proc) = active.as_mut() else {
                return Err(HistoryError::Invalid(
                    "Unexpected @antigravity_chunk without active stream".into(),
                ));
            };
            match proc.push_chunk(&chunk_buf) {
                Ok(()) => {
                    let (events, more) = proc.drain_page();
                    write_response(
                        &mut output,
                        &AntigravityResponse::Batch {
                            events,
                            more,
                            consumed_bytes: None,
                        },
                    )?;
                }
                Err(message) => {
                    active = None;
                    write_response(&mut output, &AntigravityResponse::Error { message })?;
                }
            }
            continue;
        }

        if command == "@antigravity_next" {
            let Some(proc) = active.as_mut() else {
                return Err(HistoryError::Invalid(
                    "Unexpected @antigravity_next without active stream".into(),
                ));
            };
            let (events, more) = proc.drain_page();
            write_response(
                &mut output,
                &AntigravityResponse::Batch {
                    events,
                    more,
                    consumed_bytes: None,
                },
            )?;
            continue;
        }

        if command == "@antigravity_end" {
            let Some(proc) = active.as_mut() else {
                return Err(HistoryError::Invalid(
                    "Unexpected @antigravity_end without active stream".into(),
                ));
            };
            match proc.finish() {
                Ok(consumed) => {
                    total_bytes = total_bytes.saturating_add(consumed);
                    let (events, more) = proc.drain_page();
                    if !more {
                        active = None;
                    }
                    write_response(
                        &mut output,
                        &AntigravityResponse::Batch {
                            events,
                            more,
                            consumed_bytes: Some(consumed),
                        },
                    )?;
                }
                Err(message) => {
                    active = None;
                    write_response(&mut output, &AntigravityResponse::Error { message })?;
                }
            }
            continue;
        }

        if command == "@antigravity_drain_done" {
            let Some(proc) = active.as_mut() else {
                return Err(HistoryError::Invalid(
                    "Unexpected @antigravity_drain_done without active stream".into(),
                ));
            };
            let consumed = proc.offset;
            let (events, more) = proc.drain_page();
            if !more {
                active = None;
            }
            write_response(
                &mut output,
                &AntigravityResponse::Batch {
                    events,
                    more,
                    consumed_bytes: Some(consumed),
                },
            )?;
            continue;
        }

        return Err(HistoryError::Invalid(format!(
            "Unknown Antigravity history command: {command}"
        )));
    }
}

fn write_response<W: Write>(
    output: &mut W,
    response: &AntigravityResponse,
) -> Result<(), HistoryError> {
    serde_json::to_writer(&mut *output, response)?;
    output.write_all(b"\n")?;
    output.flush()?;
    Ok(())
}

pub fn decode_antigravity_record(
    record: &Map<String, Value>,
) -> Option<(String, NativeChatMessage)> {
    let step = parse_step_index(record.get("step_index")?)?;
    let source = extract_js_trimmed(record.get("source"));
    let record_type = extract_js_trimmed(record.get("type"));
    let content = record.get("content").and_then(Value::as_str).unwrap_or("");
    let timestamp = parse_timestamp(record.get("created_at"));
    let record_id = format!("step:{step}");

    if matches!(source.as_deref(), Some("USER_EXPLICIT") | Some("USER"))
        && matches!(record_type.as_deref(), Some("USER_INPUT") | Some("REQUEST"))
    {
        let text = extract_antigravity_user_request(content)?;
        return Some((
            record_id.clone(),
            NativeChatMessage {
                id: record_id,
                role: "user".to_string(),
                blocks: vec![NativeChatBlock::Text {
                    text,
                    presentation: None,
                    tone: None,
                }],
                timestamp,
                source: "transcript",
                model: None,
                provider: None,
                usage: None,
                parent_id: None,
                transcript_offset: None,
                transcript_order: None,
            },
        ));
    }

    if source.as_deref() == Some("MODEL")
        && record_type.as_deref() == Some("PLANNER_RESPONSE")
        && !content.trim_matches(is_js_whitespace_char).is_empty()
    {
        let model = extract_js_trimmed(record.get("model"));
        return Some((
            record_id.clone(),
            NativeChatMessage {
                id: record_id,
                role: "assistant".to_string(),
                blocks: vec![NativeChatBlock::Text {
                    text: content.to_string(),
                    presentation: None,
                    tone: None,
                }],
                timestamp,
                source: "transcript",
                model,
                provider: None,
                usage: None,
                parent_id: None,
                transcript_offset: None,
                transcript_order: None,
            },
        ));
    }

    None
}

fn parse_step_index(value: &Value) -> Option<String> {
    match value {
        Value::Number(n) => {
            if let Some(u) = n.as_u64() {
                return Some(u.to_string());
            }
            let f = n.as_f64()?;
            if f.is_finite() && f >= 0.0 && f.fract() == 0.0 && f < 1e21 {
                Some(format!("{f:.0}"))
            } else {
                None
            }
        }
        Value::String(s) => {
            (!s.is_empty() && s.bytes().all(|b| b.is_ascii_digit())).then(|| s.clone())
        }
        _ => None,
    }
}

fn extract_antigravity_user_request(content: &str) -> Option<String> {
    const OPENER: &str = "<USER_REQUEST>";
    const CLOSER: &str = "</USER_REQUEST>";
    let text = if let Some(start) = content.find(OPENER) {
        let body_start = start + OPENER.len();
        if let Some(rel_end) = content[body_start..].find(CLOSER) {
            &content[body_start..body_start + rel_end]
        } else {
            content
        }
    } else {
        content
    };
    let trimmed = text.trim_matches(is_js_whitespace_char);
    (!trimmed.is_empty()).then(|| trimmed.to_string())
}
