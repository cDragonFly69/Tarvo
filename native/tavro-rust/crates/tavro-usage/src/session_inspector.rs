//! Session context breakdown and per-request inspector.
//! Parsing, estimates, cache-hit rates, and turn grouping stay in this crate.

use crate::session_inspector_walk::{
    DraftRequest, SEGMENT_KEYS, SegmentDraft, WalkedTranscript, walk_transcript,
};
use serde::{Deserialize, Serialize};
use std::{
    collections::BTreeMap,
    env, fs,
    path::{Path, PathBuf},
};

const MAX_TRANSCRIPT_BYTES: u64 = 8 * 1024 * 1024;
const MAX_WALK_ENTRIES: u32 = 300;
const MAX_WALK_DEPTH: u32 = 4;

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionInspectorRequest {
    #[serde(default)]
    pub provider: String,
    #[serde(default)]
    pub session_id: Option<String>,
    #[serde(default)]
    pub workspace_path: Option<String>,
    #[serde(default)]
    pub transcript_path: Option<String>,
    #[serde(default)]
    pub model_label: Option<String>,
    #[serde(default)]
    pub context_window_tokens: Option<u64>,
    #[serde(default)]
    pub time_zone_offset_minutes: Option<i32>,
    #[serde(default)]
    pub live_used_tokens: Option<u64>,
    #[serde(default)]
    pub live_cache_read_tokens: Option<u64>,
    #[serde(default)]
    pub live_cache_hit_percent: Option<u32>,
    #[serde(default)]
    pub live_output_tokens: Option<u64>,
    #[serde(default)]
    pub live_duration_ms: Option<u64>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ContextSegmentItem {
    pub name: String,
    pub tokens: u64,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ContextSegment {
    pub key: String,
    pub label: String,
    pub tokens: u64,
    pub percent: f64,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub items: Vec<ContextSegmentItem>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ContextBreakdown {
    pub model_label: String,
    pub context_window_tokens: u64,
    pub used_tokens: u64,
    pub used_percent: u32,
    pub segments: Vec<ContextSegment>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct TokenRollup {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub request_count: Option<u32>,
    pub input_tokens: u64,
    pub output_tokens: u64,
    pub reasoning_tokens: u64,
    pub cache_read_tokens: u64,
    pub cache_hit_percent: u32,
    pub total_tokens: u64,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct RequestTool {
    pub name: String,
    pub kind: String,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct RequestDetail {
    pub tools: Vec<RequestTool>,
    pub cache_read_tokens: u64,
    pub cache_write_tokens: u64,
    pub input_tokens: u64,
    pub output_tokens: u64,
    pub reasoning_tokens: u64,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct SessionRequestEntry {
    pub id: String,
    pub timestamp_ms: i64,
    pub time_label: String,
    pub tools: Vec<RequestTool>,
    pub input_tokens: u64,
    pub output_tokens: u64,
    pub reasoning_tokens: u64,
    pub cache_hit_percent: u32,
    pub duration_ms: u64,
    pub detail: RequestDetail,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct SessionTurn {
    pub turn_index: u32,
    pub user_preview: String,
    pub request_count: u32,
    pub duration_ms: u64,
    pub requests: Vec<SessionRequestEntry>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct SessionInspectorReport {
    pub provider_label: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub notice: Option<String>,
    pub context_breakdown: ContextBreakdown,
    pub session_totals: TokenRollup,
    pub last_request: TokenRollup,
    pub turns: Vec<SessionTurn>,
}

pub fn inspect_session(request: SessionInspectorRequest) -> SessionInspectorReport {
    let offset = request.time_zone_offset_minutes.unwrap_or(0);
    match load_transcript(&request) {
        Ok(bytes) => build_report(&request, &walk_transcript(&bytes), offset, None),
        Err(notice) => build_report(&request, &walk_transcript(&[]), offset, Some(notice)),
    }
}

fn build_report(
    request: &SessionInspectorRequest,
    walked: &WalkedTranscript,
    offset_minutes: i32,
    notice: Option<&str>,
) -> SessionInspectorReport {
    let mut drafts = walked.segments.clone();
    let walked_last_prompt = last_prompt(&walked.requests);
    let live_used = request.live_used_tokens.unwrap_or(0);
    let target_used = if walked_last_prompt > 0 {
        walked_last_prompt
    } else {
        live_used
    };
    if !walked.explicit_segments {
        if let Some(workspace) = nonempty(request.workspace_path.as_deref()) {
            add_workspace_memory_files(&mut drafts, Path::new(workspace));
        }
        if target_used > 0 {
            if segment_sum(&drafts) == 0 && !drafts.is_empty() {
                drafts[0].tokens = target_used;
            } else {
                scale_segments(&mut drafts, target_used);
            }
        }
    }
    let model = request
        .model_label
        .clone()
        .filter(|label| !label.trim().is_empty())
        .or_else(|| walked.model.clone())
        .unwrap_or_else(|| provider_label(provider_name(request, walked)).to_string());
    let window = request
        .context_window_tokens
        .filter(|value| *value > 0)
        .or(walked.window)
        .filter(|value| *value > 0)
        .unwrap_or_else(|| default_window(&model));
    let used = segment_sum(&drafts);
    let segments = drafts
        .iter()
        .enumerate()
        .map(|(index, draft)| segment_row(index, draft, window))
        .collect();
    let turns = group_turns(&walked.requests, offset_minutes);
    let (session_totals, last_request) = if !walked.requests.is_empty() {
        (
            rollup_requests(&walked.requests, true),
            walked
                .requests
                .last()
                .map(|entry| rollup_one(entry, false))
                .unwrap_or_else(|| empty_rollup(false)),
        )
    } else if live_used > 0 {
        (
            live_rollup(request, live_used, true),
            live_rollup(request, live_used, false),
        )
    } else {
        (empty_rollup(true), empty_rollup(false))
    };
    let effective_notice = match notice {
        Some("forbidden") => Some("forbidden".to_string()),
        Some(_) if live_used > 0 => None,
        Some(value) => Some(value.to_string()),
        None => None,
    };
    SessionInspectorReport {
        provider_label: provider_label(provider_name(request, walked)).to_string(),
        notice: effective_notice,
        context_breakdown: ContextBreakdown {
            model_label: model,
            context_window_tokens: window,
            used_tokens: used,
            used_percent: share_percent(used, window),
            segments,
        },
        session_totals,
        last_request,
        turns,
    }
}

fn live_rollup(request: &SessionInspectorRequest, live_used: u64, with_count: bool) -> TokenRollup {
    let output = request.live_output_tokens.unwrap_or(0);
    let cache_read = request.live_cache_read_tokens.unwrap_or(0);
    let cache_hit = request
        .live_cache_hit_percent
        .unwrap_or_else(|| hit_percent(cache_read, live_used))
        .min(100);
    TokenRollup {
        request_count: with_count.then_some(1),
        input_tokens: live_used,
        output_tokens: output,
        reasoning_tokens: 0,
        cache_read_tokens: cache_read,
        cache_hit_percent: cache_hit,
        total_tokens: live_used.saturating_add(output),
    }
}

const MAX_WORKSPACE_MEMORY_BYTES: u64 = 256 * 1024;
const WORKSPACE_MEMORY_FILES: [&str; 4] = ["MEMORY.md", "AGENTS.md", "CLAUDE.md", "SOUL.md"];

fn add_workspace_memory_files(drafts: &mut [SegmentDraft], workspace: &Path) {
    if drafts.len() != 7 || !workspace.is_absolute() {
        return;
    }
    let Ok(canon_root) = workspace.canonicalize() else {
        return;
    };
    for name in WORKSPACE_MEMORY_FILES {
        if drafts[1].items.contains_key(name) {
            continue;
        }
        let candidate = canon_root.join(name);
        let Ok(canon) = candidate.canonicalize() else {
            continue;
        };
        if !canon.starts_with(&canon_root) {
            continue;
        }
        let Ok(meta) = fs::metadata(&canon) else {
            continue;
        };
        if !meta.is_file() || meta.len() == 0 || meta.len() > MAX_WORKSPACE_MEMORY_BYTES {
            continue;
        }
        let tokens = meta.len().saturating_add(3) / 4;
        if tokens > 0 {
            drafts[1].items.insert(name.to_string(), tokens);
            drafts[1].tokens = drafts[1].tokens.saturating_add(tokens);
        }
    }
}

fn provider_name<'a>(
    request: &'a SessionInspectorRequest,
    walked: &'a WalkedTranscript,
) -> &'a str {
    if let Some(provider) = walked.provider.as_deref().filter(|value| !value.is_empty()) {
        return provider;
    }
    request.provider.as_str()
}

fn segment_row(index: usize, draft: &SegmentDraft, window: u64) -> ContextSegment {
    let mut items: Vec<ContextSegmentItem> = draft
        .items
        .iter()
        .map(|(name, tokens)| ContextSegmentItem {
            name: name.clone(),
            tokens: *tokens,
        })
        .collect();
    items.sort_by(|left, right| {
        right
            .tokens
            .cmp(&left.tokens)
            .then(left.name.cmp(&right.name))
    });
    ContextSegment {
        key: SEGMENT_KEYS[index].to_string(),
        label: segment_label(SEGMENT_KEYS[index]).to_string(),
        tokens: draft.tokens,
        percent: share_precise(draft.tokens, window),
        items,
    }
}

fn segment_label(key: &str) -> &'static str {
    match key {
        "messages" => "Messages",
        "memory_files" => "Memory files",
        "system_tools" => "System tools",
        "mcp_tools" => "MCP tools",
        "system_prompt" => "System prompt",
        "skills" => "Skills",
        "subagents" => "Subagents",
        _ => "Other",
    }
}

fn group_turns(requests: &[DraftRequest], offset_minutes: i32) -> Vec<SessionTurn> {
    let mut turns: Vec<SessionTurn> = Vec::new();
    for request in requests {
        if turns
            .last()
            .is_none_or(|turn| turn.turn_index != request.turn)
        {
            turns.push(SessionTurn {
                turn_index: request.turn.max(1),
                user_preview: request.preview.clone(),
                request_count: 0,
                duration_ms: 0,
                requests: Vec::new(),
            });
        }
        let turn = turns.last_mut().expect("turn pushed");
        if turn.user_preview.is_empty() {
            turn.user_preview.clone_from(&request.preview);
        }
        turn.requests.push(entry_from(request, offset_minutes));
        turn.request_count = u32::try_from(turn.requests.len()).unwrap_or(u32::MAX);
    }
    for turn in &mut turns {
        turn.duration_ms = turn_duration(&turn.requests);
    }
    turns
}

fn entry_from(request: &DraftRequest, offset_minutes: i32) -> SessionRequestEntry {
    let tools = request
        .tools
        .iter()
        .map(|tool| RequestTool {
            name: tool.name.clone(),
            kind: tool.kind.clone(),
        })
        .collect::<Vec<_>>();
    SessionRequestEntry {
        id: request.id.clone(),
        timestamp_ms: request.timestamp_ms,
        time_label: time_label(request.timestamp_ms, offset_minutes),
        input_tokens: request.input_tokens,
        output_tokens: request.output_tokens,
        reasoning_tokens: request.reasoning_tokens,
        cache_hit_percent: hit_percent(request.cache_read_tokens, request.input_tokens),
        duration_ms: request.duration_ms,
        detail: RequestDetail {
            tools: tools.clone(),
            cache_read_tokens: request.cache_read_tokens,
            cache_write_tokens: request.cache_write_tokens,
            input_tokens: request.input_tokens,
            output_tokens: request.output_tokens,
            reasoning_tokens: request.reasoning_tokens,
        },
        tools,
    }
}

fn turn_duration(requests: &[SessionRequestEntry]) -> u64 {
    let summed = requests.iter().fold(0u64, |total, request| {
        total.saturating_add(request.duration_ms)
    });
    let Some(first) = requests.first() else {
        return summed;
    };
    let Some(last) = requests.last() else {
        return summed;
    };
    if last.timestamp_ms >= first.timestamp_ms {
        let span = u64::try_from(last.timestamp_ms - first.timestamp_ms).unwrap_or(0);
        summed.max(span.saturating_add(last.duration_ms))
    } else {
        summed
    }
}

fn rollup_requests(requests: &[DraftRequest], with_count: bool) -> TokenRollup {
    let mut input = 0u64;
    let mut output = 0u64;
    let mut reasoning = 0u64;
    let mut cache = 0u64;
    for request in requests {
        input = input.saturating_add(request.input_tokens);
        output = output.saturating_add(request.output_tokens);
        reasoning = reasoning.saturating_add(request.reasoning_tokens);
        cache = cache.saturating_add(request.cache_read_tokens);
    }
    TokenRollup {
        request_count: with_count.then_some(u32::try_from(requests.len()).unwrap_or(u32::MAX)),
        input_tokens: input,
        output_tokens: output,
        reasoning_tokens: reasoning,
        cache_read_tokens: cache,
        cache_hit_percent: hit_percent(cache, input),
        total_tokens: input.saturating_add(output).saturating_add(reasoning),
    }
}

fn rollup_one(request: &DraftRequest, with_count: bool) -> TokenRollup {
    TokenRollup {
        request_count: with_count.then_some(1),
        input_tokens: request.input_tokens,
        output_tokens: request.output_tokens,
        reasoning_tokens: request.reasoning_tokens,
        cache_read_tokens: request.cache_read_tokens,
        cache_hit_percent: hit_percent(request.cache_read_tokens, request.input_tokens),
        total_tokens: request
            .input_tokens
            .saturating_add(request.output_tokens)
            .saturating_add(request.reasoning_tokens),
    }
}

fn empty_rollup(with_count: bool) -> TokenRollup {
    TokenRollup {
        request_count: with_count.then_some(0),
        input_tokens: 0,
        output_tokens: 0,
        reasoning_tokens: 0,
        cache_read_tokens: 0,
        cache_hit_percent: 0,
        total_tokens: 0,
    }
}

fn last_prompt(requests: &[DraftRequest]) -> u64 {
    requests
        .last()
        .map(|request| request.input_tokens)
        .unwrap_or(0)
}

fn segment_sum(segments: &[SegmentDraft]) -> u64 {
    segments
        .iter()
        .fold(0u64, |total, segment| total.saturating_add(segment.tokens))
}

fn scale_segments(segments: &mut [SegmentDraft], target: u64) {
    let sum = segment_sum(segments);
    if sum == 0 || target == 0 || segments.len() != 7 {
        return;
    }
    let mut tokens: Vec<u64> = segments.iter().map(|segment| segment.tokens).collect();
    apportion(&mut tokens, target);
    for (segment, tokens) in segments.iter_mut().zip(tokens) {
        scale_items(&mut segment.items, segment.tokens, tokens);
        segment.tokens = tokens;
    }
}

fn scale_items(items: &mut BTreeMap<String, u64>, old_total: u64, new_total: u64) {
    if items.is_empty() || old_total == 0 {
        return;
    }
    let mut values: Vec<u64> = items.values().copied().collect();
    apportion(&mut values, new_total);
    for (value, tokens) in items.values_mut().zip(values) {
        *value = tokens;
    }
}

fn apportion(values: &mut [u64], target: u64) {
    let sum: u64 = values.iter().copied().sum();
    if sum == 0 {
        return;
    }
    let mut floors = Vec::with_capacity(values.len());
    let mut assigned = 0u64;
    for value in values.iter().copied() {
        let floor =
            u64::try_from((u128::from(value) * u128::from(target)) / u128::from(sum)).unwrap_or(0);
        assigned = assigned.saturating_add(floor);
        floors.push(floor);
    }
    let mut remainder = target.saturating_sub(assigned);
    let mut order: Vec<usize> = (0..values.len()).collect();
    order.sort_by(|left, right| {
        let left_rem = (u128::from(values[*left]) * u128::from(target)) % u128::from(sum);
        let right_rem = (u128::from(values[*right]) * u128::from(target)) % u128::from(sum);
        right_rem.cmp(&left_rem).then(left.cmp(right))
    });
    for index in order {
        if remainder == 0 {
            break;
        }
        floors[index] = floors[index].saturating_add(1);
        remainder -= 1;
    }
    values.copy_from_slice(&floors);
}

fn hit_percent(cache_read: u64, prompt: u64) -> u32 {
    share_percent(cache_read, prompt).min(100)
}

fn share_percent(part: u64, whole: u64) -> u32 {
    if whole == 0 {
        return 0;
    }
    let percent = u128::from(part).saturating_mul(100) / u128::from(whole);
    u32::try_from(percent).unwrap_or(100)
}

fn share_precise(part: u64, whole: u64) -> f64 {
    if whole == 0 {
        return 0.0;
    }
    let percent = (part as f64) * 100.0 / (whole as f64);
    (percent * 10.0).round() / 10.0
}

fn time_label(timestamp_ms: i64, offset_minutes: i32) -> String {
    if timestamp_ms <= 0 {
        return "--:--:--".to_string();
    }
    let adjusted = timestamp_ms.saturating_add(i64::from(offset_minutes).saturating_mul(60_000));
    chrono::DateTime::<chrono::Utc>::from_timestamp_millis(adjusted)
        .map(|time| time.format("%H:%M:%S").to_string())
        .unwrap_or_else(|| "--:--:--".to_string())
}

fn default_window(model: &str) -> u64 {
    let lower = model.to_ascii_lowercase();
    if lower.contains("gemini") {
        1_048_576
    } else if lower.contains("grok") {
        131_072
    } else if lower.contains("gpt") {
        128_000
    } else {
        200_000
    }
}

pub fn provider_label(provider: &str) -> &'static str {
    match provider.trim().to_ascii_lowercase().as_str() {
        "antigravity" | "agy" => "Antigravity",
        "claude" => "Claude",
        "codex" => "Codex",
        "grok" => "Grok",
        "dsh" | "deepseek" => "DeepSeek",
        _ => "",
    }
}

fn load_transcript(request: &SessionInspectorRequest) -> Result<Vec<u8>, &'static str> {
    let allowed = allowed_transcript_roots(request);
    if let Some(path) = nonempty(request.transcript_path.as_deref()) {
        return read_transcript(Path::new(path), &allowed);
    }
    if let Some(id) = safe_session_id(request.session_id.as_deref()) {
        for candidate in provider_session_candidates(request, id) {
            if candidate.is_file() {
                return read_transcript(&candidate, &allowed);
            }
        }
    }
    if let Some(workspace) = nonempty(request.workspace_path.as_deref()) {
        let root = Path::new(workspace);
        let workspace_allowed = vec![root.to_path_buf()];
        let marker = root.join(".tavro").join("session-inspector.jsonl");
        if marker.is_file() {
            return read_transcript(&marker, &workspace_allowed);
        }
        if let Some(id) = safe_session_id(request.session_id.as_deref())
            && let Some(found) = find_session_file(root, id)
        {
            return read_transcript(&found, &workspace_allowed);
        }
    }
    Ok(Vec::new())
}

fn provider_session_candidates(request: &SessionInspectorRequest, session_id: &str) -> Vec<PathBuf> {
    let mut candidates = Vec::new();
    let provider = request.provider.trim().to_ascii_lowercase();
    let home = env::var_os("HOME")
        .or_else(|| env::var_os("USERPROFILE"))
        .map(PathBuf::from);
    let mut tavro_dirs = Vec::new();
    if let Some(dir) = env::var_os("TAVRO_USER_DATA_DIR") {
        let path = PathBuf::from(dir);
        if path.is_absolute() {
            tavro_dirs.push(path);
        }
    }
    if let Some(ref home_dir) = home {
        for rel in [
            "Library/Application Support/Tavro",
            ".config/Tavro",
            ".local/share/Tavro",
        ] {
            tavro_dirs.push(home_dir.join(rel));
        }
    }
    for var in ["APPDATA", "LOCALAPPDATA"] {
        if let Some(base) = env::var_os(var) {
            tavro_dirs.push(PathBuf::from(base).join("Tavro"));
        }
    }

    let check_antigravity =
        provider.is_empty() || provider == "antigravity" || provider == "agy" || provider == "workspace";
    if check_antigravity {
        let mut brain_roots = Vec::new();
        if let Some(ref home_dir) = home {
            brain_roots.push(home_dir.join(".gemini/antigravity-cli/brain"));
            brain_roots.push(home_dir.join(".gemini/antigravity/brain"));
        }
        for tavro_dir in &tavro_dirs {
            brain_roots.push(tavro_dir.join("antigravity-agy-chat/brain"));
            brain_roots.push(tavro_dir.join("antigravity-agy-chat/antigravity-cli/brain"));
        }
        for brain in brain_roots {
            let logs = brain.join(session_id).join(".system_generated").join("logs");
            candidates.push(logs.join("transcript.jsonl"));
            candidates.push(logs.join("transcript_full.jsonl"));
        }
    }

    if let Some(ref home_dir) = home {
        let search_roots: &[&str] = match provider.as_str() {
            "claude" => &[".claude/projects"],
            "codex" => &[".codex/sessions"],
            "grok" => &[".grok"],
            "dsh" | "deepseek" => &[".dsh"],
            _ => &[],
        };
        for rel in search_roots {
            let root = home_dir.join(rel);
            if root.is_dir()
                && let Some(found) = find_session_file(&root, session_id)
            {
                candidates.push(found);
            }
        }
    }

    candidates
}

fn allowed_transcript_roots(request: &SessionInspectorRequest) -> Vec<PathBuf> {
    let mut roots = Vec::new();
    if let Some(home) = env::var_os("HOME").or_else(|| env::var_os("USERPROFILE")) {
        let home = PathBuf::from(home);
        for rel in [
            ".gemini",
            ".claude",
            ".codex",
            ".grok",
            ".dsh",
            ".tavro",
            ".config/Tavro",
            ".local/share/Tavro",
            "Library/Application Support/Tavro",
            "Library/Logs/Tavro",
        ] {
            roots.push(home.join(rel));
        }
    }
    for var in ["APPDATA", "LOCALAPPDATA"] {
        if let Some(base) = env::var_os(var) {
            roots.push(PathBuf::from(base).join("Tavro"));
        }
    }
    for var in ["TAVRO_USER_DATA_DIR", "TAVRO_LOGS_DIR"] {
        if let Some(dir) = env::var_os(var) {
            let path = PathBuf::from(dir);
            if path.is_absolute() {
                roots.push(path);
            }
        }
    }
    if let Some(workspace) = nonempty(request.workspace_path.as_deref()) {
        let path = PathBuf::from(workspace);
        if path.is_absolute() {
            roots.push(path);
        }
    }
    roots
}

fn nonempty(value: Option<&str>) -> Option<&str> {
    value.map(str::trim).filter(|text| !text.is_empty())
}

fn safe_session_id(value: Option<&str>) -> Option<&str> {
    let value = nonempty(value)?;
    if (1..=128).contains(&value.len())
        && value
            .chars()
            .all(|ch| ch.is_ascii_alphanumeric() || ch == '-' || ch == '_')
    {
        Some(value)
    } else {
        None
    }
}

fn find_session_file(root: &Path, session_id: &str) -> Option<PathBuf> {
    let mut stack = vec![(root.to_path_buf(), 0u32)];
    let mut seen = 0u32;
    let mut exact = None;
    let mut fuzzy = None;
    let exact_names = [format!("{session_id}.jsonl"), format!("{session_id}.json")];
    while let Some((dir, depth)) = stack.pop() {
        if depth > MAX_WALK_DEPTH || seen > MAX_WALK_ENTRIES {
            break;
        }
        let Ok(entries) = fs::read_dir(&dir) else {
            continue;
        };
        for entry in entries.flatten() {
            seen += 1;
            if seen > MAX_WALK_ENTRIES {
                break;
            }
            let path = entry.path();
            if path.is_dir() {
                stack.push((path, depth + 1));
                continue;
            }
            let name = entry.file_name().to_string_lossy().to_string();
            if exact_names.iter().any(|candidate| candidate == &name) {
                exact = Some(path);
            } else if (name.ends_with(".jsonl") || name.ends_with(".json"))
                && name.contains(session_id)
            {
                fuzzy.get_or_insert(path);
            }
        }
    }
    exact.or(fuzzy)
}

fn read_transcript(path: &Path, allowed_roots: &[PathBuf]) -> Result<Vec<u8>, &'static str> {
    if !path.is_absolute() {
        return Err("not-a-file");
    }
    let canon = path.canonicalize().map_err(|_| "missing")?;
    let permitted = allowed_roots.iter().any(|root| {
        root.canonicalize()
            .map(|canon_root| canon.starts_with(&canon_root))
            .unwrap_or(false)
    });
    if !permitted {
        return Err("forbidden");
    }
    let meta = fs::metadata(&canon).map_err(|_| "missing")?;
    if !meta.is_file() {
        return Err("not-a-file");
    }
    if meta.len() > MAX_TRANSCRIPT_BYTES {
        return Err("too-large");
    }
    fs::read(&canon).map_err(|_| "unreadable")
}
