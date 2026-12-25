//! Walk provider transcripts into context buckets and per-request rows.
//! Token splits are estimated here; the host only supplies a file path.

use serde_json::{Map, Value};
use std::collections::BTreeMap;

pub(crate) const SEGMENT_KEYS: [&str; 7] = [
    "messages",
    "memory_files",
    "system_tools",
    "mcp_tools",
    "system_prompt",
    "skills",
    "subagents",
];

const MEMORY_NAMES: [&str; 4] = ["MEMORY.md", "AGENTS.md", "CLAUDE.md", "SOUL.md"];
const MAX_NODES: u32 = 8_000;
const MAX_DEPTH: u32 = 8;
const MAX_PREVIEW_CHARS: usize = 72;

#[derive(Clone, Debug)]
pub(crate) struct SegmentDraft {
    pub tokens: u64,
    pub items: BTreeMap<String, u64>,
}

#[derive(Clone, Debug)]
pub(crate) struct DraftTool {
    pub name: String,
    pub kind: String,
}

#[derive(Clone, Debug)]
pub(crate) struct DraftRequest {
    pub turn: u32,
    pub preview: String,
    pub id: String,
    pub timestamp_ms: i64,
    pub input_tokens: u64,
    pub output_tokens: u64,
    pub reasoning_tokens: u64,
    pub cache_read_tokens: u64,
    pub cache_write_tokens: u64,
    pub duration_ms: u64,
    pub tools: Vec<DraftTool>,
}

#[derive(Clone, Debug)]
pub(crate) struct WalkedTranscript {
    pub model: Option<String>,
    pub window: Option<u64>,
    pub provider: Option<String>,
    pub explicit_segments: bool,
    pub segments: Vec<SegmentDraft>,
    pub requests: Vec<DraftRequest>,
}

pub(crate) fn walk_transcript(bytes: &[u8]) -> WalkedTranscript {
    let mut acc = Accumulator::default();
    let text = String::from_utf8_lossy(bytes);
    let trimmed = text.trim();
    if trimmed.is_empty() {
        return acc.finish();
    }
    if trimmed.starts_with('[')
        && let Ok(Value::Array(items)) = serde_json::from_str::<Value>(trimmed)
    {
        for item in items {
            acc.absorb(&item, 0);
        }
        return acc.finish();
    }
    for line in trimmed.split('\n') {
        let line = line.trim();
        if line.is_empty() {
            continue;
        }
        if let Ok(value) = serde_json::from_str::<Value>(line) {
            acc.absorb(&value, 0);
        }
    }
    acc.finish()
}

#[derive(Default)]
struct Accumulator {
    model: Option<String>,
    window: Option<u64>,
    provider: Option<String>,
    explicit: bool,
    segments: Vec<SegmentDraft>,
    requests: Vec<DraftRequest>,
    dedup_index: BTreeMap<String, usize>,
    last_codex_total: Option<(u64, u64, u64, u64)>,
    previews: BTreeMap<u32, String>,
    turn: u32,
    nodes: u32,
    next_id: u64,
}

impl Accumulator {
    fn finish(mut self) -> WalkedTranscript {
        if self.segments.is_empty() {
            self.segments = empty_segments();
        }
        for request in &mut self.requests {
            if request.preview.is_empty()
                && let Some(preview) = self.previews.get(&request.turn)
            {
                request.preview.clone_from(preview);
            }
        }
        WalkedTranscript {
            model: self.model,
            window: self.window,
            provider: self.provider,
            explicit_segments: self.explicit,
            segments: self.segments,
            requests: self.requests,
        }
    }

    fn absorb(&mut self, value: &Value, depth: u32) {
        if self.nodes >= MAX_NODES || depth > MAX_DEPTH {
            return;
        }
        self.nodes += 1;
        let Value::Object(map) = value else {
            if let Value::Array(items) = value {
                for item in items {
                    self.absorb(item, depth + 1);
                }
            }
            return;
        };
        if self.absorb_declared(map)
            || self.absorb_codex_record(map)
            || self.absorb_antigravity_record(map)
        {
            return;
        }
        self.collect_categories(map);
        let user = self.note_user(map);
        let request = self.note_request(map);
        if user || request {
            return;
        }
        for (key, child) in map {
            if key == "usage" || consumed_key(key) {
                continue;
            }
            self.absorb(child, depth + 1);
        }
    }

