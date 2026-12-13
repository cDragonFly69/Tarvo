use crate::chat_types::{NativeChatBlock, NativeChatMessage, extract_js_trimmed};
use serde_json::Value;

pub const OPENCODE_TRANSCRIPT_MAX_ROW_BYTES: usize = 2 * 1024 * 1024;
const HISTORY_ITEM_TOO_LARGE_TEXT: &str = "This part of the chat was too large to show.";
const HISTORY_ITEM_TOO_LARGE_PRESENTATION: &str = "history-item-too-large";

pub struct OpenCodePartRow {
    pub time_updated: i64,
    pub data: Option<String>,
}

pub fn opencode_messages(
    id: &str,
    role: &str,
    timestamp: Option<i64>,
    part_rows: &[OpenCodePartRow],
    additional_blocks: Vec<NativeChatBlock>,
) -> Vec<NativeChatMessage> {
    let (mut blocks, reasoning, notices) = opencode_message_content(part_rows);
    blocks.extend(additional_blocks);
    let mut messages = Vec::new();
    if !reasoning.is_empty() {
        let reasoning_id = if !blocks.is_empty() || !notices.is_empty() {
            format!("{id}:reasoning")
        } else {
            id.to_string()
        };
        messages.push(NativeChatMessage {
            id: reasoning_id,
            role: "reasoning".to_string(),
            blocks: reasoning,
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
    if !blocks.is_empty() {
        messages.push(NativeChatMessage {
            id: id.to_string(),
            role: role.to_string(),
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
    if !notices.is_empty() {
        let omission_id = if !messages.is_empty() {
            format!("{id}:omission")
        } else {
            id.to_string()
        };
        messages.push(NativeChatMessage {
            id: omission_id,
            role: "system".to_string(),
            blocks: notices,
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
    messages
}

fn opencode_message_content(
    part_rows: &[OpenCodePartRow],
) -> (
    Vec<NativeChatBlock>,
    Vec<NativeChatBlock>,
    Vec<NativeChatBlock>,
) {
    let mut blocks = Vec::new();
    let mut reasoning = Vec::new();
    let mut notices = Vec::new();

    for part_row in part_rows {
        let Some(raw) = part_row.data.as_deref() else {
            notices.push(NativeChatBlock::Text {
                text: HISTORY_ITEM_TOO_LARGE_TEXT.to_string(),
                presentation: Some(HISTORY_ITEM_TOO_LARGE_PRESENTATION.to_string()),
                tone: None,
            });
            continue;
        };
        let Ok(Value::Object(part)) = serde_json::from_str::<Value>(raw) else {
            continue;
        };
        let Some(kind) = part.get("type").and_then(|v| v.as_str()) else {
            continue;
        };
        match kind {
            "text" => {
                if part.get("synthetic").and_then(|v| v.as_bool()) == Some(true) {
                    continue;
                }
                if let Some(text) = extract_js_trimmed(part.get("text")) {
                    blocks.push(NativeChatBlock::Text {
                        text,
                        presentation: None,
                        tone: None,
                    });
                }
            }
            "reasoning" => {
                if let Some(text) = extract_js_trimmed(part.get("text")) {
                    reasoning.push(NativeChatBlock::Text {
                        text,
                        presentation: None,
                        tone: None,
                    });
                }
            }
            "tool" => {
                blocks.extend(opencode_tool_blocks(&part));
            }
            "patch" => {
                let files: Vec<Value> = part
                    .get("files")
                    .and_then(|v| v.as_array())
                    .map(|arr| {
                        arr.iter()
                            .filter(|v| v.is_string())
                            .cloned()
                            .collect::<Vec<_>>()
                    })
                    .unwrap_or_default();
                let mut input = serde_json::Map::new();
                if let Some(hash) = extract_js_trimmed(part.get("hash")) {
                    input.insert("hash".to_string(), Value::String(hash));
                }
                input.insert("files".to_string(), Value::Array(files));
                blocks.push(NativeChatBlock::ToolCall {
                    name: "patch".to_string(),
                    call_id: None,
                    state: Some("completed".to_string()),
                    input: Some(Value::Object(input)),
                });
            }
            "file" => {
                if let Some(block) = opencode_file_block(&part) {
                    blocks.push(block);
                }
            }
            _ => {}
        }
    }

    (blocks, reasoning, notices)
}

fn opencode_file_block(part: &serde_json::Map<String, Value>) -> Option<NativeChatBlock> {
    let mime = extract_js_trimmed(part.get("mime"))?;
    if !mime.starts_with("image/") {
        return None;
    }
    let url = extract_js_trimmed(part.get("url"))?;
    let alt = extract_js_trimmed(part.get("filename"));
    if url.starts_with("data:") || url.starts_with("http://") || url.starts_with("https://") {
        return Some(NativeChatBlock::ImageRef {
            path: None,
            url: Some(url),
            alt,
        });
    }
    if url.starts_with("file://") {
        if let Some(path) = file_url_to_path(&url) {
            return Some(NativeChatBlock::ImageRef {
                path: Some(path),
                url: None,
                alt,
            });
        }
        return Some(NativeChatBlock::ImageRef {
            path: None,
            url: Some(url),
            alt,
        });
    }
    Some(NativeChatBlock::ImageRef {
        path: Some(url),
        url: None,
        alt,
    })
}

fn file_url_to_path(url: &str) -> Option<String> {
    let rest = url.strip_prefix("file://")?;
    let path_part = if let Some(after_local) = rest.strip_prefix("localhost/") {
        format!("/{after_local}")
    } else if rest.starts_with('/') {
        rest.to_string()
    } else {
        return None;
    };
    let decoded = percent_decode(&path_part)?;
    #[cfg(windows)]
    {
        let bytes = decoded.as_bytes();
        if bytes.len() >= 3
            && bytes[0] == b'/'
            && bytes[1].is_ascii_alphabetic()
            && bytes[2] == b':'
        {
            return Some(decoded[1..].replace('/', "\\"));
        }
    }
    Some(decoded)
}

fn percent_decode(input: &str) -> Option<String> {
    let mut bytes = Vec::with_capacity(input.len());
    let raw = input.as_bytes();
    let mut i = 0;
    while i < raw.len() {
        if raw[i] == b'%' {
            if i + 2 >= raw.len() {
                return None;
            }
            let hi = (raw[i + 1] as char).to_digit(16)?;
            let lo = (raw[i + 2] as char).to_digit(16)?;
            bytes.push(((hi << 4) | lo) as u8);
            i += 3;
        } else {
            bytes.push(raw[i]);
            i += 1;
        }
    }
    String::from_utf8(bytes).ok()
}

fn opencode_tool_blocks(part: &serde_json::Map<String, Value>) -> Vec<NativeChatBlock> {
    let name = extract_js_trimmed(part.get("tool")).unwrap_or_else(|| "tool".to_string());
    let state = part.get("state").and_then(|v| v.as_object());
    let call_id = extract_js_trimmed(part.get("callID"))
        .or_else(|| extract_js_trimmed(part.get("id")));
    let lifecycle = match state.and_then(|s| s.get("status")).and_then(|v| v.as_str()) {
        Some("completed") => "completed",
        Some("error") => "failed",
        _ => "running",
    };
    let input = state.and_then(|s| s.get("input")).cloned();
    let mut blocks = vec![NativeChatBlock::ToolCall {
        name,
        call_id: call_id.clone(),
        state: Some(lifecycle.to_string()),
        input,
    }];
    let Some(state) = state else {
        return blocks;
    };
    let output_val = state.get("output");
    let error_val = state.get("error");
    let has_string_output = output_val.is_some_and(|v| v.is_string());
    let has_error = error_val.is_some_and(|v| !v.is_null());
    if !has_string_output && !has_error {
        return blocks;
    }
    let output = if let Some(s) = output_val.and_then(|v| v.as_str()) {
        s.to_string()
    } else if let Some(s) = error_val.and_then(|v| v.as_str()) {
        s.to_string()
    } else if let Some(err) = error_val.filter(|v| !v.is_null()) {
        serde_json::to_string(err).unwrap_or_default()
    } else {
        String::new()
    };
    blocks.push(NativeChatBlock::ToolResult {
        call_id,
        output,
        is_error: has_error.then_some(true),
        edit_patch: None,
    });
    blocks
}
