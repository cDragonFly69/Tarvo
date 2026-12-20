use crate::codex_line::{CodexLineFramer, MAX_RECORD_BYTES};
use serde::{
    Deserialize, Deserializer, Serialize,
    de::{IgnoredAny, MapAccess, Visitor},
};
use std::collections::VecDeque;
use std::fmt;

pub(crate) const MAX_BATCH_EVENTS: usize = 256;
pub(crate) const MAX_BATCH_BYTES: usize = 128 * 1024;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "lowercase")]
pub(crate) enum JsonlProvider {
    Claude,
    Omp,
    Grok,
    Antigravity,
}

#[derive(Debug, Clone, Deserialize)]
pub(crate) struct ProviderConfig {
    pub(crate) provider: JsonlProvider,
    #[serde(rename = "maxRecordBytes")]
    pub(crate) max_record_bytes: Option<usize>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub(crate) struct ProviderHistoryEvent {
    pub(crate) line: String,
    pub(crate) offset: u64,
    #[serde(rename = "lineIndex")]
    pub(crate) line_index: u64,
    #[serde(rename = "recordId", skip_serializing_if = "Option::is_none")]
    pub(crate) record_id: Option<String>,
    #[serde(rename = "claudeUuid", skip_serializing_if = "Option::is_none")]
    pub(crate) claude_uuid: Option<String>,
    #[serde(rename = "claudeSessionId", skip_serializing_if = "Option::is_none")]
    pub(crate) claude_session_id: Option<String>,
    #[serde(rename = "forkTipRole", skip_serializing_if = "Option::is_none")]
    pub(crate) fork_tip_role: Option<String>,
    #[serde(rename = "forkTipTerminal", skip_serializing_if = "Option::is_none")]
    pub(crate) fork_tip_terminal: Option<bool>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub(crate) struct ProviderSummary {
    #[serde(rename = "consumedBytes")]
    pub(crate) consumed_bytes: u64,
    pub(crate) conversation: bool,
    #[serde(rename = "observedSessionId")]
    pub(crate) observed_session_id: Option<String>,
    #[serde(rename = "observedCwd")]
    pub(crate) observed_cwd: Option<String>,
}

pub(crate) struct ProviderStreamProcessor {
    provider: JsonlProvider,
    framer: CodexLineFramer,
    consumed_bytes: u64,
    line_index: u64,
    conversation: bool,
    observed_session_id: Option<String>,
    observed_cwd: Option<String>,
    pending: VecDeque<ProviderHistoryEvent>,
    failed: Option<String>,
}

impl ProviderStreamProcessor {
    pub(crate) fn new(config: ProviderConfig) -> Result<Self, String> {
        let max_bytes = config.max_record_bytes.unwrap_or(MAX_RECORD_BYTES);
        if max_bytes == 0 || max_bytes > MAX_RECORD_BYTES {
            return Err(format!(
                "Invalid maxRecordBytes: must be between 1 and {MAX_RECORD_BYTES}"
            ));
        }
        Ok(Self {
            provider: config.provider,
            framer: CodexLineFramer::new_strict(max_bytes),
            consumed_bytes: 0,
            line_index: 0,
            conversation: config.provider != JsonlProvider::Claude,
            observed_session_id: None,
            observed_cwd: None,
            pending: VecDeque::new(),
            failed: None,
        })
    }

    pub(crate) fn push_chunk(&mut self, chunk: &[u8]) -> Result<(), String> {
        if let Some(err) = &self.failed {
            return Err(err.clone());
        }
        let mut lines = Vec::new();
        if let Err(err) = self.framer.push_chunk(chunk, |framed| {
            lines.push(framed);
            Ok(())
        }) {
            self.failed = Some(err.clone());
            return Err(err);
        }
        for framed in lines {
            self.process_line(framed.line, framed.byte_length);
        }
        Ok(())
    }

    pub(crate) fn finish(&mut self) -> Result<ProviderSummary, String> {
        if let Some(err) = &self.failed {
            return Err(err.clone());
        }
        let mut trailing = None;
        if let Err(err) = self.framer.finish(|framed| {
            trailing = Some(framed);
            Ok(())
        }) {
            self.failed = Some(err.clone());
            return Err(err);
        }
        if let Some(framed) = trailing {
            self.process_line(framed.line, framed.byte_length);
        }
        Ok(self.summary())
    }

    pub(crate) fn summary(&self) -> ProviderSummary {
        ProviderSummary {
            consumed_bytes: self.consumed_bytes,
            conversation: self.conversation,
            observed_session_id: self.observed_session_id.clone(),
            observed_cwd: self.observed_cwd.clone(),
        }
    }

    pub(crate) fn drain_page(&mut self) -> (Vec<ProviderHistoryEvent>, bool) {
        let mut out = Vec::new();
        let mut bytes = 0usize;
        while let Some(front) = self.pending.front() {
            let line_len = front.line.len();
            if !out.is_empty() && (out.len() >= MAX_BATCH_EVENTS || bytes + line_len > MAX_BATCH_BYTES)
            {
                break;
            }
            let event = self.pending.pop_front().expect("front checked");
            bytes += line_len;
            out.push(event);
        }
        (out, !self.pending.is_empty())
    }

    fn process_line(&mut self, raw_line: String, byte_length: usize) {
        let offset = self.consumed_bytes;
        self.consumed_bytes += byte_length as u64;
        let line = match raw_line.strip_suffix('\r') {
            Some(stripped) => stripped.to_string(),
            None => raw_line,
        };
        if line.is_empty() {
            return;
        }
        let line_index = self.line_index;
        self.line_index += 1;

        match self.provider {
            JsonlProvider::Claude => self.process_claude(line, offset, line_index),
            JsonlProvider::Omp => self.process_omp(line, offset, line_index),
            JsonlProvider::Grok => self.process_grok(line, offset, line_index),
            JsonlProvider::Antigravity => self.process_antigravity(line, offset, line_index),
        }
    }

    fn process_claude(&mut self, line: String, offset: u64, line_index: u64) {
        let Some(fields) = parse_claude_fields(&line) else {
            // Invalid JSON or non-object counts as a possible conversation record in TS.
            self.conversation = true;
            return;
        };
        if let Some(s) = trimmed_non_empty(fields.session_id.as_deref()) {
            self.observed_session_id = Some(s);
        }
        if self.observed_cwd.is_none()
            && let Some(c) = trimmed_non_empty(fields.cwd.as_deref())
        {
            self.observed_cwd = Some(c);
        }

        let is_meta_user =
            fields.is_meta == Some(true) && fields.record_type.as_deref() == Some("user");
        let may_be_conversation = if is_meta_user {
            false
        } else if fields.has_message {
            true
        } else {
            match fields.record_type.as_deref() {
                Some(t) => t.trim().is_empty() || t == "user" || t == "assistant",
                None => true,
            }
        };
        if may_be_conversation {
            self.conversation = true;
        }

        let keep = match fields.record_type.as_deref() {
            Some("user" | "assistant" | "attachment") => true,
            Some("system") => {
                fields.subtype.as_deref() == Some("local_command")
                    && fields.command_run_command.as_deref() == Some("recap")
            }
            _ => false,
        };
        if !keep {
            return;
        }
        self.pending.push_back(ProviderHistoryEvent {
            line,
            offset,
            line_index,
            record_id: None,
            claude_uuid: non_empty(fields.uuid),
            claude_session_id: non_empty(fields.session_id),
            fork_tip_role: None,
            fork_tip_terminal: None,
        });
    }

    fn process_omp(&mut self, line: String, offset: u64, line_index: u64) {
        let Some(fields) = parse_omp_fields(&line) else {
            return;
        };
        if fields.record_type.as_deref() == Some("session") {
            self.observed_session_id = trimmed_non_empty(fields.id.as_deref());
            self.observed_cwd = trimmed_non_empty(fields.cwd.as_deref());
            return;
        }
        let keep = match fields.record_type.as_deref() {
            Some("message" | "compaction") => true,
            Some("custom_message") => fields.display == Some(true),
            _ => false,
        };
        if !keep {
            return;
        }
        let record_id = non_empty(fields.payload_id)
            .or_else(|| non_empty(fields.id))
            .or_else(|| non_empty(fields.uuid))
            .unwrap_or_else(|| format!("#{line_index}"));

        let (fork_tip_role, fork_tip_terminal) = if fields.record_type.as_deref() == Some("message")
        {
            match fields.message_role.as_deref() {
                Some("user") => (Some("user".to_string()), Some(false)),
                Some("toolResult") => (Some("tool".to_string()), Some(false)),
                Some("assistant") => {
                    let terminal = matches!(
                        fields.message_stop_reason.as_deref(),
                        Some("stop" | "length" | "aborted" | "error")
                    );
                    (Some("assistant".to_string()), Some(terminal))
                }
                _ => (None, None),
            }
        } else {
            (None, None)
        };

        self.pending.push_back(ProviderHistoryEvent {
            line,
            offset,
            line_index,
            record_id: Some(record_id),
            claude_uuid: None,
            claude_session_id: None,
            fork_tip_role,
            fork_tip_terminal,
        });
    }

    fn process_grok(&mut self, line: String, offset: u64, line_index: u64) {
        let Some(fields) = parse_grok_fields(&line) else {
            return;
        };
        let record_type = trimmed_non_empty(fields.record_type.as_deref());
        let Some(kind) = record_type.as_deref() else {
            return;
        };
        if !matches!(
            kind,
            "user" | "assistant" | "reasoning" | "backend_tool_call" | "tool_call" | "tool_result"
        ) {
            return;
        }
        if kind == "user"
            && fields
                .synthetic_reason
                .as_deref()
                .is_some_and(|s| !s.trim().is_empty())
        {
            return;
        }
        let record_id = non_empty(fields.payload_id)
            .or_else(|| non_empty(fields.id))
            .or_else(|| non_empty(fields.uuid))
            .unwrap_or_else(|| format!("#{line_index}"));

        self.pending.push_back(ProviderHistoryEvent {
            line,
            offset,
            line_index,
            record_id: Some(record_id),
            claude_uuid: None,
            claude_session_id: None,
            fork_tip_role: None,
            fork_tip_terminal: None,
        });
    }

    fn process_antigravity(&mut self, line: String, offset: u64, line_index: u64) {
        let Some(fields) = parse_antigravity_fields(&line) else {
            return;
        };
        let Some(step) = fields.step else {
            return;
        };
        let source = trimmed_non_empty(fields.source.as_deref());
        let kind = trimmed_non_empty(fields.record_type.as_deref());
        let has_content = fields
            .content
            .as_deref()
            .is_some_and(|text| !text.trim().is_empty());
        if !has_content {
            return;
        }
        let keep = matches!(
            (source.as_deref(), kind.as_deref()),
            (
                Some("USER_EXPLICIT" | "USER"),
                Some("USER_INPUT" | "REQUEST")
            ) | (Some("MODEL"), Some("PLANNER_RESPONSE"))
        );
        if !keep {
            return;
        }
        self.pending.push_back(ProviderHistoryEvent {
            line,
            offset,
            line_index,
            record_id: Some(format!("step:{step}")),
            claude_uuid: None,
            claude_session_id: None,
            fork_tip_role: None,
            fork_tip_terminal: None,
        });
    }
}

fn non_empty(value: Option<String>) -> Option<String> {
    value.filter(|s| !s.is_empty())
}

fn trimmed_non_empty(value: Option<&str>) -> Option<String> {
    value
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
}

// ---------------------------------------------------------------------------
// Zero-allocation single-pass JSON visitors (duplicate keys: last value wins)
// ---------------------------------------------------------------------------

struct MaybeString(Option<String>);

impl<'de> Deserialize<'de> for MaybeString {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        struct V;
        impl<'de> Visitor<'de> for V {
            type Value = MaybeString;
            fn expecting(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
                f.write_str("any json value")
            }
            fn visit_str<E>(self, v: &str) -> Result<Self::Value, E> {
                Ok(MaybeString(Some(v.to_string())))
            }
            fn visit_string<E>(self, v: String) -> Result<Self::Value, E> {
                Ok(MaybeString(Some(v)))
            }
            fn visit_bool<E>(self, _: bool) -> Result<Self::Value, E> {
                Ok(MaybeString(None))
            }
            fn visit_i64<E>(self, _: i64) -> Result<Self::Value, E> {
                Ok(MaybeString(None))
            }
            fn visit_u64<E>(self, _: u64) -> Result<Self::Value, E> {
                Ok(MaybeString(None))
            }
            fn visit_f64<E>(self, _: f64) -> Result<Self::Value, E> {
                Ok(MaybeString(None))
            }
            fn visit_unit<E>(self) -> Result<Self::Value, E> {
                Ok(MaybeString(None))
            }
            fn visit_none<E>(self) -> Result<Self::Value, E> {
                Ok(MaybeString(None))
            }
            fn visit_seq<A: serde::de::SeqAccess<'de>>(
                self,
                mut seq: A,
            ) -> Result<Self::Value, A::Error> {
                while seq.next_element::<IgnoredAny>()?.is_some() {}
                Ok(MaybeString(None))
            }
            fn visit_map<A: MapAccess<'de>>(self, mut map: A) -> Result<Self::Value, A::Error> {
                while map.next_entry::<IgnoredAny, IgnoredAny>()?.is_some() {}
                Ok(MaybeString(None))
            }
        }
        deserializer.deserialize_any(V)
    }
}