    fn absorb_antigravity_record(&mut self, map: &Map<String, Value>) -> bool {
        let kind = text_of(map.get("type")).unwrap_or_default();
        let source = text_of(map.get("source")).unwrap_or_default();
        let is_ag_step = matches!(
            kind.as_str(),
            "USER_INPUT" | "SYSTEM_MESSAGE" | "PLANNER_RESPONSE" | "GENERIC"
        ) || matches!(
            source.as_str(),
            "USER_EXPLICIT" | "SYSTEM_SDK" | "MODEL"
        );
        if !is_ag_step {
            return false;
        }
        if self.provider.is_none() {
            self.provider = Some("antigravity".to_string());
        }
        let timestamp_ms = timestamp_of(map).unwrap_or(0);
        if matches!(kind.as_str(), "USER_INPUT" | "REQUEST")
            || (matches!(source.as_str(), "USER_EXPLICIT" | "USER") && kind != "PLANNER_RESPONSE")
        {
            if let Some(text) = text_of(map.get("content")).or_else(|| text_of(map.get("text"))) {
                let clean = antigravity_user_preview(&text);
                if !clean.is_empty() {
                    self.note_preview(preview(&clean));
                }
                self.add_message_text(&text);
            }
            return true;
        }
        if kind == "SYSTEM_MESSAGE" || source == "SYSTEM_SDK" {
            if !self.explicit
                && let Some(text) = text_of(map.get("content")).or_else(|| text_of(map.get("text")))
            {
                self.ensure_segments();
                add_tokens(&mut self.segments[4], &text);
            }
            return true;
        }
        if kind == "GENERIC" {
            if let Some(last) = self.requests.last_mut()
                && last.duration_ms == 0
                && timestamp_ms > last.timestamp_ms
                && last.timestamp_ms > 0
            {
                let delta = u64::try_from(timestamp_ms - last.timestamp_ms).unwrap_or(0);
                if delta <= 120_000 {
                    last.duration_ms = delta;
                }
            }
            if !self.explicit
                && let Some(text) = text_of(map.get("content")).or_else(|| text_of(map.get("text")))
            {
                self.add_message_text(&text);
            }
            return true;
        }
        if kind == "PLANNER_RESPONSE" {
            if self.turn == 0 {
                self.turn = 1;
            }
            if self.model.is_none() {
                self.model = text_of(map.get("model"));
            }
            let tools = self.collect_antigravity_tool_calls(map.get("tool_calls"));
            let reply_text = text_of(map.get("content"))
                .or_else(|| text_of(map.get("response")))
                .or_else(|| text_of(map.get("text")));
            let thinking_text = text_of(map.get("thinking"));
            if !self.explicit {
                self.ensure_segments();
                if let Some(ref reply) = reply_text {
                    add_tokens(&mut self.segments[0], reply);
                }
                if let Some(ref thinking) = thinking_text {
                    add_tokens(&mut self.segments[0], thinking);
                }
            }
            let Some(raw) = raw_usage_from_object(map) else {
                return true;
            };
            // Antigravity reports uncached input_tokens separately from cache_read_tokens.
            let prompt = raw
                .input
                .saturating_add(raw.cache_read)
                .saturating_add(raw.cache_write);
            if prompt == 0 && raw.output == 0 && raw.reasoning == 0 {
                return true;
            }
            let final_tools = if tools.is_empty() && reply_text.is_some() {
                vec![DraftTool {
                    name: "回复".to_string(),
                    kind: "reply".to_string(),
                }]
            } else {
                tools
            };
            self.next_id += 1;
            let id = number_of(map.get("step_index"))
                .map(|step| format!("step-{step}"))
                .or_else(|| text_of(map.get("id")))
                .unwrap_or_else(|| format!("req-{}", self.next_id));
            let duration_ms = number_of(map.get("durationMs"))
                .or_else(|| number_of(map.get("duration_ms")))
                .unwrap_or(0);
            self.requests.push(DraftRequest {
                turn: self.turn,
                preview: String::new(),
                id,
                timestamp_ms,
                input_tokens: prompt,
                output_tokens: raw.output,
                reasoning_tokens: raw.reasoning,
                cache_read_tokens: raw.cache_read,
                cache_write_tokens: raw.cache_write,
                duration_ms,
                tools: final_tools,
            });
            return true;
        }
        false
    }

