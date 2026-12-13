use crate::{
    HistoryError,
    chat_types::{
        NativeChatBlock, NativeChatMessage, extract_js_trimmed, is_js_whitespace_char,
        transcript_fallback_id,
    },
    claude_history::{claude_content_blocks, parse_timestamp, tool_result_output},
    codex_line::{CodexLineFramer, FramedLine, MAX_RECORD_BYTES},
};
use regex::Regex;
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use std::{
    collections::VecDeque,
    io::{BufRead, Read, Write},
    sync::OnceLock,
};

const MAX_COMMAND_BYTES: usize = 64 * 1024;
const MAX_CHUNK_BYTES: usize = 1024 * 1024;
const MAX_BATCH_EVENTS: usize = 256;
const MAX_BATCH_BYTES: usize = 128 * 1024;
const GROK_BOOTSTRAP_SECTIONS: [&str; 2] = ["git_status", "rules"];

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GrokStreamConfig {
    pub file_path: String,
    #[serde(default)]
    pub emit_line: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GrokHistoryEvent {
    pub offset: u64,
    pub line_index: u64,
    pub fallback_id: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub message: Option<NativeChatMessage>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub line: Option<String>,
}

#[derive(Serialize)]
#[serde(tag = "kind")]
enum GrokResponse {
    #[serde(rename = "grokBatch")]
    Batch {
        events: Vec<GrokHistoryEvent>,
        more: bool,
        #[serde(rename = "consumedBytes", skip_serializing_if = "Option::is_none")]
        consumed_bytes: Option<u64>,
    },
    #[serde(rename = "grokError")]
    Error { message: String },
    #[serde(rename = "grokHistoryDone")]
    Done {
        #[serde(rename = "totalBytes")]
        total_bytes: u64,
    },
}

struct GrokStreamProcessor {
    config: GrokStreamConfig,
    framer: CodexLineFramer,
    offset: u64,
    line_index: u64,
    pending: VecDeque<GrokHistoryEvent>,
}

impl GrokStreamProcessor {
    fn new(config: GrokStreamConfig) -> Self {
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
        let fallback_id = transcript_fallback_id(&self.config.file_path, line_offset);

        let message = serde_json::from_str::<Value>(&framed.line)
            .ok()
            .and_then(|v| match v {
                Value::Object(m) => decode_grok_record(&m, &fallback_id),
                _ => None,
            });

        if !self.config.emit_line && message.is_none() {
            return;
        }

        self.pending.push_back(GrokHistoryEvent {
            offset: line_offset,
            line_index,
            fallback_id,
            message,
            line: self.config.emit_line.then_some(framed.line),
        });
    }

    fn drain_page(&mut self) -> (Vec<GrokHistoryEvent>, bool) {
        let mut events = Vec::new();
        let mut bytes = 0usize;
        while let Some(front) = self.pending.front() {
            let est = front.line.as_ref().map_or(0, String::len)
                + front.fallback_id.len()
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

pub fn serve_grok_history<R: BufRead, W: Write>(
    mut input: R,
    mut output: W,
) -> Result<(), HistoryError> {
    let mut header_buf = Vec::new();
    let mut chunk_buf = Vec::new();
    let mut active: Option<GrokStreamProcessor> = None;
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
                    "Grok history input ended with an incomplete stream".into(),
                ));
            }
            write_response(&mut output, &GrokResponse::Done { total_bytes })?;
            return Ok(());
        }
        if count > MAX_COMMAND_BYTES || !header_buf.ends_with(b"\n") {
            return Err(HistoryError::Invalid(
                "Invalid Grok history command header".into(),
            ));
        }
        let command = std::str::from_utf8(&header_buf)
            .map_err(|_| HistoryError::Invalid("Invalid Grok history command encoding".into()))?
            .trim_end_matches('\n');

        if let Some(rest) = command.strip_prefix("@grok_start ") {
            if active.is_some() {
                return Err(HistoryError::Invalid(
                    "Unexpected @grok_start while another stream is active".into(),
                ));
            }
            let config: GrokStreamConfig = serde_json::from_str(rest)?;
            active = Some(GrokStreamProcessor::new(config));
            continue;
        }

        if let Some(rest) = command.strip_prefix("@grok_chunk ") {
            let len = rest
                .parse::<usize>()
                .ok()
                .filter(|l| *l <= MAX_CHUNK_BYTES)
                .ok_or_else(|| HistoryError::Invalid("Invalid Grok chunk length".into()))?;
            chunk_buf.resize(len, 0);
            input.read_exact(&mut chunk_buf)?;
            let Some(proc) = active.as_mut() else {
                return Err(HistoryError::Invalid(
                    "Unexpected @grok_chunk without active stream".into(),
                ));
            };
            match proc.push_chunk(&chunk_buf) {
                Ok(()) => {
                    let (events, more) = proc.drain_page();
                    write_response(
                        &mut output,
                        &GrokResponse::Batch {
                            events,
                            more,
                            consumed_bytes: None,
                        },
                    )?;
                }
                Err(message) => {
                    active = None;
                    write_response(&mut output, &GrokResponse::Error { message })?;
                }
            }
            continue;
        }

        if command == "@grok_next" {
            let Some(proc) = active.as_mut() else {
                return Err(HistoryError::Invalid(
                    "Unexpected @grok_next without active stream".into(),
                ));
            };
            let (events, more) = proc.drain_page();
            write_response(
                &mut output,
                &GrokResponse::Batch {
                    events,
                    more,
                    consumed_bytes: None,
                },
            )?;
            continue;
        }

        if command == "@grok_end" {
            let Some(proc) = active.as_mut() else {
                return Err(HistoryError::Invalid(
                    "Unexpected @grok_end without active stream".into(),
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
                        &GrokResponse::Batch {
                            events,
                            more,
                            consumed_bytes: Some(consumed),
                        },
                    )?;
                }
                Err(message) => {
                    active = None;
                    write_response(&mut output, &GrokResponse::Error { message })?;
                }
            }
            continue;
        }

        if command == "@grok_drain_done" {
            let Some(proc) = active.as_mut() else {
                return Err(HistoryError::Invalid(
                    "Unexpected @grok_drain_done without active stream".into(),
                ));
            };
            let consumed = proc.offset;
            let (events, more) = proc.drain_page();
            if !more {
                active = None;
            }
            write_response(
                &mut output,
                &GrokResponse::Batch {
                    events,
                    more,
                    consumed_bytes: Some(consumed),
                },
            )?;
            continue;
        }

        return Err(HistoryError::Invalid(format!(
            "Unknown Grok history command: {command}"
        )));
    }
}