struct MaybeBool(Option<bool>);

impl<'de> Deserialize<'de> for MaybeBool {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        struct V;
        impl<'de> Visitor<'de> for V {
            type Value = MaybeBool;
            fn expecting(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
                f.write_str("any json value")
            }
            fn visit_bool<E>(self, v: bool) -> Result<Self::Value, E> {
                Ok(MaybeBool(Some(v)))
            }
            fn visit_str<E>(self, _: &str) -> Result<Self::Value, E> {
                Ok(MaybeBool(None))
            }
            fn visit_i64<E>(self, _: i64) -> Result<Self::Value, E> {
                Ok(MaybeBool(None))
            }
            fn visit_u64<E>(self, _: u64) -> Result<Self::Value, E> {
                Ok(MaybeBool(None))
            }
            fn visit_f64<E>(self, _: f64) -> Result<Self::Value, E> {
                Ok(MaybeBool(None))
            }
            fn visit_unit<E>(self) -> Result<Self::Value, E> {
                Ok(MaybeBool(None))
            }
            fn visit_none<E>(self) -> Result<Self::Value, E> {
                Ok(MaybeBool(None))
            }
            fn visit_seq<A: serde::de::SeqAccess<'de>>(
                self,
                mut seq: A,
            ) -> Result<Self::Value, A::Error> {
                while seq.next_element::<IgnoredAny>()?.is_some() {}
                Ok(MaybeBool(None))
            }
            fn visit_map<A: MapAccess<'de>>(self, mut map: A) -> Result<Self::Value, A::Error> {
                while map.next_entry::<IgnoredAny, IgnoredAny>()?.is_some() {}
                Ok(MaybeBool(None))
            }
        }
        deserializer.deserialize_any(V)
    }
}

