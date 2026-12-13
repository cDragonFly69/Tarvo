use crate::{
    HistoryError,
    chat_types::{
        NativeChatBlock, NativeChatEditPatch, NativeChatEditPatchHunk, NativeChatMessage,
        extract_js_trimmed, is_js_whitespace_char,
    },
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
const MAX_EDIT_PATCH_HUNKS: usize = 40;
const MAX_EDIT_PATCH_HUNK_LINES: usize = 400;
const INTERRUPTED_STATUS_TEXT: &str = "Conversation interrupted";

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ClaudeHistoryMode {
    Import,
    Chat,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ClaudeStreamConfig {
    pub mode: ClaudeHistoryMode,
    pub file_path: String,
    #[serde(default)]
    pub emit_line: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ClaudeHistoryEvent {
    pub offset: u64,
    pub line_index: u64,
    pub fallback_id: String,
    pub may_be_conversation: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub message: Option<NativeChatMessage>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub line: Option<String>,
}

#[derive(Serialize)]
#[serde(tag = "kind")]
enum ClaudeResponse {
    #[serde(rename = "claudeBatch")]
    Batch {
        events: Vec<ClaudeHistoryEvent>,
        more: bool,
        #[serde(rename = "consumedBytes", skip_serializing_if = "Option::is_none")]
        consumed_bytes: Option<u64>,
    },
    #[serde(rename = "claudeError")]
    Error { message: String },
    #[serde(rename = "claudeHistoryDone")]
    Done {
        #[serde(rename = "totalBytes")]
        total_bytes: u64,
    },
}

struct ClaudeStreamProcessor {
    config: ClaudeStreamConfig,
    framer: CodexLineFramer,
    offset: u64,
    line_index: u64,
    pending: VecDeque<ClaudeHistoryEvent>,
}

impl ClaudeStreamProcessor {
    fn new(config: ClaudeStreamConfig) -> Self {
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
        let fallback_id = format!("{}:{line_offset}", self.config.file_path);

        let parsed: Option<Map<String, Value>> = serde_json::from_str::<Value>(&framed.line)
            .ok()
            .and_then(|v| match v {
                Value::Object(m) => Some(m),
                _ => None,
            });
        let may_be_conversation = match parsed.as_ref() {
            None => true,
            Some(obj) => may_be_claude_conversation_record_obj(obj),
        };
        let message = parsed.as_ref().and_then(|obj| match self.config.mode {
            ClaudeHistoryMode::Import => decode_claude_record(obj, &fallback_id),
            ClaudeHistoryMode::Chat => decode_claude_chat_record(obj, &fallback_id),
        });

        if !self.config.emit_line && message.is_none() {
            return;
        }

        self.pending.push_back(ClaudeHistoryEvent {
            offset: line_offset,
            line_index,
            fallback_id,
            may_be_conversation,
            message,
            line: self.config.emit_line.then_some(framed.line),
        });
    }

    fn drain_page(&mut self) -> (Vec<ClaudeHistoryEvent>, bool) {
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

pub fn serve_claude_history<R: BufRead, W: Write>(
    mut input: R,
    mut output: W,
) -> Result<(), HistoryError> {
    let mut header_buf = Vec::new();
    let mut chunk_buf = Vec::new();
    let mut active: Option<ClaudeStreamProcessor> = None;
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
                    "Claude history input ended with an incomplete stream".into(),
                ));
            }
            write_response(&mut output, &ClaudeResponse::Done { total_bytes })?;
            return Ok(());
        }
        if count > MAX_COMMAND_BYTES || !header_buf.ends_with(b"\n") {
            return Err(HistoryError::Invalid(
                "Invalid Claude history command header".into(),
            ));
        }
        let command = std::str::from_utf8(&header_buf)
            .map_err(|_| HistoryError::Invalid("Invalid Claude history command encoding".into()))?
            .trim_end_matches('\n');

        if let Some(rest) = command.strip_prefix("@claude_start ") {
            if active.is_some() {
                return Err(HistoryError::Invalid(
                    "Unexpected @claude_start while another stream is active".into(),
                ));
            }
            let config: ClaudeStreamConfig = serde_json::from_str(rest)?;
            active = Some(ClaudeStreamProcessor::new(config));
            continue;
        }

        if let Some(rest) = command.strip_prefix("@claude_chunk ") {
            let len = rest
                .parse::<usize>()
                .ok()
                .filter(|l| *l <= MAX_CHUNK_BYTES)
                .ok_or_else(|| HistoryError::Invalid("Invalid Claude chunk length".into()))?;
            chunk_buf.resize(len, 0);
            input.read_exact(&mut chunk_buf)?;
            let Some(proc) = active.as_mut() else {
                return Err(HistoryError::Invalid(
                    "Unexpected @claude_chunk without active stream".into(),
                ));
            };
            match proc.push_chunk(&chunk_buf) {
                Ok(()) => {
                    let (events, more) = proc.drain_page();
                    write_response(
                        &mut output,
                        &ClaudeResponse::Batch {
                            events,
                            more,
                            consumed_bytes: None,
                        },
                    )?;
                }
                Err(message) => {
                    active = None;
                    write_response(&mut output, &ClaudeResponse::Error { message })?;
                }
            }
            continue;
        }

        if command == "@claude_next" {
            let Some(proc) = active.as_mut() else {
                return Err(HistoryError::Invalid(
                    "Unexpected @claude_next without active stream".into(),
                ));
            };
            let (events, more) = proc.drain_page();
            write_response(
                &mut output,
                &ClaudeResponse::Batch {
                    events,
                    more,
                    consumed_bytes: None,
                },
            )?;
            continue;
        }

        if command == "@claude_end" {
            let Some(proc) = active.as_mut() else {
                return Err(HistoryError::Invalid(
                    "Unexpected @claude_end without active stream".into(),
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
                        &ClaudeResponse::Batch {
                            events,
                            more,
                            consumed_bytes: Some(consumed),
                        },
                    )?;
                }
                Err(message) => {
                    active = None;
                    write_response(&mut output, &ClaudeResponse::Error { message })?;
                }
            }
            continue;
        }

        if command == "@claude_drain_done" {
            let Some(proc) = active.as_mut() else {
                return Err(HistoryError::Invalid(
                    "Unexpected @claude_drain_done without active stream".into(),
                ));
            };
            let (events, more) = proc.drain_page();
            if !more {
                active = None;
            }
            write_response(
                &mut output,
                &ClaudeResponse::Batch {
                    events,
                    more,
                    consumed_bytes: None,
                },
            )?;
            continue;
        }

        return Err(HistoryError::Invalid(
            "Unknown Claude history command".into(),
        ));
    }
}

