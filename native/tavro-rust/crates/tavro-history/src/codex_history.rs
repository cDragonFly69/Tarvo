use crate::codex_line::{CodexLineFramer, FramedLine, MAX_RECORD_BYTES};
use serde::{
    Deserialize, Deserializer, Serialize,
    de::{IgnoredAny, MapAccess, Visitor},
};
use sha2::{Digest, Sha256};
use std::{borrow::Cow, collections::VecDeque, fmt};

const MAX_SAFE_INTEGER: u64 = 9_007_199_254_740_991;
pub(crate) const MAX_BATCH_EVENTS: usize = 256;
pub(crate) const MAX_BATCH_BYTES: usize = 128 * 1024;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "lowercase")]
pub(crate) enum CodexHistoryMode {
    Import,
    Fork,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub(crate) struct HistoryPosition {
    pub(crate) thread_id: String,
    pub(crate) end_ordinal_exclusive: u64,
    pub(crate) end_byte_offset: u64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct HeaderResult {
    pub(crate) header_digest: Option<String>,
    pub(crate) paginated: bool,
    pub(crate) base: Option<HistoryPosition>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct SegmentConfig {
    pub(crate) rollout_id: String,
    pub(crate) paginated: bool,
    pub(crate) start_ordinal: u64,
    pub(crate) end_ordinal_exclusive: Option<u64>,
    pub(crate) end_byte_offset: Option<u64>,
    pub(crate) header_digest: Option<String>,
    pub(crate) selected: bool,
    pub(crate) mode: CodexHistoryMode,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct CodexHistoryEvent {
    pub(crate) line: String,
    pub(crate) offset: u64,
    pub(crate) ordinal: u64,
    pub(crate) record_id: String,
    pub(crate) emit_record: bool,
    pub(crate) emit_visit: bool,
    pub(crate) visit_index: Option<u64>,
    #[serde(skip)]
    pub(crate) has_encoded_surrogates: bool,
}

pub(crate) struct HeaderInspector {
    has_end: bool,
    framer: CodexLineFramer,
    result: Option<HeaderResult>,
}

impl HeaderInspector {
    pub(crate) fn new(has_end: bool) -> Self {
        Self {
            has_end,
            framer: CodexLineFramer::new(MAX_RECORD_BYTES),
            result: None,
        }
    }

    pub(crate) fn push_chunk(&mut self, chunk: &[u8]) -> Result<Option<HeaderResult>, String> {
        if let Some(result) = self.result.clone() {
            return Ok(Some(result));
        }
        let mut found: Option<Result<HeaderResult, String>> = None;
        self.framer.push_chunk(chunk, |framed| {
            if found.is_some() || is_js_blank(&framed.line) {
                return Ok(());
            }
            found = Some(inspect_header_line(&framed.line, self.has_end));
            Ok(())
        })?;
        if let Some(res) = found {
            let header = res?;
            self.result = Some(header.clone());
            return Ok(Some(header));
        }
        Ok(None)
    }

    pub(crate) fn finish(&mut self) -> Result<HeaderResult, String> {
        if let Some(result) = self.result.clone() {
            return Ok(result);
        }
        let mut found: Option<Result<HeaderResult, String>> = None;
        self.framer.finish(|framed| {
            if found.is_some() || is_js_blank(&framed.line) {
                return Ok(());
            }
            found = Some(inspect_header_line(&framed.line, self.has_end));
            Ok(())
        })?;
        match found {
            Some(res) => {
                let header = res?;
                self.result = Some(header.clone());
                Ok(header)
            }
            None => {
                if self.has_end {
                    return Err("The conversation history source is not paginated.".into());
                }
                let header = HeaderResult {
                    header_digest: None,
                    paginated: false,
                    base: None,
                };
                self.result = Some(header.clone());
                Ok(header)
            }
        }
    }
}

pub(crate) struct SegmentProcessor {
    config: SegmentConfig,
    framer: CodexLineFramer,
    offset: u64,
    ordinal: u64,
    first: bool,
    visit_index: u64,
    pending: VecDeque<CodexHistoryEvent>,
}

impl SegmentProcessor {
    pub(crate) fn new(config: SegmentConfig, initial_visit_index: u64) -> Self {
        let start = config.start_ordinal;
        Self {
            config,
            framer: CodexLineFramer::new(MAX_RECORD_BYTES),
            offset: 0,
            ordinal: start,
            first: true,
            visit_index: initial_visit_index,
            pending: VecDeque::new(),
        }
    }

    pub(crate) fn push_chunk(&mut self, chunk: &[u8]) -> Result<(), String> {
        let mut framed_lines = Vec::new();
        self.framer.push_chunk(chunk, |framed| {
            framed_lines.push(framed);
            Ok(())
        })?;
        for framed in framed_lines {
            self.process_line(framed)?;
        }
        Ok(())
    }

    pub(crate) fn finish(&mut self) -> Result<u64, String> {
        let mut framed_lines = Vec::new();
        self.framer.finish(|framed| {
            framed_lines.push(framed);
            Ok(())
        })?;
        for framed in framed_lines {
            self.process_line(framed)?;
        }
        if self.first && self.config.header_digest.is_some() {
            return Err("The conversation history prefix is truncated or mismatched.".into());
        }
        if let (Some(end_byte_offset), Some(end_ordinal_exclusive)) = (
            self.config.end_byte_offset,
            self.config.end_ordinal_exclusive,
        ) && (self.offset != end_byte_offset || self.ordinal != end_ordinal_exclusive)
        {
            return Err("The conversation history prefix is truncated or mismatched.".into());
        }
        Ok(self.offset)
    }

    pub(crate) fn next_visit_index(&self) -> u64 {
        self.visit_index
    }

    pub(crate) fn drain_page(&mut self) -> (Vec<CodexHistoryEvent>, bool) {
        let mut events = Vec::new();
        let mut bytes = 0usize;
        while let Some(front) = self.pending.front() {
            let est = front.line.len() + front.record_id.len() + 64;
            if !events.is_empty() && (events.len() >= MAX_BATCH_EVENTS || bytes + est > MAX_BATCH_BYTES)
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

    fn process_line(&mut self, framed: FramedLine) -> Result<(), String> {
        let line_offset = self.offset;
        self.offset = self.offset.saturating_add(framed.byte_length as u64);
        if is_js_blank(&framed.line) {
            return Ok(());
        }
        let is_first = self.first;
        if self.first {
            self.first = false;
            if self.config.header_digest.as_deref() != Some(digest_header(&framed.line).as_str()) {
                return Err("The conversation history source changed during import.".into());
            }
        }
        let (meta, has_encoded_surrogates) = parse_record_meta(&framed.line);
        let strict_ordinals = self.config.end_ordinal_exclusive.is_some();
        if strict_ordinals {
            let ordinal_matches = meta
                .as_ref()
                .and_then(|m| m.ordinal)
                .is_some_and(|ord| ord == self.ordinal);
            let within_end = self
                .config
                .end_ordinal_exclusive
                .is_none_or(|end_ord| framed.terminated && self.ordinal < end_ord);
            if !ordinal_matches || !within_end {
                return Err("The conversation history ordinal or byte boundary is invalid.".into());
            }
        }

        let current_ordinal = self.ordinal;
        self.ordinal += 1;

        let extracted_id = meta.as_ref().and_then(|m| {
            m.payload
                .as_ref()
                .and_then(|p| p.item_id.as_deref().or(p.id.as_deref()))
                .or(m.id.as_deref())
        });
        let record_id = match extracted_id {
            Some(id) => format!("{}:{id}", self.config.rollout_id),
            None => format!("{}:#{current_ordinal}", self.config.rollout_id),
        };

        let is_visible = is_codex_visible_history_record(meta.as_ref(), self.config.paginated);
        let current_visit_index = if is_visible {
            let idx = self.visit_index;
            self.visit_index += 1;
            Some(idx)
        } else {
            None
        };

        let emit_record = should_emit_record(
            meta.as_ref(),
            self.config.paginated,
            self.config.selected,
            self.config.mode,
            is_first,
        );
        let emit_visit = is_visible
            && should_emit_visit(
                meta.as_ref(),
                self.config.paginated,
                self.config.selected,
                self.config.mode,
            );

        if emit_record || emit_visit {
            let record_has_surrogates =
                has_encoded_surrogates && record_id.contains(LONE_SURROGATE_SENTINEL);
            self.pending.push_back(CodexHistoryEvent {
                line: framed.line,
                offset: line_offset,
                ordinal: current_ordinal,
                record_id,
                emit_record,
                emit_visit,
                visit_index: current_visit_index,
                has_encoded_surrogates: record_has_surrogates,
            });
        }
        Ok(())
    }
}

fn should_emit_record(
    meta: Option<&RecordMeta>,
    paginated: bool,
    selected: bool,
    mode: CodexHistoryMode,
    is_first: bool,
) -> bool {
    if is_first {
        return true;
    }
    let Some(meta) = meta else {
        return mode == CodexHistoryMode::Import && paginated;
    };
    if selected && meta.record_type.as_deref() == Some("session_meta") {
        return true;
    }
    if mode == CodexHistoryMode::Import && paginated && meta.record_type.as_deref() == Some("event_msg")
    {
        return matches!(
            meta.payload.as_ref().and_then(|p| p.payload_type.as_deref()),
            Some(
                "task_started"
                    | "task_complete"
                    | "turn_aborted"
                    | "item_completed"
                    | "item_started"
            )
        );
    }
    false
}

fn should_emit_visit(
    meta: Option<&RecordMeta>,
    paginated: bool,
    selected: bool,
    mode: CodexHistoryMode,
) -> bool {
    if mode == CodexHistoryMode::Import && paginated {
        return selected
            && meta
                .and_then(|m| m.record_type.as_deref())
                .is_some_and(|t| t == "session_meta");
    }
    let Some(meta) = meta else {
        return true;
    };
    let record_type = meta.record_type.as_deref();
    if selected && record_type == Some("session_meta") {
        return true;
    }
    match &meta.payload {
        None => is_decodable_response_type(record_type),
        Some(payload) => match record_type {
            Some("response_item") => is_decodable_response_type(payload.payload_type.as_deref()),
            Some("event_msg") => {
                let pt = payload.payload_type.as_deref();
                matches!(
                    pt,
                    Some(
                        "turn_aborted"
                            | "context_compacted"
                            | "item_completed"
                            | "user_message"
                            | "agent_message"
                    )
                ) || (mode == CodexHistoryMode::Fork
                    && matches!(
                        pt,
                        Some("thread_rolled_back" | "task_started" | "task_complete")
                    ))
            }
            _ => false,
        },
    }
}

fn is_decodable_response_type(kind: Option<&str>) -> bool {
    matches!(
        kind,
        Some(
            "message"
                | "reasoning"
                | "function_call"
                | "local_shell_call"
                | "custom_tool_call"
                | "function_call_output"
                | "custom_tool_call_output"
        )
    )
}

fn is_codex_visible_history_record(meta: Option<&RecordMeta>, paginated: bool) -> bool {
    if !paginated {
        return true;
    }
    let Some(meta) = meta else {
        return true;
    };
    let payload_type = meta.payload.as_ref().and_then(|p| p.payload_type.as_deref());
    let hidden_response = meta.record_type.as_deref() == Some("response_item")
        && matches!(payload_type, Some("message" | "reasoning"));
    let hidden_event = meta.record_type.as_deref() == Some("event_msg")
        && matches!(payload_type, Some("user_message" | "agent_message"));
    !(hidden_response || hidden_event)
}

fn inspect_header_line(line: &str, has_end: bool) -> Result<HeaderResult, String> {
    let header_digest = Some(digest_header(line));
    let (sanitized, _) = sanitize_json_lone_surrogates(line);
    let parsed: Option<serde_json::Value> = serde_json::from_str(&sanitized).ok();
    let record = parsed.as_ref().and_then(|v| v.as_object());
    let metadata = record
        .filter(|r| r.get("type").and_then(|v| v.as_str()) == Some("session_meta"))
        .and_then(|r| r.get("payload"))
        .and_then(|v| v.as_object());
    let paginated = metadata
        .and_then(|m| m.get("history_mode"))
        .and_then(|v| v.as_str())
        == Some("paginated");
    let base = match metadata.and_then(|m| m.get("history_base")) {
        None | Some(serde_json::Value::Null) => None,
        Some(value) => Some(parse_history_position(value)?),
    };
    if (has_end || base.is_some()) && !paginated {
        return Err("The conversation history source is not paginated.".into());
    }
    Ok(HeaderResult {
        header_digest,
        paginated,
        base,
    })
}

fn parse_history_position(value: &serde_json::Value) -> Result<HistoryPosition, String> {
    let Some(obj) = value.as_object() else {
        return Err("The conversation history position is invalid.".into());
    };
    let thread_id = obj
        .get("thread_id")
        .and_then(|v| v.as_str())
        .and_then(extract_trimmed_string);
    let end_ordinal_exclusive = obj
        .get("end_ordinal_exclusive")
        .and_then(json_safe_positive_int);
    let end_byte_offset = obj.get("end_byte_offset").and_then(json_safe_positive_int);
    match (thread_id, end_ordinal_exclusive, end_byte_offset) {
        (Some(thread_id), Some(end_ordinal_exclusive), Some(end_byte_offset))
            if is_uuid(&thread_id) =>
        {
            Ok(HistoryPosition {
                thread_id,
                end_ordinal_exclusive,
                end_byte_offset,
            })
        }
        _ => Err("The conversation history position is invalid.".into()),
    }
}

fn is_uuid(s: &str) -> bool {
    let b = s.as_bytes();
    if b.len() != 36 {
        return false;
    }
    for (idx, &ch) in b.iter().enumerate() {
        if matches!(idx, 8 | 13 | 18 | 23) {
            if ch != b'-' {
                return false;
            }
        } else if !ch.is_ascii_hexdigit() {
            return false;
        }
    }
    true
}

fn json_safe_positive_int(value: &serde_json::Value) -> Option<u64> {
    if let Some(n) = value.as_u64() {
        return (1..=MAX_SAFE_INTEGER).contains(&n).then_some(n);
    }
    if let Some(f) = value.as_f64()
        && f.is_finite()
        && f.fract() == 0.0
        && f >= 1.0
        && f <= MAX_SAFE_INTEGER as f64
    {
        return Some(f as u64);
    }
    None
}

pub(crate) fn digest_header(line: &str) -> String {
    let hash = Sha256::digest(line.as_bytes());
    let mut hex = String::with_capacity(64);
    for byte in hash {
        use std::fmt::Write;
        let _ = write!(&mut hex, "{byte:02x}");
    }
    hex
}

fn is_js_whitespace(c: char) -> bool {
    (c.is_whitespace() && c != '\u{0085}') || c == '\u{FEFF}'
}

fn is_js_blank(line: &str) -> bool {
    line.trim_matches(is_js_whitespace).is_empty()
}

fn extract_trimmed_string(value: &str) -> Option<String> {
    let trimmed = value.trim_matches(is_js_whitespace);
    (!trimmed.is_empty()).then(|| trimmed.to_string())
}

#[derive(Default)]
struct RecordMeta {
    record_type: Option<String>,
    ordinal: Option<u64>,
    id: Option<String>,
    payload: Option<PayloadMeta>,
}

#[derive(Default)]
struct PayloadMeta {
    payload_type: Option<String>,
    id: Option<String>,
    item_id: Option<String>,
}

pub(crate) const LONE_SURROGATE_SENTINEL: char = '\u{E000}';

fn parse_hex4(bytes: &[u8]) -> Option<u16> {
    if bytes.len() < 4 {
        return None;
    }
    let mut value = 0u16;
    for &b in &bytes[..4] {
        let digit = match b {
            b'0'..=b'9' => (b - b'0') as u16,
            b'a'..=b'f' => (b - b'a' + 10) as u16,
            b'A'..=b'F' => (b - b'A' + 10) as u16,
            _ => return None,
        };
        value = (value << 4) | digit;
    }
    Some(value)
}

fn contains_lone_surrogate_escape(line: &str) -> bool {
    if !line.contains("\\u") {
        return false;
    }
    let bytes = line.as_bytes();
    let mut i = 0usize;
    let mut in_string = false;
    while i < bytes.len() {
        if !in_string {
            if bytes[i] == b'"' {
                in_string = true;
            }
            i += 1;
            continue;
        }
        match bytes[i] {
            b'"' => {
                in_string = false;
                i += 1;
            }
            b'\\' => {
                if i + 5 < bytes.len()
                    && bytes[i + 1] == b'u'
                    && let Some(cp) = parse_hex4(&bytes[i + 2..i + 6])
                {
                    if (0xD800..=0xDBFF).contains(&cp) {
                        if i + 11 < bytes.len()
                            && bytes[i + 6] == b'\\'
                            && bytes[i + 7] == b'u'
                            && parse_hex4(&bytes[i + 8..i + 12])
                                .is_some_and(|low| (0xDC00..=0xDFFF).contains(&low))
                        {
                            i += 12;
                            continue;
                        }
                        return true;
                    }
                    if (0xDC00..=0xDFFF).contains(&cp) {
                        return true;
                    }
                    i += 6;
                } else {
                    i = (i + 2).min(bytes.len());
                }
            }
            _ => i += 1,
        }
    }
    false
}

fn sanitize_json_lone_surrogates(line: &str) -> (Cow<'_, str>, bool) {
    if !contains_lone_surrogate_escape(line) {
        return (Cow::Borrowed(line), false);
    }
    let bytes = line.as_bytes();
    let mut out = String::with_capacity(line.len() + 16);
    let mut last = 0usize;
    let mut i = 0usize;
    let mut in_string = false;
    while i < bytes.len() {
        if !in_string {
            if bytes[i] == b'"' {
                in_string = true;
            }
            i += 1;
            continue;
        }
        if bytes[i] == b'"' {
            in_string = false;
            i += 1;
        } else if bytes[i] == 0xEE
            && i + 2 < bytes.len()
            && bytes[i + 1] == 0x80
            && bytes[i + 2] == 0x80
        {
            out.push_str(&line[last..i]);
            out.push_str("\\ue000\\ue000");
            i += 3;
            last = i;
        } else if bytes[i] == b'\\' {
            if i + 5 < bytes.len()
                && bytes[i + 1] == b'u'
                && let Some(cp) = parse_hex4(&bytes[i + 2..i + 6])
            {
                if (0xD800..=0xDBFF).contains(&cp) {
                    if i + 11 < bytes.len()
                        && bytes[i + 6] == b'\\'
                        && bytes[i + 7] == b'u'
                        && parse_hex4(&bytes[i + 8..i + 12])
                            .is_some_and(|low| (0xDC00..=0xDFFF).contains(&low))
                    {
                        i += 12;
                        continue;
                    }
                    out.push_str(&line[last..i]);
                    use std::fmt::Write as _;
                    let _ = write!(&mut out, "\\ue000{cp:04x}");
                    i += 6;
                    last = i;
                } else if (0xDC00..=0xDFFF).contains(&cp) {
                    out.push_str(&line[last..i]);
                    use std::fmt::Write as _;
                    let _ = write!(&mut out, "\\ue000{cp:04x}");
                    i += 6;
                    last = i;
                } else if cp == 0xE000 {
                    out.push_str(&line[last..i]);
                    out.push_str("\\ue000\\ue000");
                    i += 6;
                    last = i;
                } else {
                    i += 6;
                }
            } else {
                i = (i + 2).min(bytes.len());
            }
        } else {
            i += 1;
        }
    }
    out.push_str(&line[last..]);
    (Cow::Owned(out), true)
}

fn parse_record_meta(line: &str) -> (Option<RecordMeta>, bool) {
    let (sanitized, has_encoded_surrogates) = sanitize_json_lone_surrogates(line);
    let mut de = serde_json::Deserializer::from_str(&sanitized);
    let Some(root) = de.deserialize_any(RootObjectVisitor).ok().flatten() else {
        return (None, false);
    };
    if de.end().is_err() {
        return (None, false);
    }
    (Some(root), has_encoded_surrogates)
}

struct RootObjectVisitor;

impl<'de> Visitor<'de> for RootObjectVisitor {
    type Value = Option<RecordMeta>;

    fn expecting(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        formatter.write_str("a JSON value")
    }

    fn visit_map<A: MapAccess<'de>>(self, mut map: A) -> Result<Self::Value, A::Error> {
        let mut meta = RecordMeta::default();
        while let Some(key) = map.next_key::<std::borrow::Cow<'de, str>>()? {
            match key.as_ref() {
                "type" => meta.record_type = map.next_value::<OptString>()?.0,
                "ordinal" => meta.ordinal = map.next_value::<OptSafeNonNegInt>()?.0,
                "id" => meta.id = map.next_value::<OptTrimmedString>()?.0,
                "payload" => meta.payload = map.next_value::<OptPayload>()?.0,
                _ => {
                    let _: IgnoredAny = map.next_value()?;
                }
            }
        }
        Ok(Some(meta))
    }

    fn visit_bool<E>(self, _: bool) -> Result<Self::Value, E> {
        Ok(None)
    }
    fn visit_i64<E>(self, _: i64) -> Result<Self::Value, E> {
        Ok(None)
    }
    fn visit_u64<E>(self, _: u64) -> Result<Self::Value, E> {
        Ok(None)
    }
    fn visit_f64<E>(self, _: f64) -> Result<Self::Value, E> {
        Ok(None)
    }
    fn visit_str<E>(self, _: &str) -> Result<Self::Value, E> {
        Ok(None)
    }
    fn visit_unit<E>(self) -> Result<Self::Value, E> {
        Ok(None)
    }
    fn visit_seq<A: serde::de::SeqAccess<'de>>(self, mut seq: A) -> Result<Self::Value, A::Error> {
        while seq.next_element::<IgnoredAny>()?.is_some() {}
        Ok(None)
    }
}

struct OptPayload(Option<PayloadMeta>);

impl<'de> Deserialize<'de> for OptPayload {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        struct PayloadVisitor;
        impl<'de> Visitor<'de> for PayloadVisitor {
            type Value = OptPayload;
            fn expecting(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
                f.write_str("any JSON value")
            }
            fn visit_map<A: MapAccess<'de>>(self, mut map: A) -> Result<Self::Value, A::Error> {
                let mut payload = PayloadMeta::default();
                while let Some(key) = map.next_key::<std::borrow::Cow<'de, str>>()? {
                    match key.as_ref() {
                        "type" => payload.payload_type = map.next_value::<OptString>()?.0,
                        "id" => payload.id = map.next_value::<OptTrimmedString>()?.0,
                        "item" => payload.item_id = map.next_value::<OptItemId>()?.0,
                        _ => {
                            let _: IgnoredAny = map.next_value()?;
                        }
                    }
                }
                Ok(OptPayload(Some(payload)))
            }
            fn visit_bool<E>(self, _: bool) -> Result<Self::Value, E> {
                Ok(OptPayload(None))
            }
            fn visit_i64<E>(self, _: i64) -> Result<Self::Value, E> {
                Ok(OptPayload(None))
            }
            fn visit_u64<E>(self, _: u64) -> Result<Self::Value, E> {
                Ok(OptPayload(None))
            }
            fn visit_f64<E>(self, _: f64) -> Result<Self::Value, E> {
                Ok(OptPayload(None))
            }
            fn visit_str<E>(self, _: &str) -> Result<Self::Value, E> {
                Ok(OptPayload(None))
            }
            fn visit_unit<E>(self) -> Result<Self::Value, E> {
                Ok(OptPayload(None))
            }
            fn visit_seq<A: serde::de::SeqAccess<'de>>(
                self,
                mut seq: A,
            ) -> Result<Self::Value, A::Error> {
                while seq.next_element::<IgnoredAny>()?.is_some() {}
                Ok(OptPayload(None))
            }
        }
        deserializer.deserialize_any(PayloadVisitor)
    }
}