struct NestedId(Option<String>);

impl<'de> Deserialize<'de> for NestedId {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        struct V;
        impl<'de> Visitor<'de> for V {
            type Value = NestedId;
            fn expecting(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
                f.write_str("any json value")
            }
            fn visit_map<A: MapAccess<'de>>(self, mut map: A) -> Result<Self::Value, A::Error> {
                let mut id = None;
                while let Some(key) = map.next_key::<String>()? {
                    if key == "id" {
                        id = map.next_value::<MaybeString>()?.0;
                    } else {
                        map.next_value::<IgnoredAny>()?;
                    }
                }
                Ok(NestedId(id))
            }
            fn visit_bool<E>(self, _: bool) -> Result<Self::Value, E> {
                Ok(NestedId(None))
            }
            fn visit_i64<E>(self, _: i64) -> Result<Self::Value, E> {
                Ok(NestedId(None))
            }
            fn visit_u64<E>(self, _: u64) -> Result<Self::Value, E> {
                Ok(NestedId(None))
            }
            fn visit_f64<E>(self, _: f64) -> Result<Self::Value, E> {
                Ok(NestedId(None))
            }
            fn visit_str<E>(self, _: &str) -> Result<Self::Value, E> {
                Ok(NestedId(None))
            }
            fn visit_unit<E>(self) -> Result<Self::Value, E> {
                Ok(NestedId(None))
            }
            fn visit_none<E>(self) -> Result<Self::Value, E> {
                Ok(NestedId(None))
            }
            fn visit_seq<A: serde::de::SeqAccess<'de>>(
                self,
                mut seq: A,
            ) -> Result<Self::Value, A::Error> {
                while seq.next_element::<IgnoredAny>()?.is_some() {}
                Ok(NestedId(None))
            }
        }
        deserializer.deserialize_any(V)
    }
}