fn write_response<W: Write>(output: &mut W, response: &ClaudeResponse) -> Result<(), HistoryError> {
    serde_json::to_writer(&mut *output, response)?;
    output.write_all(b"\n")?;
    output.flush()?;
    Ok(())
}

pub fn may_be_claude_conversation_record_obj(record: &Map<String, Value>) -> bool {
    if record.get("isMeta").and_then(|v| v.as_bool()) == Some(true)
        && record.get("type").and_then(|v| v.as_str()) == Some("user")
    {
        return false;
    }
    if record.contains_key("message") {
        return true;
    }
    match record.get("type").and_then(|v| v.as_str()) {
        None => true,
        Some(t) => t.trim_matches(is_js_whitespace_char).is_empty() || t == "user" || t == "assistant",
    }
}

pub fn decode_claude_chat_record(
    record: &Map<String, Value>,
    fallback_id: &str,
) -> Option<NativeChatMessage> {
    let is_task_notif = is_claude_task_notification_turn_start(record);
    let content_has_tool_result = record
        .get("message")
        .and_then(|v| v.as_object())
        .and_then(|m| m.get("content"))
        .and_then(|v| v.as_array())
        .is_some_and(|arr| arr.iter().any(is_claude_tool_result_content));
    if !is_task_notif || content_has_tool_result {
        return decode_claude_record(record, fallback_id);
    }
    Some(NativeChatMessage {
        id: extract_js_trimmed(record.get("uuid")).unwrap_or_else(|| fallback_id.to_string()),
        role: "system".to_string(),
        blocks: vec![NativeChatBlock::Text {
            text: "<task-notification>".to_string(),
            presentation: Some("provider-turn-start".to_string()),
            tone: None,
        }],
        timestamp: parse_timestamp(record.get("timestamp")),
        source: "transcript",
        model: None,
        provider: None,
        usage: None,
        parent_id: None,
        transcript_offset: None,
        transcript_order: None,
    })
}