    fn collect_antigravity_tool_calls(&mut self, value: Option<&Value>) -> Vec<DraftTool> {
        let Some(items) = value.and_then(Value::as_array) else {
            return Vec::new();
        };
        let mut tools = Vec::new();
        for item in items {
            let Some(obj) = item.as_object() else {
                continue;
            };
            let Some(name) = text_of(obj.get("name")) else {
                continue;
            };
            let args_tokens = obj
                .get("args")
                .map(|args| (json_chars(args) / 4).max(1))
                .unwrap_or(1);
            let mut display_name = name.clone();
            if !self.explicit {
                self.ensure_segments();
                if name == "call_mcp_tool" {
                    let server = obj
                        .get("args")
                        .and_then(Value::as_object)
                        .and_then(|args| text_of(args.get("ServerName")))
                        .map(|s| s.trim_matches('"').to_string());
                    let tool_name = obj
                        .get("args")
                        .and_then(Value::as_object)
                        .and_then(|args| text_of(args.get("ToolName")))
                        .map(|s| s.trim_matches('"').to_string());
                    let label = match (server, tool_name) {
                        (Some(s), Some(t)) => format!("{s}/{t}"),
                        (Some(s), None) => s,
                        (None, Some(t)) => t,
                        (None, None) => name.clone(),
                    };
                    display_name.clone_from(&label);
                    add_item(&mut self.segments[3], label, args_tokens);
                    self.segments[3].tokens = self.segments[3].tokens.saturating_add(args_tokens);
                } else if let Some(rest) = name.strip_prefix("mcp_") {
                    let label = rest.replace('_', "/");
                    add_item(&mut self.segments[3], label, args_tokens);
                    self.segments[3].tokens = self.segments[3].tokens.saturating_add(args_tokens);
                } else if matches!(
                    name.as_str(),
                    "invoke_subagent" | "define_subagent" | "send_message" | "swarm"
                ) {
                    add_item(&mut self.segments[6], name.clone(), args_tokens);
                    self.segments[6].tokens = self.segments[6].tokens.saturating_add(args_tokens);
                } else {
                    let path_arg = obj
                        .get("args")
                        .and_then(Value::as_object)
                        .and_then(|args| text_of(args.get("Path")).or_else(|| text_of(args.get("path"))))
                        .map(|s| s.trim_matches('"').to_string());
                    if let Some(ref p) = path_arg
                        && p.ends_with("SKILL.md")
                    {
                        let skill_name = p
                            .rsplit('/')
                            .nth(1)
                            .filter(|s| !s.is_empty())
                            .unwrap_or("skill")
                            .to_string();
                        add_item(&mut self.segments[5], skill_name, args_tokens);
                        self.segments[5].tokens =
                            self.segments[5].tokens.saturating_add(args_tokens);
                    } else if let Some(ref p) = path_arg
                        && let Some(mem) = memory_name(p)
                    {
                        add_item(&mut self.segments[1], mem, args_tokens);
                        self.segments[1].tokens =
                            self.segments[1].tokens.saturating_add(args_tokens);
                    } else {
                        add_item(&mut self.segments[2], name.clone(), args_tokens);
                        self.segments[2].tokens =
                            self.segments[2].tokens.saturating_add(args_tokens);
                    }
                }
            }
            tools.push(DraftTool {
                kind: tool_kind(&display_name),
                name: display_name,
            });
        }
        tools
    }