struct CommandRunCommand(Option<String>);

impl<'de> Deserialize<'de> for CommandRunCommand {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        struct V;
        impl<'de> Visitor<'de> for V {
            type Value = CommandRunCommand;
            fn expecting(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
                f.write_str("any json value")
            }
            fn visit_map<A: MapAccess<'de>>(self, mut map: A) -> Result<Self::Value, A::Error> {
                let mut cmd = None;
                while let Some(key) = map.next_key::<String>()? {
                    if key == "command" {
                        cmd = map.next_value::<MaybeString>()?.0;
                    } else {
                        map.next_value::<IgnoredAny>()?;
                    }
                }
                Ok(CommandRunCommand(cmd))
            }
            fn visit_bool<E>(self, _: bool) -> Result<Self::Value, E> {
                Ok(CommandRunCommand(None))
            }
            fn visit_i64<E>(self, _: i64) -> Result<Self::Value, E> {
                Ok(CommandRunCommand(None))
            }
            fn visit_u64<E>(self, _: u64) -> Result<Self::Value, E> {
                Ok(CommandRunCommand(None))
            }
            fn visit_f64<E>(self, _: f64) -> Result<Self::Value, E> {
                Ok(CommandRunCommand(None))
            }
            fn visit_str<E>(self, _: &str) -> Result<Self::Value, E> {
                Ok(CommandRunCommand(None))
            }
            fn visit_unit<E>(self) -> Result<Self::Value, E> {
                Ok(CommandRunCommand(None))
            }
            fn visit_none<E>(self) -> Result<Self::Value, E> {
                Ok(CommandRunCommand(None))
            }
            fn visit_seq<A: serde::de::SeqAccess<'de>>(
                self,
                mut seq: A,
            ) -> Result<Self::Value, A::Error> {
                while seq.next_element::<IgnoredAny>()?.is_some() {}
                Ok(CommandRunCommand(None))
            }
        }
        deserializer.deserialize_any(V)
    }
}