pub fn decode_claude_record(
    parsed: &Map<String, Value>,
    fallback_id: &str,
) -> Option<NativeChatMessage> {
    let queued = claude_queued_prompt_as_user_record(parsed);
    let source_rec = queued.as_ref().unwrap_or(parsed);
    let stripped = claude_message_without_synthetic_text(source_rec)?;
    let record = stripped.as_ref();

    let role = record.get("type").and_then(|v| v.as_str());
    let timestamp = parse_timestamp(record.get("timestamp"));
    let record_message_id =
        extract_js_trimmed(record.get("uuid")).unwrap_or_else(|| fallback_id.to_string());
    let parent_id = extract_js_trimmed(record.get("parentUuid"));

    if let Some(command_reply) = claude_local_command_reply_text(record) {
        return Some(NativeChatMessage {
            id: record_message_id,
            role: "system".to_string(),
            blocks: vec![NativeChatBlock::Text {
                text: command_reply,
                presentation: Some("command-output".to_string()),
                tone: None,
            }],
            timestamp,
            source: "transcript",
            model: None,
            provider: None,
            usage: None,
            parent_id,
            transcript_offset: None,
            transcript_order: None,
        });
    }

    let role_str = match role {
        Some("user") => "user",
        Some("assistant") => "assistant",
        _ => return None,
    };

    if role_str == "user" && extract_js_trimmed(record.get("interruptedMessageId")).is_some() {
        return Some(NativeChatMessage {
            id: record_message_id,
            role: "system".to_string(),
            blocks: vec![NativeChatBlock::Text {
                text: INTERRUPTED_STATUS_TEXT.to_string(),
                presentation: None,
                tone: None,
            }],
            timestamp,
            source: "transcript",
            model: None,
            provider: None,
            usage: None,
            parent_id,
            transcript_offset: None,
            transcript_order: None,
        });
    }

    let message = record.get("message").and_then(|v| v.as_object());
    let edit_patch = claude_edit_patch(record);
    let content_val = message.and_then(|m| m.get("content"));
    let content_blocks = claude_content_blocks(content_val);
    let decoded_blocks = if let Some(patch) = edit_patch {
        with_edit_patch(content_blocks, patch)
    } else {
        content_blocks
    };
    if decoded_blocks.is_empty() {
        return None;
    }

    let is_injected = is_claude_injected_user_message(record);
    if is_injected && let Some((stop_role, stop_blocks)) = claude_stop_hook_feedback_message(&decoded_blocks) {
        return Some(NativeChatMessage {
            id: record_message_id,
            role: stop_role,
            blocks: stop_blocks,
            timestamp,
            source: "transcript",
            model: None,
            provider: None,
            usage: None,
            parent_id,
            transcript_offset: None,
            transcript_order: None,
        });
    }

    let blocks: Vec<NativeChatBlock> = if is_injected {
        if is_image_source_record(&decoded_blocks) {
            decoded_blocks
        } else {
            decoded_blocks
                .into_iter()
                .filter(|b| matches!(b, NativeChatBlock::ToolResult { .. }))
                .collect()
        }
    } else {
        decoded_blocks
    };
    if blocks.is_empty() {
        return None;
    }

    let message_id = extract_js_trimmed(record.get("uuid"))
        .or_else(|| extract_js_trimmed(message.and_then(|m| m.get("id"))))
        .unwrap_or_else(|| fallback_id.to_string());
    let final_role = claude_message_role(role_str, &blocks, content_val);
    let final_blocks = if role_str == "user" {
        blocks
            .into_iter()
            .map(unwrap_claude_pasted_and_bash)
            .collect()
    } else {
        blocks
    };

    Some(NativeChatMessage {
        id: message_id,
        role: final_role.to_string(),
        blocks: final_blocks,
        timestamp,
        source: "transcript",
        model: None,
        provider: None,
        usage: None,
        parent_id,
        transcript_offset: None,
        transcript_order: None,
    })
}

fn claude_edit_patch(record: &Map<String, Value>) -> Option<NativeChatEditPatch> {
    let result = record.get("toolUseResult").and_then(|v| v.as_object())?;
    let raw = result.get("structuredPatch").and_then(|v| v.as_array())?;
    if raw.is_empty() {
        return None;
    }
    let mut hunks = Vec::new();
    for entry in raw.iter().take(MAX_EDIT_PATCH_HUNKS) {
        let Some(hunk) = entry.as_object() else {
            continue;
        };
        let (Some(old_start), Some(new_start), Some(lines_arr)) = (
            hunk.get("oldStart").and_then(json_num_i64),
            hunk.get("newStart").and_then(json_num_i64),
            hunk.get("lines").and_then(|v| v.as_array()),
        ) else {
            continue;
        };
        let old_lines = hunk.get("oldLines").and_then(json_num_i64).unwrap_or(0);
        let new_lines = hunk.get("newLines").and_then(json_num_i64).unwrap_or(0);
        let lines = lines_arr
            .iter()
            .take(MAX_EDIT_PATCH_HUNK_LINES)
            .filter_map(|l| l.as_str().map(str::to_string))
            .collect();
        hunks.push(NativeChatEditPatchHunk {
            old_start,
            old_lines,
            new_start,
            new_lines,
            lines,
        });
    }
    if hunks.is_empty() {
        return None;
    }
    let file_path = extract_js_trimmed(result.get("filePath"));
    Some(NativeChatEditPatch { file_path, hunks })
}