    fn absorb_codex_record(&mut self, map: &Map<String, Value>) -> bool {
        let kind = text_of(map.get("type")).unwrap_or_default();
        let Some(payload) = map.get("payload").and_then(Value::as_object) else {
            return false;
        };
        match kind.as_str() {
            "turn_context" => {
                if self.model.is_none() {
                    self.model = text_of(payload.get("model"))
                        .or_else(|| text_of(payload.get("model_name")));
                }
                true
            }
            "event_msg" => {
                let event_type = text_of(payload.get("type")).unwrap_or_default();
                if event_type == "user_message" {
                    if let Some(text) = text_of(payload.get("message")) {
                        self.note_preview(preview(&text));
                        self.add_message_text(&text);
                    }
                    return true;
                }
                if event_type != "token_count" {
                    return false;
                }
                let Some(info) = payload.get("info").and_then(Value::as_object) else {
                    return true;
                };
                if self.window.is_none() {
                    self.window = number_of(info.get("model_context_window"));
                }
                if self.model.is_none() {
                    self.model = text_of(payload.get("model"))
                        .or_else(|| text_of(info.get("model")))
                        .or_else(|| text_of(info.get("model_name")));
                }
                let total_snap = info
                    .get("total_token_usage")
                    .and_then(Value::as_object)
                    .and_then(raw_usage_from_object)
                    .map(|u| (u.input, u.output, u.reasoning, u.cache_read));
                if let Some(snap) = total_snap {
                    if self.last_codex_total == Some(snap) {
                        return true;
                    }
                    self.last_codex_total = Some(snap);
                }
                let usage = info
                    .get("last_token_usage")
                    .and_then(Value::as_object)
                    .and_then(raw_usage_from_object)
                    .or_else(|| {
                        info.get("total_token_usage")
                            .and_then(Value::as_object)
                            .and_then(raw_usage_from_object)
                    });
                let Some(raw) = usage else {
                    return true;
                };
                if raw.input == 0 && raw.output == 0 && raw.reasoning == 0 && raw.cache_read == 0 {
                    return true;
                }
                if self.turn == 0 {
                    self.turn = 1;
                }
                self.next_id += 1;
                let id = text_of(map.get("id"))
                    .or_else(|| text_of(payload.get("id")))
                    .unwrap_or_else(|| format!("req-{}", self.next_id));
                let timestamp_ms = timestamp_of(map).unwrap_or(0);
                self.requests.push(DraftRequest {
                    turn: self.turn,
                    preview: String::new(),
                    id,
                    timestamp_ms,
                    input_tokens: prompt_tokens(&raw),
                    output_tokens: raw.output,
                    reasoning_tokens: raw.reasoning,
                    cache_read_tokens: raw.cache_read,
                    cache_write_tokens: raw.cache_write,
                    duration_ms: number_of(payload.get("durationMs"))
                        .or_else(|| number_of(payload.get("duration_ms")))
                        .unwrap_or(0),
                    tools: Vec::new(),
                });
                true
            }
            _ => false,
        }
    }

    fn absorb_declared(&mut self, map: &Map<String, Value>) -> bool {
        let kind = text_of(map.get("kind")).unwrap_or_default();
        match kind.as_str() {
            "inspector-meta" => {
                self.model = self
                    .model
                    .clone()
                    .or_else(|| text_of(map.get("modelLabel")));
                self.window = self
                    .window
                    .or_else(|| number_of(map.get("contextWindowTokens")));
                self.provider = self
                    .provider
                    .clone()
                    .or_else(|| text_of(map.get("provider")));
                true
            }
            "context-segment" => {
                self.ensure_segments();
                let key = text_of(map.get("key")).unwrap_or_default();
                if let Some(index) = segment_index(&key) {
                    self.segments[index].tokens = self.segments[index]
                        .tokens
                        .saturating_add(number_of(map.get("tokens")).unwrap_or(0));
                    self.explicit = true;
                }
                true
            }
            "context-item" => {
                self.ensure_segments();
                let key = text_of(map.get("segment")).unwrap_or_default();
                let name = text_of(map.get("name")).unwrap_or_default();
                if let Some(index) = segment_index(&key)
                    && !name.is_empty()
                {
                    let tokens = number_of(map.get("tokens")).unwrap_or(0);
                    add_item(&mut self.segments[index], name, tokens);
                    self.segments[index].tokens = self.segments[index].tokens.saturating_add(tokens);
                    self.explicit = true;
                }
                true
            }
            _ => false,
        }
    }