fn write_response<W: Write>(output: &mut W, response: &GrokResponse) -> Result<(), HistoryError> {
    serde_json::to_writer(&mut *output, response)?;
    output.write_all(b"\n")?;
    output.flush()?;
    Ok(())
}

pub fn decode_grok_record(
    record: &Map<String, Value>,
    fallback_id: &str,
) -> Option<NativeChatMessage> {
    let record_type = extract_js_trimmed(record.get("type"))?;
    let timestamp = parse_timestamp(record.get("timestamp"));
    let record_id = extract_js_trimmed(record.get("id"));
    let id = match record_id {
        Some(rid) => format!("{fallback_id}:{rid}"),
        None => fallback_id.to_string(),
    };

    if record_type == "user" || record_type == "assistant" {
        if record_type == "user"
            && (has_non_empty_synthetic_reason(record)
                || is_grok_bootstrap_context(record.get("content")))
        {
            return None;
        }
        let raw_blocks = claude_content_blocks(record.get("content"));
        let mut blocks: Vec<NativeChatBlock> = if record_type == "user" {
            raw_blocks
                .into_iter()
                .flat_map(normalize_grok_user_query_block)
                .collect()
        } else {
            raw_blocks
        };
        if blocks.is_empty() {
            let tool_blocks = grok_tool_call_blocks(record.get("tool_calls"));
            if tool_blocks.is_empty() {
                return None;
            }
            return Some(NativeChatMessage {
                id,
                role: "assistant".to_string(),
                blocks: tool_blocks,
                timestamp,
                source: "transcript",
                model: None,
                provider: None,
                usage: None,
                parent_id: None,
                transcript_offset: None,
                transcript_order: None,
            });
        }
        if record_type == "assistant" {
            blocks.extend(grok_tool_call_blocks(record.get("tool_calls")));
            return Some(NativeChatMessage {
                id,
                role: "assistant".to_string(),
                blocks,
                timestamp,
                source: "transcript",
                model: None,
                provider: None,
                usage: None,
                parent_id: None,
                transcript_offset: None,
                transcript_order: None,
            });
        }
        return Some(NativeChatMessage {
            id,
            role: "user".to_string(),
            blocks,
            timestamp,
            source: "transcript",
            model: None,
            provider: None,
            usage: None,
            parent_id: None,
            transcript_offset: None,
            transcript_order: None,
        });
    }

    if record_type == "reasoning" {
        let text = extract_js_trimmed(record.get("text"))
            .or_else(|| grok_summary_text(record.get("summary")))
            .or_else(|| {
                extract_js_trimmed(
                    record
                        .get("content")
                        .and_then(Value::as_object)
                        .and_then(|c| c.get("text")),
                )
            })?;
        if text.trim_matches(is_js_whitespace_char).is_empty() {
            return None;
        }
        return Some(NativeChatMessage {
            id,
            role: "reasoning".to_string(),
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
        });
    }

    if record_type == "backend_tool_call" || record_type == "tool_call" {
        let name = extract_js_trimmed(
            record
                .get("kind")
                .and_then(Value::as_object)
                .and_then(|k| k.get("tool_type")),
        )
        .or_else(|| extract_js_trimmed(record.get("name")))
        .or_else(|| extract_js_trimmed(record.get("tool")))
        .unwrap_or_else(|| "tool".to_string());
        let input = pick_nullish(record, &["kind", "arguments", "input"]).cloned();
        return Some(NativeChatMessage {
            id,
            role: "assistant".to_string(),
            blocks: vec![NativeChatBlock::ToolCall {
                name,
                call_id: None,
                state: None,
                input,
            }],
            timestamp,
            source: "transcript",
            model: None,
            provider: None,
            usage: None,
            parent_id: None,
            transcript_offset: None,
            transcript_order: None,
        });
    }

    if record_type == "tool_result" {
        let output = tool_result_output(pick_nullish(record, &["content", "output", "result"]));
        let is_error = record.get("is_error") == Some(&Value::Bool(true))
            || record.get("isError") == Some(&Value::Bool(true));
        return Some(NativeChatMessage {
            id,
            role: "tool".to_string(),
            blocks: vec![NativeChatBlock::ToolResult {
                call_id: None,
                output,
                is_error: is_error.then_some(true),
                edit_patch: None,
            }],
            timestamp,
            source: "transcript",
            model: None,
            provider: None,
            usage: None,
            parent_id: None,
            transcript_offset: None,
            transcript_order: None,
        });
    }

    None
}

