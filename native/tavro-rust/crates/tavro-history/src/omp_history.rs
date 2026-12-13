use crate::{
    HistoryError,
    chat_types::{
        NativeChatBlock, NativeChatMessage, NativeChatTokenUsage, extract_js_trimmed,
        is_js_whitespace_char, transcript_fallback_id,
    },
    claude_history::{parse_timestamp, tool_result_output},
    codex_line::{CodexLineFramer, FramedLine, MAX_RECORD_BYTES},
    raster_image::build_image_data_uri,
};
use serde::{Deserialize, Serialize};
use serde_json::{Map, Number, Value};
use std::{
    collections::VecDeque,
    io::{BufRead, Read, Write},
};

const MAX_COMMAND_BYTES: usize = 64 * 1024;
const MAX_CHUNK_BYTES: usize = 1024 * 1024;
const MAX_BATCH_EVENTS: usize = 256;
const MAX_BATCH_BYTES: usize = 128 * 1024;
const INTERRUPTED_STATUS_TEXT: &str = "Conversation interrupted";
const ADVISOR_PRESENTATION: &str = "advisor";

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OmpStreamConfig {
    pub file_path: String,
    #[serde(default)]
    pub emit_line: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OmpHistoryEvent {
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
enum OmpResponse {
    #[serde(rename = "ompBatch")]
    Batch {
        events: Vec<OmpHistoryEvent>,
        more: bool,
        #[serde(rename = "consumedBytes", skip_serializing_if = "Option::is_none")]
        consumed_bytes: Option<u64>,
    },
    #[serde(rename = "ompError")]
    Error { message: String },
    #[serde(rename = "ompHistoryDone")]
    Done {
        #[serde(rename = "totalBytes")]
        total_bytes: u64,
    },
}

struct OmpStreamProcessor {
    config: OmpStreamConfig,
    framer: CodexLineFramer,
    offset: u64,
    line_index: u64,
    pending: VecDeque<OmpHistoryEvent>,
}

impl OmpStreamProcessor {
    fn new(config: OmpStreamConfig) -> Self {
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
                Value::Object(m) => decode_omp_record(&m, &fallback_id),
                _ => None,
            });

        if !self.config.emit_line && message.is_none() {
            return;
        }

        self.pending.push_back(OmpHistoryEvent {
            offset: line_offset,
            line_index,
            fallback_id,
            message,
            line: self.config.emit_line.then_some(framed.line),
        });
    }

    fn drain_page(&mut self) -> (Vec<OmpHistoryEvent>, bool) {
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

pub fn serve_omp_history<R: BufRead, W: Write>(
    mut input: R,
    mut output: W,
) -> Result<(), HistoryError> {
    let mut header_buf = Vec::new();
    let mut chunk_buf = Vec::new();
    let mut active: Option<OmpStreamProcessor> = None;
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
                    "OMP history input ended with an incomplete stream".into(),
                ));
            }
            write_response(&mut output, &OmpResponse::Done { total_bytes })?;
            return Ok(());
        }
        if count > MAX_COMMAND_BYTES || !header_buf.ends_with(b"\n") {
            return Err(HistoryError::Invalid(
                "Invalid OMP history command header".into(),
            ));
        }
        let command = std::str::from_utf8(&header_buf)
            .map_err(|_| HistoryError::Invalid("Invalid OMP history command encoding".into()))?
            .trim_end_matches('\n');

        if let Some(rest) = command.strip_prefix("@omp_start ") {
            if active.is_some() {
                return Err(HistoryError::Invalid(
                    "Unexpected @omp_start while another stream is active".into(),
                ));
            }
            let config: OmpStreamConfig = serde_json::from_str(rest)?;
            active = Some(OmpStreamProcessor::new(config));
            continue;
        }

        if let Some(rest) = command.strip_prefix("@omp_chunk ") {
            let len = rest
                .parse::<usize>()
                .ok()
                .filter(|l| *l <= MAX_CHUNK_BYTES)
                .ok_or_else(|| HistoryError::Invalid("Invalid OMP chunk length".into()))?;
            chunk_buf.resize(len, 0);
            input.read_exact(&mut chunk_buf)?;
            let Some(proc) = active.as_mut() else {
                return Err(HistoryError::Invalid(
                    "Unexpected @omp_chunk without active stream".into(),
                ));
            };
            match proc.push_chunk(&chunk_buf) {
                Ok(()) => {
                    let (events, more) = proc.drain_page();
                    write_response(
                        &mut output,
                        &OmpResponse::Batch {
                            events,
                            more,
                            consumed_bytes: None,
                        },
                    )?;
                }
                Err(message) => {
                    active = None;
                    write_response(&mut output, &OmpResponse::Error { message })?;
                }
            }
            continue;
        }

        if command == "@omp_next" {
            let Some(proc) = active.as_mut() else {
                return Err(HistoryError::Invalid(
                    "Unexpected @omp_next without active stream".into(),
                ));
            };
            let (events, more) = proc.drain_page();
            write_response(
                &mut output,
                &OmpResponse::Batch {
                    events,
                    more,
                    consumed_bytes: None,
                },
            )?;
            continue;
        }

        if command == "@omp_end" {
            let Some(proc) = active.as_mut() else {
                return Err(HistoryError::Invalid(
                    "Unexpected @omp_end without active stream".into(),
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
                        &OmpResponse::Batch {
                            events,
                            more,
                            consumed_bytes: Some(consumed),
                        },
                    )?;
                }
                Err(message) => {
                    active = None;
                    write_response(&mut output, &OmpResponse::Error { message })?;
                }
            }
            continue;
        }

        if command == "@omp_drain_done" {
            let Some(proc) = active.as_mut() else {
                return Err(HistoryError::Invalid(
                    "Unexpected @omp_drain_done without active stream".into(),
                ));
            };
            let consumed = proc.offset;
            let (events, more) = proc.drain_page();
            if !more {
                active = None;
            }
            write_response(
                &mut output,
                &OmpResponse::Batch {
                    events,
                    more,
                    consumed_bytes: Some(consumed),
                },
            )?;
            continue;
        }

        return Err(HistoryError::Invalid(format!(
            "Unknown OMP history command: {command}"
        )));
    }
}