    fn collect_categories(&mut self, map: &Map<String, Value>) {
        if self.explicit {
            return;
        }
        self.ensure_segments();
        if let Some(text) = text_of(map.get("system"))
            .or_else(|| text_of(map.get("systemPrompt")))
            .or_else(|| text_of(map.get("system_prompt")))
        {
            add_tokens(&mut self.segments[4], &text);
        }
        if let Some(items) = map.get("skills").and_then(Value::as_array) {
            for item in items {
                if let Some(name) = named(item) {
                    let tokens = item_tokens(item, &name);
                    add_item(&mut self.segments[5], name, tokens);
                    self.segments[5].tokens = self.segments[5].tokens.saturating_add(tokens);
                }
            }
        }
        if let Some(items) = map.get("subagents").and_then(Value::as_array) {
            for item in items {
                if let Some(name) = named(item) {
                    let tokens = item_tokens(item, &name);
                    add_item(&mut self.segments[6], name, tokens);
                    self.segments[6].tokens = self.segments[6].tokens.saturating_add(tokens);
                }
            }
        }
        if let Some(tools) = map.get("tools").and_then(Value::as_array) {
            for tool in tools {
                if tool_definition(tool) {
                    let name = named(tool).unwrap_or_else(|| "tool".to_string());
                    let tokens = item_tokens(tool, &name);
                    let mcp = tool.as_object().and_then(|obj| {
                        text_of(obj.get("server")).or_else(|| text_of(obj.get("mcp")))
                    });
                    let index = if mcp.is_some() { 3 } else { 2 };
                    let label = mcp.map(|server| format!("{server}/{name}")).unwrap_or(name);
                    add_item(&mut self.segments[index], label, tokens);
                    self.segments[index].tokens =
                        self.segments[index].tokens.saturating_add(tokens);
                }
            }
        }
        if let Some(servers) = map.get("mcpServers").and_then(Value::as_object) {
            for (server, body) in servers {
                let tokens = json_chars(body) / 4;
                add_item(&mut self.segments[3], server.clone(), tokens.max(1));
                self.segments[3].tokens = self.segments[3].tokens.saturating_add(tokens.max(1));
            }
        }
    }

    fn note_user(&mut self, map: &Map<String, Value>) -> bool {
        let kind = role_of(map);
        if kind != "user" {
            return false;
        }
        let text = message_text(map);
        if text.is_empty() {
            return true;
        }
        self.note_preview(preview(&text));
        self.add_message_text(&text);
        true
    }

    fn note_request(&mut self, map: &Map<String, Value>) -> bool {
        let Some(raw) = usage_of(map) else {
            return false;
        };
        if self.turn == 0 {
            self.turn = 1;
        }
        if self.model.is_none() {
            self.model = text_of(map.get("model")).or_else(|| {
                map.get("message")
                    .and_then(|message| text_of(message.get("model")))
            });
        }
        let prompt = prompt_tokens(&raw);
        let dedup_key = request_dedup_key(map);
        let preview = text_of(map.get("userPreview")).unwrap_or_default();
        if !preview.is_empty() {
            self.previews.entry(self.turn).or_insert(preview);
        }
        let timestamp_ms = timestamp_of(map).unwrap_or(0);
        let duration_ms = number_of(map.get("durationMs"))
            .or_else(|| number_of(map.get("duration_ms")))
            .unwrap_or(0);
        let tools = tools_of(map);
        if !self.explicit {
            self.ensure_segments();
            let reply = message_text(map);
            if !reply.is_empty() {
                add_tokens(&mut self.segments[0], &reply);
            }
        }
        if let Some(ref key) = dedup_key
            && let Some(&existing_index) = self.dedup_index.get(key)
            && let Some(existing) = self.requests.get_mut(existing_index)
        {
            if timestamp_ms > 0 {
                existing.timestamp_ms = timestamp_ms;
            }
            existing.input_tokens = prompt;
            existing.output_tokens = raw.output;
            existing.reasoning_tokens = raw.reasoning;
            existing.cache_read_tokens = raw.cache_read;
            existing.cache_write_tokens = raw.cache_write;
            if duration_ms > 0 {
                existing.duration_ms = duration_ms;
            }
            if !tools.is_empty() {
                existing.tools = tools;
            }
            return true;
        }
        self.next_id += 1;
        let id = dedup_key
            .clone()
            .or_else(|| text_of(map.get("id")))
            .unwrap_or_else(|| format!("req-{}", self.next_id));
        let index = self.requests.len();
        self.requests.push(DraftRequest {
            turn: self.turn,
            preview: String::new(),
            id,
            timestamp_ms,
            input_tokens: prompt,
            output_tokens: raw.output,
            reasoning_tokens: raw.reasoning,
            cache_read_tokens: raw.cache_read,
            cache_write_tokens: raw.cache_write,
            duration_ms,
            tools,
        });
        if let Some(key) = dedup_key {
            self.dedup_index.insert(key, index);
        }
        true
    }

