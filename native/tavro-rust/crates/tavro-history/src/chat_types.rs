use serde::Serialize;

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NativeChatEditPatchHunk {
    pub old_start: i64,
    pub old_lines: i64,
    pub new_start: i64,
    pub new_lines: i64,
    pub lines: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NativeChatEditPatch {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub file_path: Option<String>,
    pub hunks: Vec<NativeChatEditPatchHunk>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(tag = "type")]
pub enum NativeChatBlock {
    #[serde(rename = "text")]
    Text {
        text: String,
        #[serde(skip_serializing_if = "Option::is_none")]
        presentation: Option<String>,
        #[serde(skip_serializing_if = "Option::is_none")]
        tone: Option<String>,
    },
    #[serde(rename = "tool-call")]
    ToolCall {
        name: String,
        #[serde(rename = "callId", skip_serializing_if = "Option::is_none")]
        call_id: Option<String>,
        #[serde(skip_serializing_if = "Option::is_none")]
        state: Option<String>,
        #[serde(skip_serializing_if = "Option::is_none")]
        input: Option<serde_json::Value>,
    },
    #[serde(rename = "tool-result")]
    ToolResult {
        #[serde(rename = "callId", skip_serializing_if = "Option::is_none")]
        call_id: Option<String>,
        output: String,
        #[serde(rename = "isError", skip_serializing_if = "Option::is_none")]
        is_error: Option<bool>,
        #[serde(rename = "editPatch", skip_serializing_if = "Option::is_none")]
        edit_patch: Option<NativeChatEditPatch>,
    },
    #[serde(rename = "image-ref")]
    ImageRef {
        #[serde(skip_serializing_if = "Option::is_none")]
        path: Option<String>,
        #[serde(skip_serializing_if = "Option::is_none")]
        url: Option<String>,
        #[serde(skip_serializing_if = "Option::is_none")]
        alt: Option<String>,
    },
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NativeChatTokenUsage {
    pub input_tokens: serde_json::Number,
    pub cache_creation_input_tokens: serde_json::Number,
    pub cache_read_input_tokens: serde_json::Number,
    pub output_tokens: serde_json::Number,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NativeChatMessage {
    pub id: String,
    pub role: String,
    pub blocks: Vec<NativeChatBlock>,
    pub timestamp: Option<i64>,
    pub source: &'static str,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub model: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub provider: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub usage: Option<NativeChatTokenUsage>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub parent_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub transcript_offset: Option<i64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub transcript_order: Option<i64>,
}

pub fn transcript_fallback_id(file_path: &str, byte_offset: u64) -> String {
    format!("{file_path}:{byte_offset:016}")
}

pub fn is_js_whitespace_char(c: char) -> bool {
    (c.is_whitespace() && c != '\u{0085}') || c == '\u{FEFF}'
}

pub fn extract_js_trimmed(value: Option<&serde_json::Value>) -> Option<String> {
    let s = value?.as_str()?;
    let trimmed = s.trim_matches(is_js_whitespace_char);
    (!trimmed.is_empty()).then(|| trimmed.to_string())
}