#[derive(Default)]
struct ClaudeFields {
    record_type: Option<String>,
    subtype: Option<String>,
    is_meta: Option<bool>,
    has_message: bool,
    uuid: Option<String>,
    session_id: Option<String>,
    cwd: Option<String>,
    command_run_command: Option<String>,
}

fn parse_claude_fields(line: &str) -> Option<ClaudeFields> {
    struct Wrap(Option<ClaudeFields>);
    impl<'de> Deserialize<'de> for Wrap {
        fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
            struct V;
            impl<'de> Visitor<'de> for V {
                type Value = Wrap;
                fn expecting(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
                    f.write_str("json object")
                }
                fn visit_map<A: MapAccess<'de>>(self, mut map: A) -> Result<Self::Value, A::Error> {
                    let mut out = ClaudeFields::default();
                    while let Some(key) = map.next_key::<String>()? {
                        match key.as_str() {
                            "type" => out.record_type = map.next_value::<MaybeString>()?.0,
                            "subtype" => out.subtype = map.next_value::<MaybeString>()?.0,
                            "isMeta" => out.is_meta = map.next_value::<MaybeBool>()?.0,
                            "message" => {
                                map.next_value::<IgnoredAny>()?;
                                out.has_message = true;
                            }
                            "uuid" => out.uuid = map.next_value::<MaybeString>()?.0,
                            "sessionId" => out.session_id = map.next_value::<MaybeString>()?.0,
                            "cwd" => out.cwd = map.next_value::<MaybeString>()?.0,
                            "commandRun" => {
                                out.command_run_command =
                                    map.next_value::<CommandRunCommand>()?.0;
                            }
                            _ => {
                                map.next_value::<IgnoredAny>()?;
                            }
                        }
                    }
                    Ok(Wrap(Some(out)))
                }
                fn visit_bool<E>(self, _: bool) -> Result<Self::Value, E> {
                    Ok(Wrap(None))
                }
                fn visit_i64<E>(self, _: i64) -> Result<Self::Value, E> {
                    Ok(Wrap(None))
                }
                fn visit_u64<E>(self, _: u64) -> Result<Self::Value, E> {
                    Ok(Wrap(None))
                }
                fn visit_f64<E>(self, _: f64) -> Result<Self::Value, E> {
                    Ok(Wrap(None))
                }
                fn visit_str<E>(self, _: &str) -> Result<Self::Value, E> {
                    Ok(Wrap(None))
                }
                fn visit_unit<E>(self) -> Result<Self::Value, E> {
                    Ok(Wrap(None))
                }
                fn visit_none<E>(self) -> Result<Self::Value, E> {
                    Ok(Wrap(None))
                }
                fn visit_seq<A: serde::de::SeqAccess<'de>>(
                    self,
                    mut seq: A,
                ) -> Result<Self::Value, A::Error> {
                    while seq.next_element::<IgnoredAny>()?.is_some() {}
                    Ok(Wrap(None))
                }
            }
            deserializer.deserialize_any(V)
        }
    }
    serde_json::from_str::<Wrap>(line).ok().and_then(|w| w.0)
}