fn with_edit_patch(
    blocks: Vec<NativeChatBlock>,
    patch: NativeChatEditPatch,
) -> Vec<NativeChatBlock> {
    let mut attached = false;
    blocks
        .into_iter()
        .map(|block| {
            if !attached
                && let NativeChatBlock::ToolResult {
                    call_id,
                    output,
                    is_error,
                    ..
                } = block
            {
                attached = true;
                return NativeChatBlock::ToolResult {
                    call_id,
                    output,
                    is_error,
                    edit_patch: Some(patch.clone()),
                };
            }
            block
        })
        .collect()
}

pub(crate) fn claude_content_blocks(content: Option<&Value>) -> Vec<NativeChatBlock> {
    let Some(content) = content else {
        return Vec::new();
    };
    if let Some(s) = content.as_str() {
        if !s.trim_matches(is_js_whitespace_char).is_empty() {
            return vec![NativeChatBlock::Text {
                text: s.to_string(),
                presentation: None,
                tone: None,
            }];
        }
        return Vec::new();
    }
    let Some(arr) = content.as_array() else {
        return Vec::new();
    };
    let mut blocks = Vec::new();
    for item in arr {
        if let Some(s) = item.as_str() {
            if !s.trim_matches(is_js_whitespace_char).is_empty() {
                blocks.push(NativeChatBlock::Text {
                    text: s.to_string(),
                    presentation: None,
                    tone: None,
                });
            }
            continue;
        }
        let Some(rec) = item.as_object() else {
            continue;
        };
        if let Some(block) = claude_content_block(rec) {
            blocks.push(block);
        }
    }
    blocks
}

fn block_text(value: Option<&Value>) -> Option<String> {
    let s = value?.as_str()?;
    let trimmed_start = s.trim_start_matches(is_js_whitespace_char);
    if trimmed_start.is_empty() {
        return None;
    }
    let lead = s.len() - trimmed_start.len();
    let sliced = if lead > 0 {
        let start = s[..lead].rfind('\n').map_or(0, |idx| idx + 1);
        &s[start..]
    } else {
        s
    };
    Some(sliced.trim_end_matches(is_js_whitespace_char).to_string())
}

fn claude_content_block(rec: &Map<String, Value>) -> Option<NativeChatBlock> {
    match rec.get("type").and_then(|v| v.as_str()) {
        Some("text") => block_text(rec.get("text")).map(|text| NativeChatBlock::Text {
            text,
            presentation: None,
            tone: None,
        }),
        Some("thinking") => block_text(rec.get("thinking"))
            .or_else(|| block_text(rec.get("text")))
            .map(|text| NativeChatBlock::Text {
                text,
                presentation: None,
                tone: None,
            }),
        Some("tool_use") => {
            let name = extract_js_trimmed(rec.get("name")).unwrap_or_else(|| "tool".to_string());
            let call_id = extract_js_trimmed(rec.get("id"));
            Some(NativeChatBlock::ToolCall {
                name,
                call_id,
                state: None,
                input: rec.get("input").cloned(),
            })
        }
        Some("tool_result") => Some(NativeChatBlock::ToolResult {
            call_id: extract_js_trimmed(rec.get("tool_use_id")),
            output: tool_result_output(rec.get("content")),
            is_error: (rec.get("is_error").and_then(|v| v.as_bool()) == Some(true)).then_some(true),
            edit_patch: None,
        }),
        Some("image") => {
            let source = rec.get("source").and_then(|v| v.as_object());
            let url = extract_js_trimmed(source.and_then(|s| s.get("url")))
                .or_else(|| extract_js_trimmed(rec.get("url")));
            let path = extract_js_trimmed(rec.get("path"));
            if url.is_none() && path.is_none() {
                return None;
            }
            Some(NativeChatBlock::ImageRef {
                path,
                url,
                alt: extract_js_trimmed(rec.get("alt")),
            })
        }
        _ => {
            if is_claude_tool_use_content(rec) {
                return Some(NativeChatBlock::ToolCall {
                    name: rec
                        .get("name")
                        .and_then(|v| v.as_str())
                        .unwrap_or("tool")
                        .to_string(),
                    call_id: rec
                        .get("id")
                        .and_then(|v| v.as_str())
                        .map(str::to_string),
                    state: None,
                    input: rec.get("input").cloned(),
                });
            }
            if let Some(val) = Some(Value::Object(rec.clone())).filter(is_claude_tool_result_content)
            {
                let obj = val.as_object().expect("object");
                let call_id = obj
                    .get("tool_use_id")
                    .and_then(|v| v.as_str())
                    .map(str::to_string);
                let is_err = obj.get("is_error").and_then(|v| v.as_bool()) == Some(true);
                return Some(NativeChatBlock::ToolResult {
                    call_id,
                    output: tool_result_output(obj.get("content")),
                    is_error: is_err.then_some(true),
                    edit_patch: None,
                });
            }
            None
        }
    }
}

fn is_claude_tool_use_content(rec: &Map<String, Value>) -> bool {
    rec.get("type").and_then(|v| v.as_str()) == Some("tool_use")
        && rec.get("id").is_some_and(|v| v.is_string())
        && rec.get("name").is_some_and(|v| v.is_string())
}