struct OptItemId(Option<String>);

impl<'de> Deserialize<'de> for OptItemId {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        struct ItemVisitor;
        impl<'de> Visitor<'de> for ItemVisitor {
            type Value = OptItemId;
            fn expecting(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
                f.write_str("any JSON value")
            }
            fn visit_map<A: MapAccess<'de>>(self, mut map: A) -> Result<Self::Value, A::Error> {
                let mut id = None;
                while let Some(key) = map.next_key::<std::borrow::Cow<'de, str>>()? {
                    if key.as_ref() == "id" {
                        id = map.next_value::<OptTrimmedString>()?.0;
                    } else {
                        let _: IgnoredAny = map.next_value()?;
                    }
                }
                Ok(OptItemId(id))
            }
            fn visit_bool<E>(self, _: bool) -> Result<Self::Value, E> {
                Ok(OptItemId(None))
            }
            fn visit_i64<E>(self, _: i64) -> Result<Self::Value, E> {
                Ok(OptItemId(None))
            }
            fn visit_u64<E>(self, _: u64) -> Result<Self::Value, E> {
                Ok(OptItemId(None))
            }
            fn visit_f64<E>(self, _: f64) -> Result<Self::Value, E> {
                Ok(OptItemId(None))
            }
            fn visit_str<E>(self, _: &str) -> Result<Self::Value, E> {
                Ok(OptItemId(None))
            }
            fn visit_unit<E>(self) -> Result<Self::Value, E> {
                Ok(OptItemId(None))
            }
            fn visit_seq<A: serde::de::SeqAccess<'de>>(
                self,
                mut seq: A,
            ) -> Result<Self::Value, A::Error> {
                while seq.next_element::<IgnoredAny>()?.is_some() {}
                Ok(OptItemId(None))
            }
        }
        deserializer.deserialize_any(ItemVisitor)
    }
}