#[derive(Default)]
struct OmpMessageMeta {
    role: Option<String>,
    stop_reason: Option<String>,
}

impl<'de> Deserialize<'de> for OmpMessageMeta {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        struct V;
        impl<'de> Visitor<'de> for V {
            type Value = OmpMessageMeta;
            fn expecting(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
                f.write_str("any json value")
            }
            fn visit_map<A: MapAccess<'de>>(self, mut map: A) -> Result<Self::Value, A::Error> {
                let mut out = OmpMessageMeta::default();
                while let Some(key) = map.next_key::<String>()? {
                    match key.as_str() {
                        "role" => out.role = map.next_value::<MaybeString>()?.0,
                        "stopReason" => out.stop_reason = map.next_value::<MaybeString>()?.0,
                        _ => {
                            map.next_value::<IgnoredAny>()?;
                        }
                    }
                }
                Ok(out)
            }
            fn visit_bool<E>(self, _: bool) -> Result<Self::Value, E> {
                Ok(OmpMessageMeta::default())
            }
            fn visit_i64<E>(self, _: i64) -> Result<Self::Value, E> {
                Ok(OmpMessageMeta::default())
            }
            fn visit_u64<E>(self, _: u64) -> Result<Self::Value, E> {
                Ok(OmpMessageMeta::default())
            }
            fn visit_f64<E>(self, _: f64) -> Result<Self::Value, E> {
                Ok(OmpMessageMeta::default())
            }
            fn visit_str<E>(self, _: &str) -> Result<Self::Value, E> {
                Ok(OmpMessageMeta::default())
            }
            fn visit_unit<E>(self) -> Result<Self::Value, E> {
                Ok(OmpMessageMeta::default())
            }
            fn visit_none<E>(self) -> Result<Self::Value, E> {
                Ok(OmpMessageMeta::default())
            }
            fn visit_seq<A: serde::de::SeqAccess<'de>>(
                self,
                mut seq: A,
            ) -> Result<Self::Value, A::Error> {
                while seq.next_element::<IgnoredAny>()?.is_some() {}
                Ok(OmpMessageMeta::default())
            }
        }
        deserializer.deserialize_any(V)
    }
}

#[derive(Default)]
struct OmpFields {
    record_type: Option<String>,
    id: Option<String>,
    uuid: Option<String>,
    cwd: Option<String>,
    display: Option<bool>,
    payload_id: Option<String>,
    message_role: Option<String>,
    message_stop_reason: Option<String>,
}

fn parse_omp_fields(line: &str) -> Option<OmpFields> {
    struct Wrap(Option<OmpFields>);
    impl<'de> Deserialize<'de> for Wrap {
        fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
            struct V;
            impl<'de> Visitor<'de> for V {
                type Value = Wrap;
                fn expecting(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
                    f.write_str("json object")
                }
                fn visit_map<A: MapAccess<'de>>(self, mut map: A) -> Result<Self::Value, A::Error> {
                    let mut out = OmpFields::default();
                    while let Some(key) = map.next_key::<String>()? {
                        match key.as_str() {
                            "type" => out.record_type = map.next_value::<MaybeString>()?.0,
                            "id" => out.id = map.next_value::<MaybeString>()?.0,
                            "uuid" => out.uuid = map.next_value::<MaybeString>()?.0,
                            "cwd" => out.cwd = map.next_value::<MaybeString>()?.0,
                            "display" => out.display = map.next_value::<MaybeBool>()?.0,
                            "payload" => out.payload_id = map.next_value::<NestedId>()?.0,
                            "message" => {
                                let meta = map.next_value::<OmpMessageMeta>()?;
                                out.message_role = meta.role;
                                out.message_stop_reason = meta.stop_reason;
                            }
                            _ => {
                                map.next_value::<IgnoredAny>()?;
                            }
                        }
                    }
                    Ok(Wrap(Some(out)))
                }
                fn visit_bool<E>(self, _: bool) -> Result<Self::Value, E> {
                    Ok(Wrap(None))
                }
                fn visit_i64<E>(self, _: i64) -> Result<Self::Value, E> {
                    Ok(Wrap(None))
                }
                fn visit_u64<E>(self, _: u64) -> Result<Self::Value, E> {
                    Ok(Wrap(None))
                }
                fn visit_f64<E>(self, _: f64) -> Result<Self::Value, E> {
                    Ok(Wrap(None))
                }
                fn visit_str<E>(self, _: &str) -> Result<Self::Value, E> {
                    Ok(Wrap(None))
                }
                fn visit_unit<E>(self) -> Result<Self::Value, E> {
                    Ok(Wrap(None))
                }
                fn visit_none<E>(self) -> Result<Self::Value, E> {
                    Ok(Wrap(None))
                }
                fn visit_seq<A: serde::de::SeqAccess<'de>>(
                    self,
                    mut seq: A,
                ) -> Result<Self::Value, A::Error> {
                    while seq.next_element::<IgnoredAny>()?.is_some() {}
                    Ok(Wrap(None))
                }
            }
            deserializer.deserialize_any(V)
        }
    }
    serde_json::from_str::<Wrap>(line).ok().and_then(|w| w.0)
}