    fn note_preview(&mut self, preview: String) {
        if self.turn_has_requests(self.turn) {
            self.turn += 1;
        } else if self.turn == 0 {
            self.turn = 1;
        }
        self.previews.insert(self.turn, preview);
    }

    fn turn_has_requests(&self, turn: u32) -> bool {
        self.requests.iter().any(|request| request.turn == turn)
    }

    fn add_message_text(&mut self, text: &str) {
        if self.explicit {
            return;
        }
        self.ensure_segments();
        if let Some(name) = memory_name(text) {
            let tokens = estimate_tokens(text);
            add_item(&mut self.segments[1], name, tokens);
            self.segments[1].tokens = self.segments[1].tokens.saturating_add(tokens);
            return;
        }
        add_tokens(&mut self.segments[0], text);
    }

    fn ensure_segments(&mut self) {
        if self.segments.is_empty() {
            self.segments = empty_segments();
        }
    }
}

struct RawUsage {
    input: u64,
    output: u64,
    reasoning: u64,
    cache_read: u64,
    cache_write: u64,
}

fn empty_segments() -> Vec<SegmentDraft> {
    (0..7)
        .map(|_| SegmentDraft {
            tokens: 0,
            items: BTreeMap::new(),
        })
        .collect()
}

fn segment_index(key: &str) -> Option<usize> {
    SEGMENT_KEYS.iter().position(|item| *item == key)
}

fn consumed_key(key: &str) -> bool {
    matches!(
        key,
        "system"
            | "systemPrompt"
            | "system_prompt"
            | "skills"
            | "subagents"
            | "tools"
            | "mcpServers"
            | "kind"
    )
}

fn add_tokens(segment: &mut SegmentDraft, text: &str) {
    segment.tokens = segment.tokens.saturating_add(estimate_tokens(text));
}

fn add_item(segment: &mut SegmentDraft, name: String, tokens: u64) {
    let entry = segment.items.entry(name).or_insert(0);
    *entry = entry.saturating_add(tokens);
}

fn estimate_tokens(text: &str) -> u64 {
    let chars = text.chars().count() as u64;
    chars.saturating_add(3) / 4
}

fn item_tokens(value: &Value, name: &str) -> u64 {
    value
        .as_object()
        .and_then(|obj| number_of(obj.get("tokens")))
        .unwrap_or_else(|| estimate_tokens(name).max(1))
}

fn named(value: &Value) -> Option<String> {
    text_of(Some(value))
        .or_else(|| value.as_object().and_then(|obj| text_of(obj.get("name"))))
        .filter(|name| !name.is_empty())
}

fn tool_definition(value: &Value) -> bool {
    let Some(obj) = value.as_object() else {
        return false;
    };
    let kind = text_of(obj.get("type")).unwrap_or_default();
    if kind == "tool_use" || kind == "tool_call" || kind == "tool_result" {
        return false;
    }
    text_of(obj.get("name")).is_some()
        && (obj.contains_key("description")
            || obj.contains_key("input_schema")
            || obj.contains_key("parameters")
            || obj.contains_key("server"))
}

fn role_of(map: &Map<String, Value>) -> String {
    text_of(map.get("role"))
        .or_else(|| text_of(map.get("type")))
        .or_else(|| text_of(map.get("kind")))
        .or_else(|| {
            map.get("message")
                .and_then(|message| text_of(message.get("role")))
        })
        .unwrap_or_default()
}

fn message_text(map: &Map<String, Value>) -> String {
    text_of(map.get("text"))
        .or_else(|| text_of(map.get("content")))
        .or_else(|| content_text(map.get("content")))
        .or_else(|| {
            map.get("message").and_then(|message| {
                text_of(message.get("content")).or_else(|| content_text(message.get("content")))
            })
        })
        .unwrap_or_default()
}