fn is_claude_tool_result_content(val: &Value) -> bool {
    let Some(rec) = val.as_object() else {
        return false;
    };
    rec.get("type").and_then(|v| v.as_str()) == Some("tool_result")
        && rec.get("tool_use_id").is_some_and(|v| v.is_string())
}

fn content_string(value: Option<&Value>) -> Option<String> {
    let s = value?.as_str()?;
    (!s.trim_matches(is_js_whitespace_char).is_empty()).then(|| s.to_string())
}

pub(crate) fn tool_result_output(value: Option<&Value>) -> String {
    let Some(value) = value else {
        return String::new();
    };
    if let Some(s) = value.as_str() {
        return s.to_string();
    }
    if let Some(arr) = value.as_array() {
        let mut parts: Vec<String> = Vec::new();
        for item in arr {
            if let Some(s) = item.as_str() {
                parts.push(s.to_string());
                continue;
            }
            let rec = item.as_object();
            if let Some(text) = content_string(rec.and_then(|r| r.get("text")))
                .or_else(|| content_string(rec.and_then(|r| r.get("content"))))
            {
                parts.push(text);
            }
        }
        let mut out = String::new();
        for (i, part) in parts.iter().enumerate() {
            if i > 0 && !parts[i - 1].ends_with('\n') {
                out.push('\n');
            }
            out.push_str(part);
        }
        return out;
    }
    if let Some(rec) = value.as_object()
        && let Some(text) =
            content_string(rec.get("text")).or_else(|| content_string(rec.get("content")))
    {
        return text;
    }
    if value.is_null() {
        return String::new();
    }
    serde_json::to_string(value).unwrap_or_default()
}

fn is_claude_injected_user_message(frame: &Map<String, Value>) -> bool {
    frame.get("type").and_then(|v| v.as_str()) == Some("user")
        && (frame.get("isMeta").and_then(|v| v.as_bool()) == Some(true)
            || frame.get("isSynthetic").and_then(|v| v.as_bool()) == Some(true)
            || frame.get("isCompactSummary").and_then(|v| v.as_bool()) == Some(true)
            || frame
                .get("origin")
                .and_then(|v| v.as_object())
                .and_then(|o| o.get("kind"))
                .and_then(|v| v.as_str())
                == Some("task-notification"))
}

fn is_claude_task_notification_turn_start(frame: &Map<String, Value>) -> bool {
    frame.get("type").and_then(|v| v.as_str()) == Some("user")
        && frame
            .get("origin")
            .and_then(|v| v.as_object())
            .and_then(|o| o.get("kind"))
            .and_then(|v| v.as_str())
            == Some("task-notification")
        && frame.get("isMeta").and_then(|v| v.as_bool()) != Some(true)
        && frame.get("isSynthetic").and_then(|v| v.as_bool()) != Some(true)
        && frame.get("isCompactSummary").and_then(|v| v.as_bool()) != Some(true)
}

fn claude_message_without_synthetic_text<'a>(
    frame: &'a Map<String, Value>,
) -> Option<std::borrow::Cow<'a, Map<String, Value>>> {
    let message = frame.get("message").and_then(|v| v.as_object());
    let usage = message
        .and_then(|m| m.get("usage"))
        .and_then(|v| v.as_object());
    let content = message
        .and_then(|m| m.get("content"))
        .and_then(|v| v.as_array());
    let matches_synthetic = frame.get("type").and_then(|v| v.as_str()) == Some("assistant")
        && message.and_then(|m| m.get("role")).and_then(|v| v.as_str()) == Some("assistant")
        && message.and_then(|m| m.get("model")).and_then(|v| v.as_str()) == Some("<synthetic>")
        && message
            .and_then(|m| m.get("stop_reason"))
            .and_then(|v| v.as_str())
            == Some("stop_sequence")
        && message
            .and_then(|m| m.get("stop_sequence"))
            .and_then(|v| v.as_str())
            == Some("")
        && !frame.contains_key("error")
        && frame.get("isApiErrorMessage").and_then(|v| v.as_bool()) != Some(true)
        && !frame.contains_key("apiErrorStatus")
        && frame.get("is_api_error_message").and_then(|v| v.as_bool()) != Some(true)
        && !frame.contains_key("api_error")
        && usage.is_some_and(|u| {
            [
                "input_tokens",
                "cache_creation_input_tokens",
                "cache_read_input_tokens",
                "output_tokens",
            ]
            .iter()
            .all(|k| u.get(*k).and_then(json_num_i64) == Some(0))
        })
        && content.is_some();

    if !matches_synthetic {
        return Some(std::borrow::Cow::Borrowed(frame));
    }
    let content = content.expect("checked is_some");
    let text = content
        .iter()
        .filter_map(|p| {
            let obj = p.as_object()?;
            (obj.get("type").and_then(|v| v.as_str()) == Some("text"))
                .then(|| obj.get("text").and_then(|v| v.as_str()))
                .flatten()
        })
        .collect::<Vec<_>>()
        .join("\n");
    if text.trim_matches(is_js_whitespace_char) != "No response requested." {
        return Some(std::borrow::Cow::Borrowed(frame));
    }
    let remaining: Vec<Value> = content
        .iter()
        .filter(|p| {
            p.as_object()
                .and_then(|o| o.get("type"))
                .and_then(|v| v.as_str())
                != Some("text")
        })
        .cloned()
        .collect();
    if remaining.is_empty() {
        return None;
    }
    let mut new_frame = frame.clone();
    let mut new_msg = message.expect("checked").clone();
    new_msg.insert("content".to_string(), Value::Array(remaining));
    new_frame.insert("message".to_string(), Value::Object(new_msg));
    Some(std::borrow::Cow::Owned(new_frame))
}

