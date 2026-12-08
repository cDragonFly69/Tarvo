use crate::{HistoryError, pi_branch::PiBranch};
use std::io::{BufRead, Read, Write};

const MAX_HEADER_BYTES: usize = 128;
const MAX_RECORD_BYTES: usize = 16 * 1024 * 1024;
const MAX_ID_BYTES: usize = 64 * 1024;
const MAX_SAFE_INTEGER: u64 = 9_007_199_254_740_991;

pub fn serve_pi_history<R: BufRead, W: Write>(
    mut input: R,
    mut output: W,
) -> Result<(), HistoryError> {
    let mut branch = PiBranch::new()?;
    let mut header = Vec::new();
    loop {
        header.clear();
        let count = input
            .by_ref()
            .take((MAX_HEADER_BYTES + 1) as u64)
            .read_until(b'\n', &mut header)?;
        if count == 0 {
            if !branch.complete() {
                return Err(HistoryError::Invalid(
                    "Pi history input ended before projection completed".into(),
                ));
            }
            output.write_all(b"{\"kind\":\"piHistoryDone\"}\n")?;
            output.flush()?;
            return Ok(());
        }
        if count > MAX_HEADER_BYTES || !header.ends_with(b"\n") {
            return Err(HistoryError::Invalid(
                "Invalid Pi history command header".into(),
            ));
        }
        let command = std::str::from_utf8(&header)
            .map_err(|_| HistoryError::Invalid("Invalid Pi history command encoding".into()))?;
        if command == "@project\n" || command == "@next\n" {
            if command == "@project\n" {
                branch.project()?;
            }
            serde_json::to_writer(&mut output, &branch.next()?)?;
            output.write_all(b"\n")?;
            output.flush()?;
            continue;
        }
        let fields: Vec<_> = command.trim_end_matches('\n').split(' ').collect();
        if fields.len() != 4 || fields[0] != "@record" {
            return Err(HistoryError::Invalid("Unknown Pi history command".into()));
        }
        let line_index = integer(fields[1], MAX_SAFE_INTEGER)?;
        let id_bytes = integer(fields[2], MAX_ID_BYTES as u64)? as usize;
        let line_bytes = integer(fields[3], MAX_RECORD_BYTES as u64)? as usize;
        let fallback_id = text(&mut input, id_bytes)?;
        let line = text(&mut input, line_bytes)?;
        branch.record(&line, &fallback_id, line_index)?;
    }
}

fn integer(value: &str, max: u64) -> Result<u64, HistoryError> {
    value
        .parse::<u64>()
        .ok()
        .filter(|number| *number <= max)
        .ok_or_else(|| HistoryError::Invalid("Invalid Pi history length or line index".into()))
}

fn text<R: Read>(input: &mut R, length: usize) -> Result<String, HistoryError> {
    let mut bytes = vec![0; length];
    input.read_exact(&mut bytes)?;
    String::from_utf8(bytes)
        .map_err(|_| HistoryError::Invalid("Invalid Pi history record encoding".into()))
}