fn content_text(value: Option<&Value>) -> Option<String> {
    let value = value?;
    if let Some(text) = text_of(Some(value)) {
        return Some(text);
    }
    let items = value.as_array()?;
    let mut parts = Vec::new();
    for item in items {
        if let Some(text) = text_of(Some(item)) {
            parts.push(text);
            continue;
        }
        let Some(obj) = item.as_object() else {
            continue;
        };
        let kind = text_of(obj.get("type")).unwrap_or_default();
        if kind == "tool_use" || kind == "tool_call" || kind == "tool_result" {
            continue;
        }
        if let Some(text) = text_of(obj.get("text")).or_else(|| text_of(obj.get("content"))) {
            parts.push(text);
        }
    }
    if parts.is_empty() {
        None
    } else {
        Some(parts.join("\n"))
    }
}

fn request_dedup_key(map: &Map<String, Value>) -> Option<String> {
    text_of(map.get("requestId"))
        .or_else(|| text_of(map.get("request_id")))
        .or_else(|| {
            map.get("message")
                .and_then(|message| text_of(message.get("id")))
        })
        .or_else(|| text_of(map.get("id")))
}

fn raw_usage_from_object(source: &Map<String, Value>) -> Option<RawUsage> {
    let input = first_number(source, &["inputTokens", "input_tokens"]);
    let output = first_number(source, &["outputTokens", "output_tokens"]);
    let reasoning = first_number(
        source,
        &[
            "reasoningTokens",
            "reasoning_tokens",
            "reasoningOutputTokens",
            "reasoning_output_tokens",
        ],
    );
    let cache_read = first_number(
        source,
        &[
            "cacheReadTokens",
            "cache_read_tokens",
            "cache_read_input_tokens",
            "cached_input_tokens",
        ],
    );
    let cache_write = first_number(
        source,
        &[
            "cacheWriteTokens",
            "cache_write_tokens",
            "cache_creation_input_tokens",
        ],
    );
    let present = input.is_some()
        || output.is_some()
        || reasoning.is_some()
        || cache_read.is_some()
        || cache_write.is_some();
    if !present {
        return None;
    }
    Some(RawUsage {
        input: input.unwrap_or(0),
        output: output.unwrap_or(0),
        reasoning: reasoning.unwrap_or(0),
        cache_read: cache_read.unwrap_or(0),
        cache_write: cache_write.unwrap_or(0),
    })
}

fn usage_of(map: &Map<String, Value>) -> Option<RawUsage> {
    let nested = map.get("usage").and_then(Value::as_object).or_else(|| {
        map.get("message")
            .and_then(|message| message.get("usage"))
            .and_then(Value::as_object)
    });
    let source = nested.unwrap_or(map);
    let raw = raw_usage_from_object(source)?;
    let kind = role_of(map);
    if kind == "user"
        || kind == "context-segment"
        || kind == "context-item"
        || kind == "inspector-meta"
    {
        return None;
    }
    Some(raw)
}

fn prompt_tokens(raw: &RawUsage) -> u64 {
    let cache = raw.cache_read.saturating_add(raw.cache_write);
    if cache > 0 && raw.input >= cache {
        raw.input
    } else {
        raw.input.saturating_add(cache)
    }
}

fn tools_of(map: &Map<String, Value>) -> Vec<DraftTool> {
    let mut tools = Vec::new();
    collect_tools(map.get("content"), &mut tools);
    if let Some(message) = map.get("message") {
        collect_tools(message.get("content"), &mut tools);
        collect_tools(message.get("tool_calls"), &mut tools);
    }
    collect_tools(map.get("tool_calls"), &mut tools);
    if tools.is_empty()
        && let Some(items) = map.get("tools").and_then(Value::as_array)
    {
        for item in items {
            if tool_definition(item) {
                continue;
            }
            if let Some(name) = named(item) {
                let kind = item
                    .as_object()
                    .and_then(|obj| text_of(obj.get("kind")))
                    .unwrap_or_else(|| tool_kind(&name));
                tools.push(DraftTool { name, kind });
            }
        }
    }
    tools
}

fn collect_tools(value: Option<&Value>, tools: &mut Vec<DraftTool>) {
    let Some(items) = value.and_then(Value::as_array) else {
        return;
    };
    for item in items {
        let Some(obj) = item.as_object() else {
            continue;
        };
        let kind_name = text_of(obj.get("type")).unwrap_or_default();
        if kind_name != "tool_use" && kind_name != "tool_call" && !obj.contains_key("name") {
            continue;
        }
        if tool_definition(item) {
            continue;
        }
        let Some(name) = named(item).or_else(|| {
            obj.get("function")
                .and_then(|function| text_of(function.get("name")))
        }) else {
            continue;
        };
        if kind_name != "tool_use" && kind_name != "tool_call" && !obj.contains_key("function") {
            continue;
        }
        tools.push(DraftTool {
            kind: tool_kind(&name),
            name,
        });
    }
}