#[derive(Default)]
struct GrokFields {
    record_type: Option<String>,
    id: Option<String>,
    uuid: Option<String>,
    payload_id: Option<String>,
    synthetic_reason: Option<String>,
}

fn parse_grok_fields(line: &str) -> Option<GrokFields> {
    struct Wrap(Option<GrokFields>);
    impl<'de> Deserialize<'de> for Wrap {
        fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
            struct V;
            impl<'de> Visitor<'de> for V {
                type Value = Wrap;
                fn expecting(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
                    f.write_str("json object")
                }
                fn visit_map<A: MapAccess<'de>>(self, mut map: A) -> Result<Self::Value, A::Error> {
                    let mut out = GrokFields::default();
                    while let Some(key) = map.next_key::<String>()? {
                        match key.as_str() {
                            "type" => out.record_type = map.next_value::<MaybeString>()?.0,
                            "id" => out.id = map.next_value::<MaybeString>()?.0,
                            "uuid" => out.uuid = map.next_value::<MaybeString>()?.0,
                            "payload" => out.payload_id = map.next_value::<NestedId>()?.0,
                            "synthetic_reason" => {
                                out.synthetic_reason = map.next_value::<MaybeString>()?.0;
                            }
                            _ => {
                                map.next_value::<IgnoredAny>()?;
                            }
                        }
                    }
                    Ok(Wrap(Some(out)))
                }
                fn visit_bool<E>(self, _: bool) -> Result<Self::Value, E> {
                    Ok(Wrap(None))
                }
                fn visit_i64<E>(self, _: i64) -> Result<Self::Value, E> {
                    Ok(Wrap(None))
                }
                fn visit_u64<E>(self, _: u64) -> Result<Self::Value, E> {
                    Ok(Wrap(None))
                }
                fn visit_f64<E>(self, _: f64) -> Result<Self::Value, E> {
                    Ok(Wrap(None))
                }
                fn visit_str<E>(self, _: &str) -> Result<Self::Value, E> {
                    Ok(Wrap(None))
                }
                fn visit_unit<E>(self) -> Result<Self::Value, E> {
                    Ok(Wrap(None))
                }
                fn visit_none<E>(self) -> Result<Self::Value, E> {
                    Ok(Wrap(None))
                }
                fn visit_seq<A: serde::de::SeqAccess<'de>>(
                    self,
                    mut seq: A,
                ) -> Result<Self::Value, A::Error> {
                    while seq.next_element::<IgnoredAny>()?.is_some() {}
                    Ok(Wrap(None))
                }
            }
            deserializer.deserialize_any(V)
        }
    }
    serde_json::from_str::<Wrap>(line).ok().and_then(|w| w.0)
}

struct StepIndex(Option<String>);