fn claude_queued_prompt_as_user_record(record: &Map<String, Value>) -> Option<Map<String, Value>> {
    if record.get("type").and_then(|v| v.as_str()) != Some("attachment") {
        return None;
    }
    let attachment = record.get("attachment").and_then(|v| v.as_object())?;
    if attachment.get("type").and_then(|v| v.as_str()) != Some("queued_command")
        || attachment.get("commandMode").and_then(|v| v.as_str()) != Some("prompt")
    {
        return None;
    }
    let origin_kind = attachment
        .get("origin")
        .and_then(|v| v.as_object())
        .and_then(|o| o.get("kind"))
        .and_then(|v| v.as_str());
    if origin_kind.is_some_and(|k| k != "human") {
        return None;
    }
    let prompt = attachment.get("prompt")?;
    let content = if prompt.is_string() {
        prompt.clone()
    } else {
        let arr = prompt.as_array()?;
        Value::Array(
            arr.iter()
                .map(queued_prompt_image_as_data_url)
                .collect(),
        )
    };
    let mut out = record.clone();
    out.insert("type".to_string(), Value::String("user".to_string()));
    out.insert(
        "message".to_string(),
        serde_json::json!({ "role": "user", "content": content }),
    );
    Some(out)
}

fn queued_prompt_image_as_data_url(item: &Value) -> Value {
    let Some(rec) = item.as_object() else {
        return item.clone();
    };
    let Some(source) = rec.get("source").and_then(|v| v.as_object()) else {
        return item.clone();
    };
    let media_type = extract_js_trimmed(source.get("media_type"));
    let data = extract_js_trimmed(source.get("data"));
    let is_raster = matches!(
        media_type.as_deref(),
        Some("image/png" | "image/jpeg" | "image/gif" | "image/webp")
    );
    if rec.get("type").and_then(|v| v.as_str()) != Some("image")
        || source.get("type").and_then(|v| v.as_str()) != Some("base64")
        || !is_raster
    {
        return item.clone();
    }
    let (Some(mt), Some(d)) = (media_type, data) else {
        return item.clone();
    };
    let mut out = rec.clone();
    out.insert(
        "source".to_string(),
        serde_json::json!({ "url": format!("data:{mt};base64,{d}") }),
    );
    Value::Object(out)
}

fn claude_local_command_reply_text(row: &Map<String, Value>) -> Option<String> {
    if row.get("type").and_then(|v| v.as_str()) != Some("system")
        || row.get("subtype").and_then(|v| v.as_str()) != Some("local_command")
        || row
            .get("commandRun")
            .and_then(|v| v.as_object())
            .and_then(|c| c.get("command"))
            .and_then(|v| v.as_str())
            != Some("recap")
    {
        return None;
    }
    let content = extract_js_trimmed(row.get("content"))?;
    local_command_stdout_text(&content)
}

fn local_command_stdout_text(text: &str) -> Option<String> {
    let trimmed = text.trim_matches(is_js_whitespace_char);
    let inner = trimmed
        .strip_prefix("<local-command-stdout>")?
        .strip_suffix("</local-command-stdout>")?;
    let stripped = strip_ansi_sequences(inner);
    let out = stripped.trim_matches(is_js_whitespace_char);
    (!out.is_empty()).then(|| out.to_string())
}

fn strip_ansi_sequences(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    let bytes = input.as_bytes();
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == 0x1b && i + 1 < bytes.len() && bytes[i + 1] == b'[' {
            i += 2;
            while i < bytes.len() && !(0x40..=0x7e).contains(&bytes[i]) {
                i += 1;
            }
            if i < bytes.len() {
                i += 1;
            }
            continue;
        }
        let ch = input[i..].chars().next().expect("valid char boundary");
        out.push(ch);
        i += ch.len_utf8();
    }
    out
}