fn pick_nullish<'a>(record: &'a Map<String, Value>, keys: &[&str]) -> Option<&'a Value> {
    for (idx, key) in keys.iter().enumerate() {
        if let Some(val) = record.get(*key)
            && (!val.is_null() || idx + 1 == keys.len())
        {
            return Some(val);
        }
    }
    None
}

fn grok_tool_call_blocks(value: Option<&Value>) -> Vec<NativeChatBlock> {
    let Some(arr) = value.and_then(Value::as_array) else {
        return Vec::new();
    };
    let mut blocks = Vec::new();
    for item in arr {
        let Some(rec) = item.as_object() else {
            continue;
        };
        let name = extract_js_trimmed(rec.get("name"))
            .or_else(|| extract_js_trimmed(rec.get("tool")))
            .unwrap_or_else(|| "tool".to_string());
        let mut input = pick_nullish(rec, &["arguments", "input", "args"]).cloned();
        if let Some(Value::String(ref raw)) = input
            && let Ok(parsed) = serde_json::from_str::<Value>(raw)
        {
            input = Some(parsed);
        }
        blocks.push(NativeChatBlock::ToolCall {
            name,
            call_id: None,
            state: None,
            input,
        });
    }
    blocks
}

fn grok_summary_text(value: Option<&Value>) -> Option<String> {
    let val = value?;
    if let Some(s) = val.as_str() {
        return Some(s.to_string());
    }
    let arr = val.as_array()?;
    let mut parts = Vec::new();
    for item in arr {
        let rec = item.as_object();
        if let Some(text) = extract_js_trimmed(rec.and_then(|r| r.get("text")))
            .or_else(|| extract_js_trimmed(rec.and_then(|r| r.get("summary_text"))))
        {
            parts.push(text);
        }
    }
    (!parts.is_empty()).then(|| parts.join("\n"))
}

fn has_non_empty_synthetic_reason(record: &Map<String, Value>) -> bool {
    record
        .get("synthetic_reason")
        .and_then(Value::as_str)
        .is_some_and(|s| !s.trim_matches(is_js_whitespace_char).is_empty())
}

