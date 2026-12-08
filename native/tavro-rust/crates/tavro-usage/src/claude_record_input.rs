use crate::{
    UsageError,
    claude_record::{ClaudeTurn, parse_claude_record},
    jsonl::read_records,
};
use serde::{Serialize, Serializer, ser::SerializeSeq};
use std::{collections::HashMap, io::BufRead};

const MAX_RETAINED_BYTES: usize = 256 * 1024 * 1024;

#[derive(Serialize)]
#[serde(rename_all = "camelCase", tag = "kind", rename = "claudeRecords")]
pub struct ClaudeRecords {
    #[serde(serialize_with = "compact_turns")]
    pub turns: Vec<ClaudeTurn>,
    pub partial_tail_produced_turn: bool,
    pub line_count: usize,
    pub committed_line_count: usize,
    pub bytes_read: usize,
    pub parsed_bytes: usize,
}

fn compact_turns<S: Serializer>(turns: &[ClaudeTurn], serializer: S) -> Result<S::Ok, S::Error> {
    let mut rows = serializer.serialize_seq(Some(turns.len()))?;
    for turn in turns {
        rows.serialize_element(&(
            &turn.session_id,
            &turn.timestamp,
            &turn.model,
            &turn.cwd,
            &turn.git_branch,
            &turn.dedupe_key,
            turn.input_tokens,
            turn.output_tokens,
            turn.cache_read_tokens,
            turn.cache_write_tokens,
            turn.cache_write_1h_tokens,
        ))?;
    }
    rows.end()
}

/// Keep first metadata and column-wise streaming maxima from one pinned file range.
pub fn parse_claude_records<R: BufRead>(
    reader: R,
    fallback: &str,
) -> Result<ClaudeRecords, UsageError> {
    let mut result = ClaudeRecords {
        turns: Vec::new(),
        partial_tail_produced_turn: false,
        line_count: 0,
        committed_line_count: 0,
        bytes_read: 0,
        parsed_bytes: 0,
    };
    let mut indices = HashMap::<String, usize>::new();
    let mut retained_bytes = 0;
    for status in read_records(reader, |line, bytes| {
        result.line_count = line;
        result.bytes_read += bytes.len();
        let turn = parse_claude_record(bytes, fallback)?;
        if bytes.ends_with(b"\n") {
            result.committed_line_count = line;
            result.parsed_bytes = result.bytes_read;
        } else {
            result.partial_tail_produced_turn = turn.is_some();
        }
        if let Some(turn) = turn {
            if let Some(index) = turn.dedupe_key.as_ref().and_then(|key| indices.get(key)) {
                result.turns[*index].increase(&turn);
            } else {
                retained_bytes += turn.retained_size();
                if retained_bytes > MAX_RETAINED_BYTES {
                    return Err(UsageError::InvalidLine {
                        line,
                        message: "Claude retained turns exceed 256 MiB".into(),
                    });
                }
                if let Some(key) = &turn.dedupe_key {
                    indices.insert(key.clone(), result.turns.len());
                }
                result.turns.push(turn);
            }
        }
        Ok(())
    }) {
        status?;
    }
    Ok(result)
}