fn claude_stop_hook_feedback_message(
    blocks: &[NativeChatBlock],
) -> Option<(String, Vec<NativeChatBlock>)> {
    if blocks.len() != 1 {
        return None;
    }
    let NativeChatBlock::Text { text, .. } = &blocks[0] else {
        return None;
    };
    let rest = text.strip_prefix("Stop hook feedback:\n")?;
    let mut cleaned_lines = Vec::new();
    for line in rest.lines() {
        let stripped = if let Some(after_bracket) = line.strip_prefix('[')
            && let Some(close_idx) = after_bracket.find("]: ")
        {
            &after_bracket[close_idx + 3..]
        } else {
            line
        };
        let t = stripped.trim_matches(is_js_whitespace_char);
        if !t.is_empty() {
            cleaned_lines.push(t);
        }
    }
    let final_text = if cleaned_lines.is_empty() {
        "Stop hook feedback.".to_string()
    } else if cleaned_lines.len() == 1 {
        format!("Stop hook feedback: {}", cleaned_lines[0])
    } else {
        format!("Stop hook feedback\n{}", cleaned_lines.join("\n"))
    };
    Some((
        "system".to_string(),
        vec![NativeChatBlock::Text {
            text: final_text,
            presentation: Some("hook-sent-back".to_string()),
            tone: Some("warning".to_string()),
        }],
    ))
}

fn is_image_source_record(blocks: &[NativeChatBlock]) -> bool {
    !blocks.is_empty()
        && blocks.iter().all(|b| {
            matches!(b, NativeChatBlock::Text { text, .. } if image_source_path_from_text(text).is_some())
        })
}

fn image_source_path_from_text(text: &str) -> Option<&str> {
    let after_open = text.strip_prefix("[Image:")?.trim_start();
    let after_source = after_open.strip_prefix("source:")?.trim_start();
    let end = after_source.rfind(']')?;
    let rest = &after_source[end + 1..];
    if !rest.trim_matches(is_js_whitespace_char).is_empty() {
        return None;
    }
    let inner = after_source[..end].trim_matches(is_js_whitespace_char);
    (!inner.is_empty()).then_some(inner)
}

fn claude_message_role(
    role: &'static str,
    blocks: &[NativeChatBlock],
    content: Option<&Value>,
) -> &'static str {
    if role == "user" {
        let only_tool_results = !blocks.is_empty()
            && blocks
                .iter()
                .all(|b| matches!(b, NativeChatBlock::ToolResult { .. }));
        return if only_tool_results { "tool" } else { "user" };
    }
    let thinking_only = content
        .and_then(|v| v.as_array())
        .is_some_and(|arr| {
            !arr.is_empty()
                && arr.iter().all(|part| {
                    matches!(
                        part.as_object()
                            .and_then(|o| o.get("type"))
                            .and_then(|v| v.as_str()),
                        Some("thinking" | "redacted_thinking")
                    )
                })
        });
    if thinking_only { "reasoning" } else { role }
}

fn unwrap_claude_pasted_and_bash(block: NativeChatBlock) -> NativeChatBlock {
    let NativeChatBlock::Text {
        text,
        presentation,
        tone,
    } = block
    else {
        return block;
    };
    let unwrapped_paste = unwrap_claude_pasted_content(&text);
    let final_text = claude_bash_input_as_typed_command(&unwrapped_paste).unwrap_or(unwrapped_paste);
    NativeChatBlock::Text {
        text: final_text,
        presentation,
        tone,
    }
}

fn unwrap_claude_pasted_content(text: &str) -> String {
    let trimmed = text.trim_matches(is_js_whitespace_char);
    let Some(rest) = trimmed.strip_prefix("<pasted_content") else {
        return text.to_string();
    };
    let (id_opt, after_tag) = if let Some(after_id) = rest.strip_prefix(" id=\"") {
        let Some(quote_end) = after_id.find("\">") else {
            return text.to_string();
        };
        let id = &after_id[..quote_end];
        if id.is_empty()
            || id.len() > 64
            || id.contains(['"', '<', '>', '\r', '\n'])
        {
            return text.to_string();
        }
        (Some(id), &after_id[quote_end + 2..])
    } else if let Some(after_gt) = rest.strip_prefix('>') {
        (None, after_gt)
    } else {
        return text.to_string();
    };
    let after_nl = if let Some(s) = after_tag.strip_prefix("\r\n") {
        s
    } else if let Some(s) = after_tag.strip_prefix('\n') {
        s
    } else {
        return text.to_string();
    };
    let close = match id_opt {
        Some(id) => format!("</pasted_content id=\"{id}\">"),
        None => "</pasted_content>".to_string(),
    };
    let Some(body) = after_nl.strip_suffix(&close) else {
        return text.to_string();
    };
    let ambiguous = match id_opt {
        Some(id) => body.contains(&close) || body.contains(&format!("<pasted_content id=\"{id}\">")),
        None => body.contains("<pasted_content") || body.contains("</pasted_content"),
    };
    if !body.ends_with('\n') || ambiguous {
        return text.to_string();
    }
    if let Some(s) = body.strip_suffix("\r\n") {
        s.to_string()
    } else {
        body.strip_suffix('\n').unwrap_or(body).to_string()
    }
}

