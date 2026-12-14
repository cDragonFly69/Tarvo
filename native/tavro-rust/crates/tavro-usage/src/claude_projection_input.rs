use crate::{
    UsageError,
    claude_projection::{ClaudeProjection, HostProjection, project},
    claude_projection_rows::invalid,
    claude_record_input::{ClaudeRecords, parse_claude_records},
    jsonl::read_records,
};
use serde::Serialize;
use std::{
    collections::HashSet,
    io::{BufRead, Cursor, Read, Write},
};

const MAX_CONTEXT_BYTES: usize = 256 * 1024 * 1024;
const MAX_PROJECTION_INPUT_BYTES: usize = 256 * 1024 * 1024;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Input<'a> {
    kind: &'static str,
    keys: Vec<&'a str>,
    timestamps: Vec<&'a str>,
    cwds: Vec<Option<&'a str>>,
    models: Vec<Option<&'a str>>,
    partial_tail_produced_turn: bool,
    line_count: usize,
    committed_line_count: usize,
    bytes_read: usize,
    parsed_bytes: usize,
}

fn input(records: &ClaudeRecords) -> Input<'_> {
    let mut timestamps = HashSet::new();
    let mut cwds = HashSet::new();
    let mut models = HashSet::new();
    Input {
        kind: "claudeProjectionInput",
        keys: records
            .turns
            .iter()
            .filter_map(|v| v.dedupe_key.as_deref())
            .collect(),
        timestamps: records
            .turns
            .iter()
            .map(|v| v.timestamp.as_str())
            .filter(|v| timestamps.insert(*v))
            .collect(),
        cwds: records
            .turns
            .iter()
            .map(|v| v.cwd.as_deref())
            .filter(|v| cwds.insert(*v))
            .collect(),
        models: records
            .turns
            .iter()
            .map(|v| v.model.as_deref())
            .filter(|v| models.insert(*v))
            .collect(),
        partial_tail_produced_turn: records.partial_tail_produced_turn,
        line_count: records.line_count,
        committed_line_count: records.committed_line_count,
        bytes_read: records.bytes_read,
        parsed_bytes: records.parsed_bytes,
    }
}

fn control(reader: &mut impl BufRead) -> Result<String, UsageError> {
    read_records(reader, |_, bytes| {
        if !bytes.ends_with(b"\n") {
            return Err(invalid("truncated control frame"));
        }
        std::str::from_utf8(bytes)
            .map(String::from)
            .map_err(|_| invalid("non-UTF8 control frame"))
    })
    .next()
    .transpose()?
    .ok_or_else(|| invalid("missing control frame"))
}

/// Streaming session used by the multiplexed resident service; the host supplies chunks and attribution.
pub struct ClaudeProjectionSession {
    fallback: String,
    locale: String,
    expected_bytes: u64,
    raw: Vec<u8>,
    records: Option<ClaudeRecords>,
}

impl ClaudeProjectionSession {
    pub fn new(
        fallback: String,
        input_bytes: u64,
        locale: String,
    ) -> Result<Self, UsageError> {
        if input_bytes > MAX_PROJECTION_INPUT_BYTES as u64 {
            return Err(invalid("Claude projection input exceeds 256 MiB"));
        }
        Ok(Self {
            fallback,
            locale,
            expected_bytes: input_bytes,
            raw: Vec::new(),
            records: None,
        })
    }

    pub fn write(&mut self, chunk: &[u8]) -> Result<(), UsageError> {
        if self.records.is_some() {
            return Err(invalid("Claude projection input was already prepared"));
        }
        let next = self
            .raw
            .len()
            .checked_add(chunk.len())
            .ok_or_else(|| invalid("Claude projection input exceeds 256 MiB"))?;
        if next as u64 > self.expected_bytes {
            return Err(invalid("Claude projection input exceeds expected byte length"));
        }
        self.raw.extend_from_slice(chunk);
        Ok(())
    }

    pub fn prepare(&mut self) -> Result<Vec<u8>, UsageError> {
        if self.records.is_some() {
            return Err(invalid("Claude projection input was already prepared"));
        }
        if self.raw.len() as u64 != self.expected_bytes {
            return Err(invalid("truncated snapshot range"));
        }
        let records = parse_claude_records(Cursor::new(&self.raw), &self.fallback)?;
        if records.bytes_read as u64 != self.expected_bytes {
            return Err(invalid("truncated snapshot range"));
        }
        let serialized =
            serde_json::to_vec(&input(&records)).map_err(|e| invalid(&e.to_string()))?;
        self.records = Some(records);
        self.raw = Vec::new();
        Ok(serialized)
    }

    pub fn project(&mut self, context: &[u8]) -> Result<Vec<u8>, UsageError> {
        let records = self
            .records
            .take()
            .ok_or_else(|| invalid("expected @prepare before @project"))?;
        if context.is_empty() || context.len() > MAX_CONTEXT_BYTES {
            return Err(invalid("projection context requires 1..256 MiB bytes"));
        }
        let host: HostProjection =
            serde_json::from_slice(context).map_err(|e| invalid(&e.to_string()))?;
        let projection = project(records.turns, host, &self.locale)?;
        serde_json::to_vec(&projection).map_err(|e| invalid(&e.to_string()))
    }
}

/// Raw records stay in this process while the host supplies ownership and attribution.
pub fn project_claude_input(
    mut reader: impl BufRead,
    mut output: impl Write,
    bytes: u64,
    fallback: &str,
    locale: &str,
) -> Result<ClaudeProjection, UsageError> {
    let records = parse_claude_records((&mut reader).take(bytes), fallback)?;
    if records.bytes_read as u64 != bytes {
        return Err(invalid("truncated snapshot range"));
    }
    if control(&mut reader)? != "@prepare\n" {
        return Err(invalid("expected @prepare"));
    }
    serde_json::to_writer(&mut output, &input(&records)).map_err(|e| invalid(&e.to_string()))?;
    writeln!(output)?;
    output.flush()?;
    let header = control(&mut reader)?;
    let count: usize = header
        .strip_prefix("@project ")
        .and_then(|s| s.strip_suffix('\n'))
        .and_then(|s| s.parse().ok())
        .filter(|&n| n > 0 && n <= MAX_CONTEXT_BYTES)
        .ok_or_else(|| invalid("projection context requires 1..256 MiB bytes"))?;
    let mut context = vec![0; count];
    reader.read_exact(&mut context)?;
    let host: HostProjection =
        serde_json::from_slice(&context).map_err(|e| invalid(&e.to_string()))?;
    drop(context);
    if !reader.fill_buf()?.is_empty() {
        return Err(invalid("unexpected input after projection context"));
    }
    project(records.turns, host, locale)
}