fn is_grok_bootstrap_context(content: Option<&Value>) -> bool {
    let Some(text) = standalone_text_content(content) else {
        return false;
    };
    let normalized = text.trim_matches(is_js_whitespace_char).to_lowercase();
    if !normalized.starts_with("<user_info>") {
        return false;
    }
    let Some(user_info_end) = normalized.find("</user_info>") else {
        return false;
    };
    let mut remainder = normalized[user_info_end + "</user_info>".len()..]
        .trim_matches(is_js_whitespace_char);
    while !remainder.is_empty() {
        let mut matched = false;
        for name in GROK_BOOTSTRAP_SECTIONS {
            let open = format!("<{name}>");
            if remainder.starts_with(&open) {
                let close = format!("</{name}>");
                let Some(end) = remainder.find(&close) else {
                    return false;
                };
                remainder = remainder[end + close.len()..].trim_matches(is_js_whitespace_char);
                matched = true;
                break;
            }
        }
        if !matched {
            return false;
        }
    }
    true
}

fn standalone_text_content(content: Option<&Value>) -> Option<String> {
    let val = content?;
    if let Some(s) = val.as_str() {
        return Some(s.to_string());
    }
    let arr = val.as_array()?;
    if arr.len() != 1 {
        return None;
    }
    let block = arr[0].as_object()?;
    if block.get("type").and_then(Value::as_str) == Some("text") {
        extract_js_trimmed(block.get("text"))
    } else {
        None
    }
}

fn normalize_grok_user_query_block(block: NativeChatBlock) -> Vec<NativeChatBlock> {
    let NativeChatBlock::Text {
        text,
        presentation,
        tone,
    } = block
    else {
        return vec![block];
    };
    let stripped = strip_grok_user_query_envelope(&text);
    if stripped.trim_matches(is_js_whitespace_char).is_empty() {
        return Vec::new();
    }
    if let Some((path, query)) = split_grok_pasted_image_query(&stripped) {
        let mut out = vec![NativeChatBlock::ImageRef {
            path: Some(path),
            url: None,
            alt: None,
        }];
        if !query.is_empty() {
            out.push(NativeChatBlock::Text {
                text: query,
                presentation: None,
                tone: None,
            });
        }
        return out;
    }
    if stripped == text {
        vec![NativeChatBlock::Text {
            text,
            presentation,
            tone,
        }]
    } else {
        vec![NativeChatBlock::Text {
            text: stripped,
            presentation: None,
            tone: None,
        }]
    }
}

fn grok_pasted_image_regex() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| {
        Regex::new(
            r"(?i)^((?:[a-z]:[\\/]|/|[\\/]{2}[^\\/\r\n]+[\\/][^\\/\r\n]+[\\/])(?:.*?[\\/])?tavro-paste-[^\\/\r\n]+?\.(?:png|jpg|gif|webp|heic|heif|avif|tiff|bmp))([\s\S]*)$",
        )
        .expect("valid grok pasted image regex")
    })
}

fn split_grok_pasted_image_query(text: &str) -> Option<(String, String)> {
    let caps = grok_pasted_image_regex().captures(text)?;
    let path = caps.get(1)?.as_str().to_string();
    let query = caps
        .get(2)
        .map_or("", |m| m.as_str())
        .trim_matches(is_js_whitespace_char)
        .to_string();
    Some((path, query))
}

fn find_ascii_case_insensitive(haystack: &str, needle: &[u8], from: usize) -> Option<usize> {
    let bytes = haystack.as_bytes();
    if needle.is_empty() || from + needle.len() > bytes.len() {
        return None;
    }
    for idx in from..=(bytes.len() - needle.len()) {
        if bytes[idx..idx + needle.len()].eq_ignore_ascii_case(needle) {
            return Some(idx);
        }
    }
    None
}

fn strip_grok_user_query_envelope(text: &str) -> String {
    const OPENER: &[u8] = b"<user_query>";
    const CLOSER: &[u8] = b"</user_query>";
    let Some(start) = find_ascii_case_insensitive(text, OPENER, 0) else {
        return text.to_string();
    };
    let body_start = start + OPENER.len();
    match find_ascii_case_insensitive(text, CLOSER, body_start) {
        Some(end) => text[body_start..end]
            .trim_matches(is_js_whitespace_char)
            .to_string(),
        None => text[body_start..]
            .trim_matches(is_js_whitespace_char)
            .to_string(),
    }
}