fn claude_bash_input_as_typed_command(text: &str) -> Option<String> {
    let trimmed = text.trim_matches(is_js_whitespace_char);
    let inner = trimmed
        .strip_prefix("<bash-input>")?
        .strip_suffix("</bash-input>")?;
    if inner.contains("<bash-input>") {
        return None;
    }
    Some(format!("!{inner}"))
}

fn json_num_i64(val: &Value) -> Option<i64> {
    if let Some(n) = val.as_i64() {
        return Some(n);
    }
    if let Some(u) = val.as_u64() {
        return i64::try_from(u).ok();
    }
    val.as_f64()
        .filter(|f| f.is_finite() && f.fract() == 0.0)
        .map(|f| f as i64)
}

pub(crate) fn parse_timestamp(value: Option<&Value>) -> Option<i64> {
    let val = value?;
    if let Some(s) = val.as_str() {
        return parse_iso8601_ms(s);
    }
    if let Some(n) = val.as_f64() {
        if !n.is_finite() || n <= 0.0 {
            return None;
        }
        let ms = if n > 1_000_000_000_000.0 {
            n
        } else {
            n * 1000.0
        };
        return Some(ms as i64);
    }
    None
}

fn parse_iso8601_ms(s: &str) -> Option<i64> {
    let s = s.trim();
    if s.len() < 10 {
        return None;
    }
    let bytes = s.as_bytes();
    if bytes[4] != b'-' || bytes[7] != b'-' {
        return None;
    }
    let year: i64 = s[0..4].parse().ok()?;
    let month: i64 = s[5..7].parse().ok()?;
    let day: i64 = s[8..10].parse().ok()?;
    if !(1..=12).contains(&month) || !(1..=31).contains(&day) {
        return None;
    }
    let (hour, min, sec, ms, tz_offset_sec) = if s.len() == 10 {
        (0, 0, 0, 0, 0)
    } else {
        if bytes[10] != b'T' && bytes[10] != b't' && bytes[10] != b' ' {
            return None;
        }
        if s.len() < 19 || bytes[13] != b':' || bytes[16] != b':' {
            return None;
        }
        let hour: i64 = s[11..13].parse().ok()?;
        let min: i64 = s[14..16].parse().ok()?;
        let sec: i64 = s[17..19].parse().ok()?;
        let mut idx = 19;
        let mut ms: i64 = 0;
        if idx < bytes.len() && bytes[idx] == b'.' {
            idx += 1;
            let start = idx;
            while idx < bytes.len() && bytes[idx].is_ascii_digit() {
                idx += 1;
            }
            let frac = &s[start..idx];
            if frac.is_empty() {
                return None;
            }
            let mut digits = [b'0'; 3];
            for (di, b) in frac.bytes().take(3).enumerate() {
                digits[di] = b;
            }
            ms = std::str::from_utf8(&digits).ok()?.parse().ok()?;
        }
        let tz_offset_sec = if idx == bytes.len() || bytes[idx] == b'Z' || bytes[idx] == b'z' {
            0
        } else if bytes[idx] == b'+' || bytes[idx] == b'-' {
            let sign = if bytes[idx] == b'+' { 1 } else { -1 };
            let rest = &s[idx + 1..];
            let (oh, om): (i64, i64) = if rest.len() == 5 && rest.as_bytes()[2] == b':' {
                (rest[0..2].parse().ok()?, rest[3..5].parse().ok()?)
            } else if rest.len() == 4 {
                (rest[0..2].parse().ok()?, rest[2..4].parse().ok()?)
            } else {
                return None;
            };
            sign * (oh * 3600 + om * 60)
        } else {
            return None;
        };
        (hour, min, sec, ms, tz_offset_sec)
    };
    let days = days_from_civil(year, month, day);
    let secs = days * 86400 + hour * 3600 + min * 60 + sec - tz_offset_sec;
    Some(secs * 1000 + ms)
}

fn days_from_civil(y: i64, m: i64, d: i64) -> i64 {
    let y = if m <= 2 { y - 1 } else { y };
    let era = if y >= 0 { y } else { y - 399 } / 400;
    let yoe = y - era * 400;
    let doy = (153 * (m + if m > 2 { -3 } else { 9 }) + 2) / 5 + d - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    era * 146_097 + doe - 719_468
}