struct OptString(Option<String>);

impl<'de> Deserialize<'de> for OptString {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        struct V;
        impl<'de> Visitor<'de> for V {
            type Value = OptString;
            fn expecting(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
                f.write_str("any JSON value")
            }
            fn visit_str<E>(self, v: &str) -> Result<Self::Value, E> {
                Ok(OptString(Some(v.to_string())))
            }
            fn visit_string<E>(self, v: String) -> Result<Self::Value, E> {
                Ok(OptString(Some(v)))
            }
            fn visit_bool<E>(self, _: bool) -> Result<Self::Value, E> {
                Ok(OptString(None))
            }
            fn visit_i64<E>(self, _: i64) -> Result<Self::Value, E> {
                Ok(OptString(None))
            }
            fn visit_u64<E>(self, _: u64) -> Result<Self::Value, E> {
                Ok(OptString(None))
            }
            fn visit_f64<E>(self, _: f64) -> Result<Self::Value, E> {
                Ok(OptString(None))
            }
            fn visit_unit<E>(self) -> Result<Self::Value, E> {
                Ok(OptString(None))
            }
            fn visit_seq<A: serde::de::SeqAccess<'de>>(
                self,
                mut seq: A,
            ) -> Result<Self::Value, A::Error> {
                while seq.next_element::<IgnoredAny>()?.is_some() {}
                Ok(OptString(None))
            }
            fn visit_map<A: MapAccess<'de>>(self, mut map: A) -> Result<Self::Value, A::Error> {
                while map.next_entry::<IgnoredAny, IgnoredAny>()?.is_some() {}
                Ok(OptString(None))
            }
        }
        deserializer.deserialize_any(V)
    }
}

