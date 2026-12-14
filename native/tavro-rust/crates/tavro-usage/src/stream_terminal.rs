//! Domain 7.5: Bounded SSE / JSONL streaming terminal state machine.
//! Pure in-memory state machine: consumes host-fed chunks and produces structured terminal state
//! without owning network sockets or credentials.

use crate::error_classification::{
    ErrorSummaryInput, detect_html_login_redirect, sanitize_error_summary, trim_js,
};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::BTreeMap;

pub const MAX_STREAM_BYTES: usize = 32 * 1024 * 1024;
pub const MAX_EVENT_BYTES: usize = 4 * 1024 * 1024;
pub const MAX_HTML_SNIFF_BYTES: usize = 4_096;
pub const MAX_OPEN_BLOCKS: usize = 1_024;
pub const MAX_STREAM_CHUNKS: usize = 65_536;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum StreamFormat {
    Sse,
    Jsonl,
}

impl StreamFormat {
    pub fn parse(raw: &str) -> Result<Self, String> {
        match raw.trim().to_ascii_lowercase().as_str() {
            "sse" | "event-stream" | "text/event-stream" => Ok(Self::Sse),
            "jsonl" | "ndjson" => Ok(Self::Jsonl),
            other => Err(format!("unsupported stream format: {other}")),
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum StreamProtocol {
    ChatCompletions,
    Anthropic,
    Responses,
    Gemini,
    Generic,
}

impl StreamProtocol {
    pub fn parse(raw: Option<&str>) -> Result<Self, String> {
        match raw.map(|s| s.trim().to_ascii_lowercase()).as_deref() {
            None | Some("") | Some("generic") => Ok(Self::Generic),
            Some("chat-completions") => Ok(Self::ChatCompletions),
            Some("anthropic") => Ok(Self::Anthropic),
            Some("responses") => Ok(Self::Responses),
            Some("gemini") => Ok(Self::Gemini),
            Some(other) => Err(format!("unsupported stream protocol: {other}")),
        }
    }
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct StreamTerminalError {
    pub code: String,
    pub message: String,
    pub status_code: u16,
    pub retryable: bool,
    pub failure_kind: String,
    pub sanitized_summary: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StreamTerminalInput {
    pub format: String,
    #[serde(default)]
    pub protocol: Option<String>,
    #[serde(default)]
    pub content_type: Option<String>,
    #[serde(default)]
    pub chunks: Vec<String>,
    #[serde(default)]
    pub eof: bool,
    #[serde(default)]
    pub max_bytes: Option<usize>,
    #[serde(default)]
    pub max_event_bytes: Option<usize>,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct StreamTerminalOutput {
    /// One of: "completed", "in_progress", "truncated", "tool_call_pending", "empty", "html_redirect", "error"
    pub status: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub finish_reason: Option<String>,
    pub completed: bool,
    pub saw_data: bool,
    pub saw_done_marker: bool,
    pub pending_tool_calls: usize,
    pub open_blocks: usize,
    pub event_count: usize,
    pub total_bytes: usize,
    pub html_redirect_detected: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<StreamTerminalError>,
}

#[derive(Debug, Clone)]
struct OpenBlock {
    is_tool: bool,
    closed: bool,
}

/// Bounded incremental SSE / JSONL terminal state machine.
#[derive(Debug)]
pub struct StreamTerminalMachine {
    format: StreamFormat,
    protocol: StreamProtocol,
    content_type: Option<String>,
    max_bytes: usize,
    max_event_bytes: usize,
    total_bytes: usize,
    sniff_buf: String,
    sniff_decided: bool,
    html_redirect_detected: bool,

    // Line / SSE framing state
    line_buf: String,
    trailing_cr: bool,
    sse_event_name: Option<String>,
    sse_data_lines: Vec<String>,
    sse_data_bytes: usize,

    // Protocol terminal state
    started: bool,
    completed: bool,
    saw_data: bool,
    saw_done_marker: bool,
    saw_tool_call: bool,
    finish_reason: Option<String>,
    blocks: BTreeMap<u64, OpenBlock>,
    event_count: usize,
    eof_seen: bool,
    error: Option<StreamTerminalError>,
}

impl StreamTerminalMachine {
    pub fn new(
        format: StreamFormat,
        protocol: StreamProtocol,
        content_type: Option<String>,
        max_bytes: Option<usize>,
        max_event_bytes: Option<usize>,
    ) -> Self {
        let max_bytes = max_bytes.unwrap_or(MAX_STREAM_BYTES).clamp(1, MAX_STREAM_BYTES);
        let max_event_bytes = max_event_bytes
            .unwrap_or(MAX_EVENT_BYTES)
            .clamp(1, MAX_EVENT_BYTES);

        let mut machine = Self {
            format,
            protocol,
            content_type,
            max_bytes,
            max_event_bytes,
            total_bytes: 0,
            sniff_buf: String::new(),
            sniff_decided: false,
            html_redirect_detected: false,
            line_buf: String::new(),
            trailing_cr: false,
            sse_event_name: None,
            sse_data_lines: Vec::new(),
            sse_data_bytes: 0,
            started: false,
            completed: false,
            saw_data: false,
            saw_done_marker: false,
            saw_tool_call: false,
            finish_reason: None,
            blocks: BTreeMap::new(),
            event_count: 0,
            eof_seen: false,
            error: None,
        };

        if let Some(ct) = machine.content_type.as_deref()
            && detect_html_login_redirect(Some(ct), "")
        {
            machine.mark_html_redirect(
                "Received HTML response instead of event stream (possible login redirect).",
            );
        }

        machine
    }

    fn make_error(
        code: &str,
        message: &str,
        status_code: u16,
        retryable: bool,
        failure_kind: &str,
    ) -> StreamTerminalError {
        let sanitized_summary = sanitize_error_summary(&ErrorSummaryInput {
            text: message.to_string(),
            max_chars: None,
        })
        .summary;
        StreamTerminalError {
            code: code.to_string(),
            message: sanitized_summary.clone(),
            status_code,
            retryable,
            failure_kind: failure_kind.to_string(),
            sanitized_summary,
        }
    }

    fn mark_html_redirect(&mut self, msg: &str) {
        self.html_redirect_detected = true;
        self.sniff_decided = true;
        if self.error.is_none() {
            self.error = Some(Self::make_error(
                "html_login_redirect",
                msg,
                502,
                false,
                "stale-token",
            ));
        }
    }

    fn set_error(
        &mut self,
        code: &str,
        message: &str,
        status_code: u16,
        retryable: bool,
        failure_kind: &str,
    ) {
        if self.error.is_none() {
            self.error = Some(Self::make_error(
                code,
                message,
                status_code,
                retryable,
                failure_kind,
            ));
        }
    }

    fn check_html_sniff(&mut self, chunk: &str) {
        if self.sniff_decided || self.error.is_some() {
            return;
        }
        if self.sniff_buf.len() < MAX_HTML_SNIFF_BYTES {
            let remaining = MAX_HTML_SNIFF_BYTES - self.sniff_buf.len();
            let take = chunk.len().min(remaining);
            let mut end = take;
            while end > 0 && !chunk.is_char_boundary(end) {
                end -= 1;
            }
            self.sniff_buf.push_str(&chunk[..end]);
        }
        let trimmed = trim_js(&self.sniff_buf);
        if trimmed.is_empty() {
            return;
        }
        if detect_html_login_redirect(self.content_type.as_deref(), trimmed) {
            self.mark_html_redirect(
                "Stream body appears to be an HTML login or error page rather than structured stream data.",
            );
        } else if !trimmed.starts_with('<') || self.sniff_buf.len() >= 64 {
            self.sniff_decided = true;
        }
    }

    pub fn feed_chunk(&mut self, chunk: &str) -> StreamTerminalOutput {
        if self.error.is_some() || self.eof_seen {
            return self.snapshot();
        }
        self.total_bytes = self.total_bytes.saturating_add(chunk.len());
        if self.total_bytes > self.max_bytes {
            self.set_error(
                "stream_size_exceeded",
                "The model response exceeded the size limit.",
                502,
                false,
                "parse",
            );
            return self.snapshot();
        }

        self.check_html_sniff(chunk);
        if self.error.is_some() {
            return self.snapshot();
        }

        match self.format {
            StreamFormat::Sse => self.feed_sse_chunk(chunk),
            StreamFormat::Jsonl => self.feed_jsonl_chunk(chunk),
        }

        self.snapshot()
    }

    pub fn finish(&mut self) -> StreamTerminalOutput {
        if self.eof_seen {
            return self.snapshot();
        }
        self.eof_seen = true;

        if self.error.is_none() {
            match self.format {
                StreamFormat::Sse => {
                    // Flush deferred trailing CR at EOF (matches eventsource-parser parity).
                    if self.trailing_cr {
                        self.trailing_cr = false;
                        self.process_sse_line();
                    }
                    if !self.line_buf.is_empty() {
                        self.process_sse_line();
                    }
                    if !self.sse_data_lines.is_empty() || self.sse_event_name.is_some() {
                        self.dispatch_sse_event();
                    }
                }
                StreamFormat::Jsonl => {
                    if !self.line_buf.is_empty() {
                        let line = std::mem::take(&mut self.line_buf);
                        let trimmed = trim_js(&line);
                        if !trimmed.is_empty() {
                            self.consume_jsonl_line(trimmed, true);
                        }
                    }
                }
            }
        }

        if self.error.is_none() && self.protocol == StreamProtocol::Gemini && !self.completed && self.saw_data
        {
            self.completed = true;
            if self.finish_reason.is_none() {
                self.finish_reason = Some(
                    if self.saw_tool_call {
                        "tool_calls"
                    } else {
                        "stop"
                    }
                    .to_string(),
                );
            }
        }

        if self.error.is_none() && !self.completed {
            let pending_tools = self.pending_tool_calls_count();
            if !self.saw_data && !self.saw_done_marker {
                self.set_error(
                    "empty_stream",
                    "The model stream ended without any events.",
                    502,
                    true,
                    "parse",
                );
            } else if pending_tools > 0 {
                self.set_error(
                    "tool_call_pending",
                    "The model stream ended with pending tool call content.",
                    502,
                    true,
                    "parse",
                );
            } else if self.protocol != StreamProtocol::Generic || self.open_blocks_count() > 0 {
                self.set_error(
                    "stream_truncated",
                    "The model stream ended before its completion event.",
                    502,
                    true,
                    "network",
                );
            }
        }

        self.snapshot()
    }

    fn feed_sse_chunk(&mut self, chunk: &str) {
        for ch in chunk.chars() {
            if self.error.is_some() {
                return;
            }
            if self.trailing_cr {
                self.trailing_cr = false;
                if ch == '\n' {
                    self.process_sse_line();
                    continue;
                }
                self.process_sse_line();
            }
            if ch == '\r' {
                self.trailing_cr = true;
            } else if ch == '\n' {
                self.process_sse_line();
            } else {
                if self.line_buf.len() + ch.len_utf8() > self.max_event_bytes {
                    self.set_error(
                        "event_size_exceeded",
                        "The model event exceeded the size limit.",
                        502,
                        false,
                        "parse",
                    );
                    return;
                }
                self.line_buf.push(ch);
            }
        }
    }

    fn process_sse_line(&mut self) {
        let line = std::mem::take(&mut self.line_buf);
        if line.is_empty() {
            self.dispatch_sse_event();
            return;
        }
        if line.starts_with(':') {
            return;
        }
        let (field, raw_value) = match line.find(':') {
            Some(idx) => {
                let val = &line[idx + 1..];
                let val = val.strip_prefix(' ').unwrap_or(val);
                (&line[..idx], val)
            }
            None => (line.as_str(), ""),
        };
        match field {
            "event" => {
                self.sse_event_name = Some(raw_value.to_string());
            }
            "data" => {
                let add = raw_value.len() + usize::from(!self.sse_data_lines.is_empty());
                if self.sse_data_bytes + add > self.max_event_bytes {
                    self.set_error(
                        "event_size_exceeded",
                        "The model event exceeded the size limit.",
                        502,
                        false,
                        "parse",
                    );
                    return;
                }
                self.sse_data_bytes += add;
                self.sse_data_lines.push(raw_value.to_string());
            }
            _ => {}
        }
    }

    fn dispatch_sse_event(&mut self) {
        let event_name = self.sse_event_name.take();
        if self.sse_data_lines.is_empty() {
            return;
        }
        let data = self.sse_data_lines.join("\n");
        self.sse_data_lines.clear();
        self.sse_data_bytes = 0;

        if data.len() > self.max_event_bytes {
            self.set_error(
                "event_size_exceeded",
                "The model event exceeded the size limit.",
                502,
                false,
                "parse",
            );
            return;
        }

        self.consume_sse_event(&data, event_name.as_deref());
    }

    fn consume_sse_event(&mut self, data: &str, event_name: Option<&str>) {
        if data == "[DONE]" {
            self.saw_done_marker = true;
            match self.protocol {
                StreamProtocol::ChatCompletions => {
                    if self.finish_reason.is_none() || self.completed {
                        self.set_error(
                            "missing_finish_reason",
                            "The model ended without a valid finish reason.",
                            502,
                            true,
                            "parse",
                        );
                    } else {
                        self.completed = true;
                    }
                }
                StreamProtocol::Generic => {
                    self.completed = true;
                }
                StreamProtocol::Anthropic | StreamProtocol::Responses | StreamProtocol::Gemini => {
                    if !self.completed {
                        self.set_error(
                            "unexpected_done_marker",
                            "Unexpected completion marker.",
                            502,
                            false,
                            "parse",
                        );
                    }
                }
            }
            return;
        }

        if detect_html_login_redirect(None, data) {
            self.mark_html_redirect("SSE payload contained an HTML login or error page.");
            return;
        }

        let parsed: Value = match serde_json::from_str(data) {
            Ok(v) => v,
            Err(_) => {
                self.set_error(
                    "invalid_json_event",
                    "The model stream emitted malformed JSON event data.",
                    502,
                    false,
                    "parse",
                );
                return;
            }
        };

        let Some(obj) = parsed.as_object() else {
            self.set_error(
                "invalid_event_payload",
                "Expected a JSON object in model stream event.",
                502,
                false,
                "parse",
            );
            return;
        };

        if let Some(ev) = event_name
            && let Some(row_type) = obj.get("type").and_then(|v| v.as_str())
            && ev != row_type
        {
            self.set_error(
                "mismatched_event_type",
                "Model event type does not match its payload.",
                502,
                false,
                "parse",
            );
            return;
        }

        self.saw_data = true;
        self.event_count += 1;
        self.consume_protocol_object(obj, event_name);
    }

    fn feed_jsonl_chunk(&mut self, chunk: &str) {
        for ch in chunk.chars() {
            if self.error.is_some() {
                return;
            }
            if ch == '\n' {
                let line = std::mem::take(&mut self.line_buf);
                let trimmed = trim_js(line.trim_end_matches('\r'));
                if !trimmed.is_empty() {
                    self.consume_jsonl_line(trimmed, false);
                }
            } else {
                if self.line_buf.len() + ch.len_utf8() > self.max_event_bytes {
                    self.set_error(
                        "event_size_exceeded",
                        "The JSONL stream line exceeded the size limit.",
                        502,
                        false,
                        "parse",
                    );
                    return;
                }
                self.line_buf.push(ch);
            }
        }
    }

    fn consume_jsonl_line(&mut self, line: &str, at_eof: bool) {
        if detect_html_login_redirect(None, line) {
            self.mark_html_redirect("JSONL stream contained an HTML login or error page.");
            return;
        }
        let parsed: Value = match serde_json::from_str(line) {
            Ok(v) => v,
            Err(_) => {
                if at_eof {
                    self.set_error(
                        "stream_truncated",
                        "JSONL stream ended with an incomplete trailing JSON line.",
                        502,
                        true,
                        "network",
                    );
                } else {
                    self.set_error(
                        "invalid_json_line",
                        "JSONL stream contained malformed JSON.",
                        502,
                        false,
                        "parse",
                    );
                }
                return;
            }
        };
        let Some(obj) = parsed.as_object() else {
            self.set_error(
                "invalid_event_payload",
                "Expected a JSON object on JSONL stream line.",
                502,
                false,
                "parse",
            );
            return;
        };
        self.saw_data = true;
        self.event_count += 1;
        self.consume_protocol_object(obj, None);
    }

    fn check_upstream_error(&mut self, obj: &serde_json::Map<String, Value>) -> bool {
        if let Some(err_val) = obj.get("error")
            && !err_val.is_null()
        {
            let msg = err_val
                .get("message")
                .and_then(|v| v.as_str())
                .or_else(|| err_val.as_str())
                .unwrap_or("Upstream model stream reported an error.");
            self.set_error("upstream_error", msg, 502, false, "server");
            return true;
        }
        if obj.get("type").and_then(|v| v.as_str()) == Some("response.failed") {
            let msg = obj
                .get("response")
                .and_then(|r| r.get("error"))
                .and_then(|e| e.get("message"))
                .and_then(|v| v.as_str())
                .unwrap_or("Model response failed.");
            self.set_error("response_failed", msg, 502, false, "server");
            return true;
        }
        false
    }

    fn consume_protocol_object(
        &mut self,
        obj: &serde_json::Map<String, Value>,
        event_name: Option<&str>,
    ) {
        if self.completed {
            self.set_error(
                "data_after_completion",
                "Data arrived after the model completion event.",
                502,
                false,
                "parse",
            );
            return;
        }

        if self.check_upstream_error(obj) {
            return;
        }

        match self.protocol {
            StreamProtocol::ChatCompletions => self.consume_chat_completions(obj),
            StreamProtocol::Anthropic => self.consume_anthropic(obj, event_name),
            StreamProtocol::Responses => self.consume_responses(obj, event_name),
            StreamProtocol::Gemini => self.consume_gemini(obj),
            StreamProtocol::Generic => self.consume_generic(obj),
        }
    }

    fn consume_chat_completions(&mut self, obj: &serde_json::Map<String, Value>) {
        if let Some(choices) = obj.get("choices").and_then(|v| v.as_array()) {
            for choice in choices {
                let Some(cobj) = choice.as_object() else {
                    continue;
                };
                if let Some(delta) = cobj.get("delta").and_then(|v| v.as_object()) {
                    if delta
                        .get("refusal")
                        .and_then(|v| v.as_str())
                        .is_some_and(|s| !s.is_empty())
                    {
                        self.set_error(
                            "model_refusal",
                            "The model provider refused this response.",
                            422,
                            false,
                            "usage-unavailable",
                        );
                        return;
                    }
                    if let Some(tcalls) = delta.get("tool_calls").and_then(|v| v.as_array())
                        && !tcalls.is_empty()
                    {
                        self.saw_tool_call = true;
                        for raw_tc in tcalls {
                            let idx = raw_tc
                                .get("index")
                                .and_then(|v| v.as_u64())
                                .unwrap_or(0);
                            if self.blocks.len() < MAX_OPEN_BLOCKS {
                                self.blocks.entry(idx).or_insert(OpenBlock {
                                    is_tool: true,
                                    closed: false,
                                });
                            }
                        }
                    }
                }
                if let Some(fr) = cobj.get("finish_reason").and_then(|v| v.as_str()) {
                    if self.finish_reason.is_some() {
                        self.set_error(
                            "duplicate_finish_reason",
                            "Duplicate model finish reason.",
                            502,
                            false,
                            "parse",
                        );
                        return;
                    }
                    let mapped = match fr {
                        "stop" => "stop",
                        "length" => "length",
                        "tool_calls" | "function_call" => {
                            self.saw_tool_call = true;
                            "tool_calls"
                        }
                        "content_filter" => "content_filter",
                        other => other,
                    };
                    self.finish_reason = Some(mapped.to_string());
                    for block in self.blocks.values_mut() {
                        block.closed = true;
                    }
                }
            }
        }
    }

    fn consume_anthropic(
        &mut self,
        obj: &serde_json::Map<String, Value>,
        event_name: Option<&str>,
    ) {
        let ev_type = obj
            .get("type")
            .and_then(|v| v.as_str())
            .or(event_name)
            .unwrap_or("");
        match ev_type {
            "ping" => {}
            "message_start" => {
                if self.started {
                    self.set_error(
                        "duplicate_message_start",
                        "Duplicate model message start.",
                        502,
                        false,
                        "parse",
                    );
                    return;
                }
                self.started = true;
            }
            "content_block_start" => {
                if !self.started {
                    self.set_error(
                        "before_message_start",
                        "Model content arrived before message_start.",
                        502,
                        false,
                        "parse",
                    );
                    return;
                }
                let index = obj.get("index").and_then(|v| v.as_u64()).unwrap_or(0);
                if self.blocks.len() >= MAX_OPEN_BLOCKS {
                    self.set_error(
                        "too_many_blocks",
                        "Stream exceeded maximum open content blocks.",
                        502,
                        false,
                        "parse",
                    );
                    return;
                }
                let btype = obj
                    .get("content_block")
                    .and_then(|b| b.get("type"))
                    .and_then(|v| v.as_str())
                    .unwrap_or("");
                let is_tool = btype == "tool_use";
                if is_tool {
                    self.saw_tool_call = true;
                }
                self.blocks.insert(
                    index,
                    OpenBlock {
                        is_tool,
                        closed: false,
                    },
                );
            }
            "content_block_stop" => {
                let index = obj.get("index").and_then(|v| v.as_u64()).unwrap_or(0);
                if let Some(block) = self.blocks.get_mut(&index) {
                    block.closed = true;
                } else {
                    self.set_error(
                        "unopened_block",
                        "Model delta refers to an unopened content block.",
                        502,
                        false,
                        "parse",
                    );
                }
            }
            "message_delta" => {
                if let Some(sr) = obj
                    .get("delta")
                    .and_then(|d| d.get("stop_reason"))
                    .and_then(|v| v.as_str())
                {
                    if self.finish_reason.is_some() {
                        self.set_error(
                            "duplicate_finish_reason",
                            "Duplicate model finish reason.",
                            502,
                            false,
                            "parse",
                        );
                        return;
                    }
                    let mapped = match sr {
                        "end_turn" | "stop_sequence" => "stop",
                        "max_tokens" => "length",
                        "tool_use" => "tool_calls",
                        "refusal" => "content_filter",
                        other => other,
                    };
                    self.finish_reason = Some(mapped.to_string());
                }
            }
            "message_stop" => {
                if self.finish_reason.is_none() || self.open_blocks_count() > 0 {
                    self.set_error(
                        "unfinished_content",
                        "The model stopped with unfinished content or no finish reason.",
                        502,
                        false,
                        "parse",
                    );
                    return;
                }
                self.completed = true;
            }
            _ => {}
        }
    }

    fn consume_responses(
        &mut self,
        obj: &serde_json::Map<String, Value>,
        event_name: Option<&str>,
    ) {
        let ev_type = obj
            .get("type")
            .and_then(|v| v.as_str())
            .or(event_name)
            .unwrap_or("");
        match ev_type {
            "response.created" | "response.in_progress" => {
                self.started = true;
            }
            "response.output_item.added" => {
                let index = obj.get("output_index").and_then(|v| v.as_u64()).unwrap_or(0);
                let itype = obj
                    .get("item")
                    .and_then(|i| i.get("type"))
                    .and_then(|v| v.as_str())
                    .unwrap_or("");
                let is_tool = matches!(itype, "function_call" | "custom_tool_call");
                if is_tool {
                    self.saw_tool_call = true;
                }
                if self.blocks.len() < MAX_OPEN_BLOCKS {
                    self.blocks.insert(
                        index,
                        OpenBlock {
                            is_tool,
                            closed: false,
                        },
                    );
                }
            }
            "response.output_item.done" => {
                let index = obj.get("output_index").and_then(|v| v.as_u64()).unwrap_or(0);
                if let Some(block) = self.blocks.get_mut(&index) {
                    block.closed = true;
                }
            }
            "response.completed" | "response.incomplete" => {
                let response = obj.get("response").and_then(|v| v.as_object());
                let incomplete_reason = response
                    .and_then(|r| r.get("incomplete_details"))
                    .and_then(|d| d.get("reason"))
                    .and_then(|v| v.as_str());
                let has_tool = self.saw_tool_call
                    || response
                        .and_then(|r| r.get("output"))
                        .and_then(|v| v.as_array())
                        .is_some_and(|arr| {
                            arr.iter().any(|item| {
                                matches!(
                                    item.get("type").and_then(|v| v.as_str()),
                                    Some("function_call" | "custom_tool_call")
                                )
                            })
                        });
                for block in self.blocks.values_mut() {
                    block.closed = true;
                }
                self.finish_reason = Some(
                    if ev_type == "response.incomplete" {
                        match incomplete_reason {
                            Some("max_output_tokens") => "length",
                            Some("content_filter") => "content_filter",
                            _ => "length",
                        }
                    } else if has_tool {
                        "tool_calls"
                    } else {
                        "stop"
                    }
                    .to_string(),
                );
                self.completed = true;
            }
            _ => {}
        }
    }

    fn consume_gemini(&mut self, obj: &serde_json::Map<String, Value>) {
        if let Some(candidates) = obj.get("candidates").and_then(|v| v.as_array())
            && let Some(first) = candidates.first().and_then(|v| v.as_object())
        {
            if let Some(parts) = first
                .get("content")
                .and_then(|c| c.get("parts"))
                .and_then(|p| p.as_array())
            {
                for part in parts {
                    if part.get("functionCall").is_some() {
                        self.saw_tool_call = true;
                    }
                }
            }
            if let Some(fr) = first.get("finishReason").and_then(|v| v.as_str())
                && fr != "FINISH_REASON_UNSPECIFIED"
            {
                match fr {
                    "STOP" => {
                        self.finish_reason = Some(
                            if self.saw_tool_call {
                                "tool_calls"
                            } else {
                                "stop"
                            }
                            .to_string(),
                        );
                    }
                    "MAX_TOKENS" => self.finish_reason = Some("length".to_string()),
                    "SAFETY" | "RECITATION" | "BLOCKLIST" | "PROHIBITED_CONTENT" | "SPII"
                    | "IMAGE_SAFETY" => self.finish_reason = Some("content_filter".to_string()),
                    "MALFORMED_FUNCTION_CALL" => {
                        self.set_error(
                            "malformed_function_call",
                            "The Gemini model returned a malformed function call.",
                            502,
                            false,
                            "parse",
                        );
                    }
                    other => {
                        self.set_error(
                            "unsupported_finish_reason",
                            &format!("Unsupported Gemini completion status {other}."),
                            502,
                            false,
                            "parse",
                        );
                    }
                }
            }
        }
    }

    fn consume_generic(&mut self, obj: &serde_json::Map<String, Value>) {
        if obj.get("done").and_then(|v| v.as_bool()) == Some(true)
            || obj.get("type").and_then(|v| v.as_str()) == Some("done")
        {
            self.completed = true;
            if self.finish_reason.is_none() {
                self.finish_reason = Some("stop".to_string());
            }
        }
        if let Some(fr) = obj
            .get("finish_reason")
            .or_else(|| obj.get("stop_reason"))
            .and_then(|v| v.as_str())
        {
            self.finish_reason = Some(fr.to_string());
            self.completed = true;
        }
    }

    fn pending_tool_calls_count(&self) -> usize {
        self.blocks
            .values()
            .filter(|b| b.is_tool && !b.closed)
            .count()
    }

    fn open_blocks_count(&self) -> usize {
        self.blocks.values().filter(|b| !b.closed).count()
    }

    pub fn snapshot(&self) -> StreamTerminalOutput {
        let pending_tool_calls = self.pending_tool_calls_count();
        let open_blocks = self.open_blocks_count();

        let status = if self.html_redirect_detected {
            "html_redirect"
        } else if let Some(ref err) = self.error {
            match err.code.as_str() {
                "empty_stream" => "empty",
                "tool_call_pending" => "tool_call_pending",
                "stream_truncated" => "truncated",
                _ => "error",
            }
        } else if self.completed {
            "completed"
        } else if self.eof_seen {
            if !self.saw_data && !self.saw_done_marker {
                "empty"
            } else if pending_tool_calls > 0 {
                "tool_call_pending"
            } else if self.protocol == StreamProtocol::Generic && self.saw_data {
                "completed"
            } else {
                "truncated"
            }
        } else {
            "in_progress"
        }
        .to_string();

        StreamTerminalOutput {
            status,
            finish_reason: self.finish_reason.clone(),
            completed: self.completed
                || (self.eof_seen
                    && self.error.is_none()
                    && self.protocol == StreamProtocol::Generic
                    && self.saw_data),
            saw_data: self.saw_data,
            saw_done_marker: self.saw_done_marker,
            pending_tool_calls,
            open_blocks,
            event_count: self.event_count,
            total_bytes: self.total_bytes,
            html_redirect_detected: self.html_redirect_detected,
            error: self.error.clone(),
        }
    }
}

/// Evaluate a batch of SSE or JSONL chunks through the bounded terminal state machine.
pub fn evaluate_stream_terminal(input: &StreamTerminalInput) -> Result<StreamTerminalOutput, String> {
    if input.chunks.len() > MAX_STREAM_CHUNKS {
        return Err(format!(
            "stream chunks exceeded maximum bound ({MAX_STREAM_CHUNKS})"
        ));
    }
    let format = StreamFormat::parse(&input.format)?;
    let protocol = StreamProtocol::parse(input.protocol.as_deref())?;
    let mut machine = StreamTerminalMachine::new(
        format,
        protocol,
        input.content_type.clone(),
        input.max_bytes,
        input.max_event_bytes,
    );
    for chunk in &input.chunks {
        machine.feed_chunk(chunk);
        if machine.error.is_some() {
            break;
        }
    }
    if input.eof {
        Ok(machine.finish())
    } else {
        Ok(machine.snapshot())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn chat_completions_normal_completion_and_final_cr() {
        let out = evaluate_stream_terminal(&StreamTerminalInput {
            format: "sse".to_string(),
            protocol: Some("chat-completions".to_string()),
            content_type: Some("text/event-stream".to_string()),
            chunks: vec![
                "data: {\"choices\":[{\"index\":0,\"delta\":{\"content\":\"hi\"},\"finish_reason\":null}]}\r\r"
                    .to_string(),
                "data: {\"choices\":[{\"index\":0,\"delta\":{},\"finish_reason\":\"stop\"}]}\r\r"
                    .to_string(),
                "data: [DONE]\r".to_string(),
            ],
            eof: true,
            max_bytes: None,
            max_event_bytes: None,
        })
        .unwrap();
        assert_eq!(out.status, "completed");
        assert!(out.completed);
        assert_eq!(out.finish_reason.as_deref(), Some("stop"));
        assert!(out.saw_done_marker);
        assert!(out.error.is_none());
    }

    #[test]
    fn detects_unexpected_truncation_and_empty_stream() {
        let truncated = evaluate_stream_terminal(&StreamTerminalInput {
            format: "sse".to_string(),
            protocol: Some("chat-completions".to_string()),
            content_type: Some("text/event-stream".to_string()),
            chunks: vec![
                "data: {\"choices\":[{\"delta\":{\"content\":\"partial\"},\"finish_reason\":\"stop\"}]}\n\n"
                    .to_string(),
            ],
            eof: true,
            max_bytes: None,
            max_event_bytes: None,
        })
        .unwrap();
        assert_eq!(truncated.status, "truncated");
        assert!(!truncated.completed);
        assert_eq!(
            truncated.error.as_ref().map(|e| e.code.as_str()),
            Some("stream_truncated")
        );

        let empty = evaluate_stream_terminal(&StreamTerminalInput {
            format: "sse".to_string(),
            protocol: Some("anthropic".to_string()),
            content_type: Some("text/event-stream".to_string()),
            chunks: vec![],
            eof: true,
            max_bytes: None,
            max_event_bytes: None,
        })
        .unwrap();
        assert_eq!(empty.status, "empty");
        assert!(!empty.completed);
    }

    #[test]
    fn detects_pending_tool_call_on_premature_eof() {
        let pending = evaluate_stream_terminal(&StreamTerminalInput {
            format: "sse".to_string(),
            protocol: Some("anthropic".to_string()),
            content_type: Some("text/event-stream".to_string()),
            chunks: vec![
                "data: {\"type\":\"message_start\",\"message\":{}}\n\n".to_string(),
                "data: {\"type\":\"content_block_start\",\"index\":0,\"content_block\":{\"type\":\"tool_use\",\"id\":\"t1\",\"name\":\"run\"}}\n\n".to_string(),
            ],
            eof: true,
            max_bytes: None,
            max_event_bytes: None,
        })
        .unwrap();
        assert_eq!(pending.status, "tool_call_pending");
        assert_eq!(pending.pending_tool_calls, 1);
        assert!(!pending.completed);
    }

    #[test]
    fn guards_against_html_login_redirect_even_with_event_stream_header() {
        let html = evaluate_stream_terminal(&StreamTerminalInput {
            format: "sse".to_string(),
            protocol: Some("chat-completions".to_string()),
            content_type: Some("text/event-stream".to_string()),
            chunks: vec![
                "<!DOCTYPE html><html><head><title>Sign in</title></head><body>Please log in</body></html>"
                    .to_string(),
            ],
            eof: true,
            max_bytes: None,
            max_event_bytes: None,
        })
        .unwrap();
        assert_eq!(html.status, "html_redirect");
        assert!(html.html_redirect_detected);
        assert_eq!(
            html.error.as_ref().map(|e| e.failure_kind.as_str()),
            Some("stale-token")
        );
    }

    #[test]
    fn jsonl_stream_truncation_and_redacted_upstream_error() {
        let truncated_jsonl = evaluate_stream_terminal(&StreamTerminalInput {
            format: "jsonl".to_string(),
            protocol: Some("generic".to_string()),
            content_type: Some("application/x-ndjson".to_string()),
            chunks: vec![
                "{\"type\":\"delta\",\"text\":\"ok\"}\n".to_string(),
                "{\"type\":\"delta\",\"text\":\"cut".to_string(),
            ],
            eof: true,
            max_bytes: None,
            max_event_bytes: None,
        })
        .unwrap();
        assert_eq!(truncated_jsonl.status, "truncated");

        let upstream_err = evaluate_stream_terminal(&StreamTerminalInput {
            format: "sse".to_string(),
            protocol: Some("responses".to_string()),
            content_type: Some("text/event-stream".to_string()),
            chunks: vec![
                "data: {\"type\":\"response.failed\",\"response\":{\"error\":{\"message\":\"upstream failed Authorization: Bearer secret_token_123456\"}}}\n\n"
                    .to_string(),
            ],
            eof: true,
            max_bytes: None,
            max_event_bytes: None,
        })
        .unwrap();
        assert_eq!(upstream_err.status, "error");
        let err = upstream_err.error.unwrap();
        assert!(!err.sanitized_summary.contains("secret_token_123456"));
        assert!(err.sanitized_summary.contains("[redacted"));
    }
}