fn tool_kind(name: &str) -> String {
    let lower = name.to_ascii_lowercase();
    if lower.contains("search") || lower.contains("grep") || lower.contains("find") {
        "search".to_string()
    } else if lower.contains("shell")
        || lower.contains("terminal")
        || lower.contains("bash")
        || lower.starts_with("run")
    {
        "terminal".to_string()
    } else if lower.contains("reply") || name == "回复" {
        "reply".to_string()
    } else {
        "tool".to_string()
    }
}

fn timestamp_of(map: &Map<String, Value>) -> Option<i64> {
    number_i64(map.get("timestampMs"))
        .or_else(|| number_i64(map.get("timestamp_ms")))
        .or_else(|| parse_time(map.get("timestamp")))
        .or_else(|| parse_time(map.get("created_at")))
        .or_else(|| parse_time(map.get("createdAt")))
        .or_else(|| {
            map.get("message")
                .and_then(|message| parse_time(message.get("timestamp")))
        })
}

fn antigravity_user_preview(text: &str) -> String {
    let inner = if let Some(start) = text.find("<USER_REQUEST>") {
        let rest = &text[start + "<USER_REQUEST>".len()..];
        if let Some(end) = rest.find("</USER_REQUEST>") {
            &rest[..end]
        } else {
            rest
        }
    } else {
        text
    };
    let trimmed = inner.trim();
    if let Some(idx) = trimmed.find("=== TASK ===") {
        let task_body = trimmed[idx + "=== TASK ===".len()..].trim();
        if !task_body.is_empty() {
            return task_body.to_string();
        }
    }
    trimmed.to_string()
}

fn parse_time(value: Option<&Value>) -> Option<i64> {
    let value = value?;
    if let Some(number) = number_i64(Some(value)) {
        return Some(if number < 10_000_000_000 {
            number * 1000
        } else {
            number
        });
    }
    let text = text_of(Some(value))?;
    let parsed = chrono::DateTime::parse_from_rfc3339(&text).ok()?;
    Some(parsed.timestamp_millis())
}

fn first_number(map: &Map<String, Value>, keys: &[&str]) -> Option<u64> {
    keys.iter().find_map(|key| number_of(map.get(*key)))
}

fn number_of(value: Option<&Value>) -> Option<u64> {
    let value = value?;
    value
        .as_u64()
        .or_else(|| {
            value
                .as_i64()
                .filter(|item| *item >= 0)
                .map(|item| item as u64)
        })
        .or_else(|| {
            value.as_f64().and_then(|item| {
                if item.is_finite() && item >= 0.0 {
                    Some(item as u64)
                } else {
                    None
                }
            })
        })
}

fn number_i64(value: Option<&Value>) -> Option<i64> {
    let value = value?;
    value
        .as_i64()
        .or_else(|| value.as_u64().and_then(|item| i64::try_from(item).ok()))
        .or_else(|| {
            value.as_f64().and_then(|item| {
                if item.is_finite() {
                    Some(item as i64)
                } else {
                    None
                }
            })
        })
}

fn text_of(value: Option<&Value>) -> Option<String> {
    value?
        .as_str()
        .map(str::trim)
        .filter(|text| !text.is_empty())
        .map(str::to_string)
}

fn memory_name(text: &str) -> Option<String> {
    MEMORY_NAMES
        .iter()
        .find(|name| text.contains(*name))
        .map(|name| (*name).to_string())
}

fn preview(text: &str) -> String {
    let flat = text.split_whitespace().collect::<Vec<_>>().join(" ");
    let chars = flat.chars().take(MAX_PREVIEW_CHARS).collect::<String>();
    if flat.chars().count() > MAX_PREVIEW_CHARS {
        format!("{chars}…")
    } else {
        chars
    }
}

fn json_chars(value: &Value) -> u64 {
    value.to_string().chars().count() as u64
}