struct OptTrimmedString(Option<String>);

impl<'de> Deserialize<'de> for OptTrimmedString {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        let s = OptString::deserialize(deserializer)?.0;
        Ok(OptTrimmedString(
            s.as_deref().and_then(extract_trimmed_string),
        ))
    }
}

struct OptSafeNonNegInt(Option<u64>);

impl<'de> Deserialize<'de> for OptSafeNonNegInt {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        struct V;
        impl<'de> Visitor<'de> for V {
            type Value = OptSafeNonNegInt;
            fn expecting(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
                f.write_str("any JSON value")
            }
            fn visit_u64<E>(self, v: u64) -> Result<Self::Value, E> {
                Ok(OptSafeNonNegInt((v <= MAX_SAFE_INTEGER).then_some(v)))
            }
            fn visit_i64<E>(self, v: i64) -> Result<Self::Value, E> {
                Ok(OptSafeNonNegInt(
                    (v >= 0 && (v as u64) <= MAX_SAFE_INTEGER).then_some(v as u64),
                ))
            }
            fn visit_f64<E>(self, v: f64) -> Result<Self::Value, E> {
                let valid =
                    v.is_finite() && v.fract() == 0.0 && v >= 0.0 && v <= MAX_SAFE_INTEGER as f64;
                Ok(OptSafeNonNegInt(valid.then_some(v as u64)))
            }
            fn visit_bool<E>(self, _: bool) -> Result<Self::Value, E> {
                Ok(OptSafeNonNegInt(None))
            }
            fn visit_str<E>(self, _: &str) -> Result<Self::Value, E> {
                Ok(OptSafeNonNegInt(None))
            }
            fn visit_unit<E>(self) -> Result<Self::Value, E> {
                Ok(OptSafeNonNegInt(None))
            }
            fn visit_seq<A: serde::de::SeqAccess<'de>>(
                self,
                mut seq: A,
            ) -> Result<Self::Value, A::Error> {
                while seq.next_element::<IgnoredAny>()?.is_some() {}
                Ok(OptSafeNonNegInt(None))
            }
            fn visit_map<A: MapAccess<'de>>(self, mut map: A) -> Result<Self::Value, A::Error> {
                while map.next_entry::<IgnoredAny, IgnoredAny>()?.is_some() {}
                Ok(OptSafeNonNegInt(None))
            }
        }
        deserializer.deserialize_any(V)
    }
}
