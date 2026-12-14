use serde::{Deserialize, Serialize};
use serde_json::{Map, Value, json};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ToolHookPhase {
    Before,
    After,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NormalizedAgentToolCall {
    pub phase: ToolHookPhase,
    pub payload: NormalizedAgentToolPayload,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NormalizedAgentToolPayload {
    pub agent: String,
    pub workspace_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub terminal_id: Option<String>,
    pub tool: String,
    pub input: Value,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub call_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub output: Option<Value>,
}

/// Mirrors `normalizeHookEventName` in `provider-event-names.ts`.
pub fn normalize_hook_event_name(value: &str) -> String {
    let trimmed = value.trim();
    if trimmed.is_empty() {
        return String::new();
    }
    let chars: Vec<char> = trimmed.chars().collect();
    let mut camel_split = String::with_capacity(trimmed.len() + 8);
    for (idx, &ch) in chars.iter().enumerate() {
        if idx > 0 {
            let prev = chars[idx - 1];
            if (prev.is_ascii_lowercase() || prev.is_ascii_digit()) && ch.is_ascii_uppercase() {
                camel_split.push('_');
            }
        }
        camel_split.push(ch);
    }

    let mut out = String::with_capacity(camel_split.len());
    let mut in_sep = false;
    for ch in camel_split.chars() {
        if ch == '-' || ch.is_whitespace() {
            if !in_sep {
                out.push('_');
                in_sep = true;
            }
        } else {
            in_sep = false;
            out.extend(ch.to_lowercase());
        }
    }
    out
}

pub fn classify_tool_hook_phase(normalized_event: &str) -> Option<ToolHookPhase> {
    match normalized_event {
        "pre_tool_use"
        | "before_tool"
        | "pre_tool"
        | "pre_tool_call"
        | "before_shell_execution"
        | "before_mcpexecution"
        | "tool.call" => Some(ToolHookPhase::Before),
        "post_tool_use"
        | "post_tool_use_failure"
        | "after_tool"
        | "post_tool"
        | "post_tool_call"
        | "tool.result" => Some(ToolHookPhase::After),
        _ => None,
    }
}

/// Truncates a string to at most `max_units` UTF-16 code units, matching JS `String.prototype.slice(0, max_units)`.
fn slice_utf16_prefix(s: &str, max_units: usize) -> String {
    let mut units = 0usize;
    let mut end_byte = 0usize;
    for (idx, ch) in s.char_indices() {
        let len_utf16 = ch.len_utf16();
        if units + len_utf16 > max_units {
            break;
        }
        units += len_utf16;
        end_byte = idx + ch.len_utf8();
    }
    s[..end_byte].to_owned()
}

fn first_non_empty_string(obj: &Map<String, Value>, keys: &[&str]) -> Option<String> {
    for &key in keys {
        if let Some(Value::String(s)) = obj.get(key) {
            let trimmed = s.trim();
            if !trimmed.is_empty() {
                return Some(trimmed.to_owned());
            }
        }
    }
    None
}

fn first_defined_value(obj: &Map<String, Value>, keys: &[&str]) -> Option<Value> {
    for &key in keys {
        if let Some(val) = obj.get(key)
            && !val.is_null()
        {
            return Some(val.clone());
        }
        if let Some(Value::Null) = obj.get(key) {
            return Some(Value::Null);
        }
    }
    None
}

pub fn normalize_agent_tool_call(
    source: &str,
    hook_event_name: &str,
    hook_payload: &Value,
    workspace_id: Option<String>,
    terminal_id: Option<String>,
) -> Option<NormalizedAgentToolCall> {
    let obj = hook_payload.as_object()?;
    let normalized_event = normalize_hook_event_name(hook_event_name);
    let phase = classify_tool_hook_phase(&normalized_event)?;

    let (tool, input, output) = match source {
        "amp" => (
            first_non_empty_string(obj, &["tool", "toolName", "name"]),
            first_defined_value(obj, &["input", "tool_input", "arguments"]),
            first_defined_value(obj, &["output", "result", "error"]),
        ),
        "cursor" if normalized_event == "before_shell_execution" => {
            let command = first_non_empty_string(obj, &["command"])?;
            (
                Some("Shell".to_owned()),
                Some(json!({ "command": command })),
                None,
            )
        }
        "cursor" if normalized_event == "before_mcpexecution" => (
            Some(first_non_empty_string(obj, &["tool_name"]).unwrap_or_else(|| "MCP".to_owned())),
            first_defined_value(obj, &["tool_input", "command", "url"]),
            None,
        ),
        _ => (
            first_non_empty_string(obj, &["tool_name", "toolName", "tool"]),
            first_defined_value(obj, &["tool_input", "toolInput", "input", "args"]),
            first_defined_value(obj, &["tool_response", "toolResponse", "tool_output", "output"]),
        ),
    };

    let tool = slice_utf16_prefix(&tool?, 256);
    let call_id = first_non_empty_string(obj, &["tool_use_id", "toolUseId", "tool_call_id", "call_id"])
        .map(|id| slice_utf16_prefix(&id, 256));

    Some(NormalizedAgentToolCall {
        phase,
        payload: NormalizedAgentToolPayload {
            agent: source.to_owned(),
            workspace_id,
            terminal_id: terminal_id.filter(|s| !s.is_empty()),
            tool,
            input: input.unwrap_or(Value::Null),
            call_id,
            output: if phase == ToolHookPhase::After {
                output
            } else {
                None
            },
        },
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn normalizes_event_names_matching_ts() {
        assert_eq!(normalize_hook_event_name("PreToolUse"), "pre_tool_use");
        assert_eq!(
            normalize_hook_event_name("beforeMCPExecution"),
            "before_mcpexecution"
        );
        assert_eq!(normalize_hook_event_name("post-tool  use"), "post_tool_use");
        assert_eq!(normalize_hook_event_name("tool.call"), "tool.call");
    }

    #[test]
    fn extracts_claude_and_cursor_tool_calls_with_bounded_fields() {
        let long_tool = "x".repeat(300);
        let payload = json!({
            "tool_name": long_tool,
            "tool_input": { "path": "src/main.rs" },
            "tool_use_id": "call_123"
        });
        let call = normalize_agent_tool_call(
            "claude",
            "PreToolUse",
            &payload,
            Some("ws-1".to_string()),
            None,
        )
        .unwrap();
        assert_eq!(call.phase, ToolHookPhase::Before);
        assert_eq!(call.payload.tool.len(), 256);
        assert_eq!(call.payload.call_id.as_deref(), Some("call_123"));

        let cursor_shell = normalize_agent_tool_call(
            "cursor",
            "beforeShellExecution",
            &json!({ "command": "ls -la" }),
            None,
            None,
        )
        .unwrap();
        assert_eq!(cursor_shell.payload.tool, "Shell");
        assert_eq!(cursor_shell.payload.input, json!({ "command": "ls -la" }));
    }
}