impl<'de> Deserialize<'de> for StepIndex {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        struct V;
        impl<'de> Visitor<'de> for V {
            type Value = StepIndex;
            fn expecting(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
                f.write_str("step_index")
            }
            fn visit_u64<E>(self, v: u64) -> Result<Self::Value, E> {
                Ok(StepIndex(Some(v.to_string())))
            }
            fn visit_i64<E>(self, v: i64) -> Result<Self::Value, E> {
                if v >= 0 {
                    Ok(StepIndex(Some(v.to_string())))
                } else {
                    Ok(StepIndex(None))
                }
            }
            fn visit_f64<E>(self, v: f64) -> Result<Self::Value, E> {
                if v.is_finite() && v >= 0.0 && v.fract() == 0.0 {
                    let s = format!("{v:.0}");
                    if s.bytes().all(|b| b.is_ascii_digit()) {
                        return Ok(StepIndex(Some(s)));
                    }
                }
                Ok(StepIndex(None))
            }
            fn visit_str<E>(self, v: &str) -> Result<Self::Value, E> {
                if !v.is_empty() && v.bytes().all(|b| b.is_ascii_digit()) {
                    Ok(StepIndex(Some(v.to_string())))
                } else {
                    Ok(StepIndex(None))
                }
            }
            fn visit_bool<E>(self, _: bool) -> Result<Self::Value, E> {
                Ok(StepIndex(None))
            }
            fn visit_unit<E>(self) -> Result<Self::Value, E> {
                Ok(StepIndex(None))
            }
            fn visit_none<E>(self) -> Result<Self::Value, E> {
                Ok(StepIndex(None))
            }
            fn visit_seq<A: serde::de::SeqAccess<'de>>(
                self,
                mut seq: A,
            ) -> Result<Self::Value, A::Error> {
                while seq.next_element::<IgnoredAny>()?.is_some() {}
                Ok(StepIndex(None))
            }
            fn visit_map<A: MapAccess<'de>>(self, mut map: A) -> Result<Self::Value, A::Error> {
                while map.next_entry::<IgnoredAny, IgnoredAny>()?.is_some() {}
                Ok(StepIndex(None))
            }
        }
        deserializer.deserialize_any(V)
    }
}

#[derive(Default)]
struct AntigravityFields {
    step: Option<String>,
    source: Option<String>,
    record_type: Option<String>,
    content: Option<String>,
}

fn parse_antigravity_fields(line: &str) -> Option<AntigravityFields> {
    struct Wrap(Option<AntigravityFields>);
    impl<'de> Deserialize<'de> for Wrap {
        fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
            struct V;
            impl<'de> Visitor<'de> for V {
                type Value = Wrap;
                fn expecting(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
                    f.write_str("json object")
                }
                fn visit_map<A: MapAccess<'de>>(self, mut map: A) -> Result<Self::Value, A::Error> {
                    let mut out = AntigravityFields::default();
                    while let Some(key) = map.next_key::<String>()? {
                        match key.as_str() {
                            "step_index" => out.step = map.next_value::<StepIndex>()?.0,
                            "source" => out.source = map.next_value::<MaybeString>()?.0,
                            "type" => out.record_type = map.next_value::<MaybeString>()?.0,
                            "content" => out.content = map.next_value::<MaybeString>()?.0,
                            _ => {
                                map.next_value::<IgnoredAny>()?;
                            }
                        }
                    }
                    Ok(Wrap(Some(out)))
                }
                fn visit_bool<E>(self, _: bool) -> Result<Self::Value, E> {
                    Ok(Wrap(None))
                }
                fn visit_i64<E>(self, _: i64) -> Result<Self::Value, E> {
                    Ok(Wrap(None))
                }
                fn visit_u64<E>(self, _: u64) -> Result<Self::Value, E> {
                    Ok(Wrap(None))
                }
                fn visit_f64<E>(self, _: f64) -> Result<Self::Value, E> {
                    Ok(Wrap(None))
                }
                fn visit_str<E>(self, _: &str) -> Result<Self::Value, E> {
                    Ok(Wrap(None))
                }
                fn visit_unit<E>(self) -> Result<Self::Value, E> {
                    Ok(Wrap(None))
                }
                fn visit_none<E>(self) -> Result<Self::Value, E> {
                    Ok(Wrap(None))
                }
                fn visit_seq<A: serde::de::SeqAccess<'de>>(
                    self,
                    mut seq: A,
                ) -> Result<Self::Value, A::Error> {
                    while seq.next_element::<IgnoredAny>()?.is_some() {}
                    Ok(Wrap(None))
                }
            }
            deserializer.deserialize_any(V)
        }
    }
    serde_json::from_str::<Wrap>(line).ok().and_then(|w| w.0)
}