fn write_response<W: Write>(output: &mut W, response: &OmpResponse) -> Result<(), HistoryError> {
    serde_json::to_writer(&mut *output, response)?;
    output.write_all(b"\n")?;
    output.flush()?;
    Ok(())
}

pub fn decode_omp_record(
    record: &Map<String, Value>,
    fallback_id: &str,
) -> Option<NativeChatMessage> {
    let record_type = record.get("type").and_then(Value::as_str)?;
    if !matches!(record_type, "message" | "custom_message" | "compaction") {
        return None;
    }
    let id = extract_js_trimmed(record.get("id")).unwrap_or_else(|| fallback_id.to_string());
    let timestamp = parse_timestamp(record.get("timestamp"));

    if record_type == "compaction" {
        return Some(NativeChatMessage {
            id,
            role: "system".to_string(),
            blocks: vec![NativeChatBlock::Text {
                text: "Context compacted".to_string(),
                presentation: Some("compaction".to_string()),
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

    if record_type == "custom_message" {
        let custom_blocks = if record.get("display") == Some(&Value::Bool(true)) {
            omp_custom_message_blocks(record)
        } else {
            Vec::new()
        };
        if custom_blocks.is_empty() {
            return None;
        }
        return Some(NativeChatMessage {
            id,
            role: "system".to_string(),
            blocks: custom_blocks,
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

    let message = record.get("message")?.as_object()?;
    let role = extract_js_trimmed(message.get("role"));

    if role.as_deref() == Some("toolResult") {
        return Some(NativeChatMessage {
            id,
            role: "tool".to_string(),
            blocks: vec![NativeChatBlock::ToolResult {
                call_id: None,
                output: tool_result_output(message.get("content")),
                is_error: (message.get("isError") == Some(&Value::Bool(true))).then_some(true),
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

    if matches!(
        role.as_deref(),
        Some("bashExecution") | Some("pythonExecution")
    ) {
        let is_bash = role.as_deref() == Some("bashExecution");
        return Some(NativeChatMessage {
            id,
            role: "tool".to_string(),
            blocks: omp_execution_blocks(is_bash, message),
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

    if role.as_deref() == Some("fileMention") {
        let paths = omp_file_mention_paths(message.get("files"));
        if paths.is_empty() {
            return None;
        }
        let text = paths
            .into_iter()
            .map(|p| format!("@{p}"))
            .collect::<Vec<_>>()
            .join("\n");
        return Some(NativeChatMessage {
            id,
            role: "system".to_string(),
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

    if matches!(role.as_deref(), Some("custom") | Some("hookMessage"))
        && message.get("display") != Some(&Value::Bool(true))
    {
        return None;
    }

    let blocks = omp_content_blocks(message.get("content"));
    if blocks.is_empty() {
        return if role.as_deref() == Some("assistant")
            && message.get("stopReason").and_then(Value::as_str) == Some("aborted")
        {
            Some(NativeChatMessage {
                id,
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
                parent_id: None,
                transcript_offset: None,
                transcript_order: None,
            })
        } else {
            None
        };
    }

    if role.as_deref() == Some("assistant") {
        let model = extract_js_trimmed(message.get("model"));
        let provider = extract_js_trimmed(message.get("provider"));
        let stop_reason = message.get("stopReason").and_then(Value::as_str);
        let usage = if matches!(stop_reason, Some("aborted") | Some("error")) {
            None
        } else {
            omp_token_usage(message.get("usage"))
        };
        return Some(NativeChatMessage {
            id,
            role: "assistant".to_string(),
            blocks,
            timestamp,
            source: "transcript",
            model,
            provider,
            usage,
            parent_id: None,
            transcript_offset: None,
            transcript_order: None,
        });
    }

    Some(NativeChatMessage {
        id,
        role: if role.as_deref() == Some("user") {
            "user".to_string()
        } else {
            "system".to_string()
        },
        blocks,
        timestamp,
        source: "transcript",
        model: None,
        provider: None,
        usage: None,
        parent_id: None,
        transcript_offset: None,
        transcript_order: None,
    })
}

fn omp_token_usage(value: Option<&Value>) -> Option<NativeChatTokenUsage> {
    let usage = value?.as_object()?;
    Some(NativeChatTokenUsage {
        input_tokens: token_count(usage.get("input")),
        cache_creation_input_tokens: token_count(usage.get("cacheWrite")),
        cache_read_input_tokens: token_count(usage.get("cacheRead")),
        output_tokens: token_count(usage.get("output")),
    })
}

fn token_count(value: Option<&Value>) -> Number {
    let Some(n) = value.and_then(Value::as_f64) else {
        return Number::from(0u64);
    };
    if !n.is_finite() || n <= 0.0 {
        return Number::from(0u64);
    }
    if n.fract() == 0.0 && n <= u64::MAX as f64 {
        return Number::from(n as u64);
    }
    Number::from_f64(n).unwrap_or_else(|| Number::from(0u64))
}

fn omp_execution_blocks(is_bash: bool, message: &Map<String, Value>) -> Vec<NativeChatBlock> {
    let source = if is_bash {
        message.get("command")
    } else {
        message.get("code")
    }
    .and_then(Value::as_str)
    .unwrap_or("");
    let output = message.get("output").and_then(Value::as_str).unwrap_or("");
    let failed = message.get("cancelled") == Some(&Value::Bool(true))
        || message
            .get("exitCode")
            .and_then(Value::as_f64)
            .is_some_and(|code| code != 0.0);
    vec![
        NativeChatBlock::ToolCall {
            name: if is_bash {
                "bash".to_string()
            } else {
                "python".to_string()
            },
            call_id: None,
            state: None,
            input: Some(Value::String(source.to_string())),
        },
        NativeChatBlock::ToolResult {
            call_id: None,
            output: output.to_string(),
            is_error: failed.then_some(true),
            edit_patch: None,
        },
    ]
}

fn omp_file_mention_paths(files: Option<&Value>) -> Vec<String> {
    let Some(arr) = files.and_then(Value::as_array) else {
        return Vec::new();
    };
    let mut paths = Vec::new();
    for file in arr {
        if let Some(path) = extract_js_trimmed(file.as_object().and_then(|o| o.get("path"))) {
            paths.push(path);
        }
    }
    paths
}

fn omp_custom_message_blocks(record: &Map<String, Value>) -> Vec<NativeChatBlock> {
    if record.get("customType").and_then(Value::as_str) != Some("advisor") {
        return omp_content_blocks(record.get("content"));
    }
    let notes = record
        .get("details")
        .and_then(Value::as_object)
        .and_then(|d| d.get("notes"))
        .and_then(Value::as_array);
    let mut lines = Vec::new();
    if let Some(arr) = notes {
        for value in arr {
            let Some(entry) = value.as_object() else {
                continue;
            };
            let Some(note) = extract_js_trimmed(entry.get("note")) else {
                continue;
            };
            let source =
                extract_js_trimmed(entry.get("advisor")).unwrap_or_else(|| "Advisor".to_string());
            let severity = extract_js_trimmed(entry.get("severity"));
            let line = match severity {
                Some(sev) => format!("{source} ({sev}): {note}"),
                None => format!("{source}: {note}"),
            };
            lines.push(line);
        }
    }
    if lines.is_empty() {
        Vec::new()
    } else {
        vec![NativeChatBlock::Text {
            text: lines.join("\n"),
            presentation: Some(ADVISOR_PRESENTATION.to_string()),
            tone: None,
        }]
    }
}

fn omp_content_blocks(content: Option<&Value>) -> Vec<NativeChatBlock> {
    let Some(content) = content else {
        return Vec::new();
    };
    if let Some(s) = content.as_str() {
        return if !s.trim_matches(is_js_whitespace_char).is_empty() {
            vec![NativeChatBlock::Text {
                text: s.to_string(),
                presentation: None,
                tone: None,
            }]
        } else {
            Vec::new()
        };
    }
    let Some(arr) = content.as_array() else {
        return Vec::new();
    };
    let mut blocks = Vec::new();
    for item in arr {
        if let Some(block) = item.as_object().and_then(omp_content_block) {
            blocks.push(block);
        }
    }
    blocks
}

fn omp_content_block(record: &Map<String, Value>) -> Option<NativeChatBlock> {
    match record.get("type").and_then(Value::as_str)? {
        "text" => extract_js_trimmed(record.get("text")).map(|text| NativeChatBlock::Text {
            text,
            presentation: None,
            tone: None,
        }),
        "thinking" => extract_js_trimmed(record.get("thinking"))
            .or_else(|| extract_js_trimmed(record.get("text")))
            .map(|text| NativeChatBlock::Text {
                text,
                presentation: None,
                tone: None,
            }),
        "toolCall" => {
            let name =
                extract_js_trimmed(record.get("name")).unwrap_or_else(|| "tool".to_string());
            Some(NativeChatBlock::ToolCall {
                name,
                call_id: None,
                state: None,
                input: record.get("arguments").cloned(),
            })
        }
        "image" => {
            let data = extract_js_trimmed(record.get("data"))?;
            if data.starts_with("blob:") {
                return None;
            }
            let mime = extract_js_trimmed(record.get("mimeType"));
            let url = build_image_data_uri(mime.as_deref(), &data)?;
            Some(NativeChatBlock::ImageRef {
                path: None,
                url: Some(url),
                alt: None,
            })
        }
        _ => None,
    }
}
