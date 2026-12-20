use crate::{
    HistoryError,
    provider_history::{
        ProviderConfig, ProviderHistoryEvent, ProviderStreamProcessor, ProviderSummary,
    },
};
use serde::Serialize;
use std::io::{BufRead, Read, Write};

const MAX_COMMAND_BYTES: usize = 64 * 1024;
const MAX_CHUNK_BYTES: usize = 1024 * 1024;

#[derive(Serialize)]
#[serde(tag = "kind")]
enum ProviderResponse {
    #[serde(rename = "providerBatch")]
    Batch {
        events: Vec<ProviderHistoryEvent>,
        more: bool,
        #[serde(skip_serializing_if = "Option::is_none")]
        summary: Option<ProviderSummary>,
    },
    #[serde(rename = "providerError")]
    Error { message: String },
    #[serde(rename = "providerDone")]
    Done {
        #[serde(flatten)]
        summary: ProviderSummary,
    },
}

pub fn serve_provider_history<R: BufRead, W: Write>(
    mut input: R,
    mut output: W,
) -> Result<(), HistoryError> {
    let mut header_buf = Vec::new();
    let mut chunk_buf = Vec::new();
    let mut processor: Option<ProviderStreamProcessor> = None;
    let mut finished_summary: Option<ProviderSummary> = None;

    loop {
        header_buf.clear();
        let count = input
            .by_ref()
            .take((MAX_COMMAND_BYTES + 1) as u64)
            .read_until(b'\n', &mut header_buf)?;
        if count == 0 {
            let Some(summary) = finished_summary else {
                return Err(HistoryError::Invalid(
                    "Provider history input ended before @eof".into(),
                ));
            };
            if processor.is_some() {
                return Err(HistoryError::Invalid(
                    "Provider history input ended with undrained events".into(),
                ));
            }
            write_response(&mut output, &ProviderResponse::Done { summary })?;
            return Ok(());
        }
        if count > MAX_COMMAND_BYTES || !header_buf.ends_with(b"\n") {
            return Err(HistoryError::Invalid(
                "Invalid provider history command header".into(),
            ));
        }
        let command = std::str::from_utf8(&header_buf)
            .map_err(|_| {
                HistoryError::Invalid("Invalid provider history command encoding".into())
            })?
            .trim_end_matches('\n');

        if let Some(rest) = command.strip_prefix("@start ") {
            if processor.is_some() || finished_summary.is_some() {
                return Err(HistoryError::Invalid(
                    "Unexpected @start while provider stream is already active".into(),
                ));
            }
            let config: ProviderConfig = serde_json::from_str(rest)?;
            match ProviderStreamProcessor::new(config) {
                Ok(proc) => processor = Some(proc),
                Err(message) => {
                    write_response(&mut output, &ProviderResponse::Error { message })?;
                }
            }
            continue;
        }

        if let Some(rest) = command.strip_prefix("@chunk ") {
            let len = parse_chunk_len(rest)?;
            read_chunk(&mut input, &mut chunk_buf, len)?;
            let Some(proc) = processor.as_mut() else {
                return Err(HistoryError::Invalid(
                    "Unexpected @chunk without active provider stream".into(),
                ));
            };
            match proc.push_chunk(&chunk_buf) {
                Ok(()) => {
                    let (events, more) = proc.drain_page();
                    write_response(
                        &mut output,
                        &ProviderResponse::Batch {
                            events,
                            more,
                            summary: None,
                        },
                    )?;
                }
                Err(message) => {
                    processor = None;
                    write_response(&mut output, &ProviderResponse::Error { message })?;
                }
            }
            continue;
        }

        if command == "@next" {
            let Some(proc) = processor.as_mut() else {
                return Err(HistoryError::Invalid(
                    "Unexpected @next without active provider stream".into(),
                ));
            };
            let (events, more) = proc.drain_page();
            let summary = if !more {
                if let Some(done) = finished_summary.clone() {
                    processor = None;
                    Some(done)
                } else {
                    None
                }
            } else {
                None
            };
            write_response(
                &mut output,
                &ProviderResponse::Batch {
                    events,
                    more,
                    summary,
                },
            )?;
            continue;
        }

        if command == "@eof" {
            let Some(proc) = processor.as_mut() else {
                return Err(HistoryError::Invalid(
                    "Unexpected @eof without active provider stream".into(),
                ));
            };
            match proc.finish() {
                Ok(summary) => {
                    finished_summary = Some(summary.clone());
                    let (events, more) = proc.drain_page();
                    let out_summary = if !more {
                        processor = None;
                        Some(summary)
                    } else {
                        None
                    };
                    write_response(
                        &mut output,
                        &ProviderResponse::Batch {
                            events,
                            more,
                            summary: out_summary,
                        },
                    )?;
                }
                Err(message) => {
                    processor = None;
                    write_response(&mut output, &ProviderResponse::Error { message })?;
                }
            }
            continue;
        }

        return Err(HistoryError::Invalid(format!(
            "Unsupported provider history command: {command}"
        )));
    }
}

fn parse_chunk_len(rest: &str) -> Result<usize, HistoryError> {
    let len = rest
        .parse::<usize>()
        .map_err(|_| HistoryError::Invalid("Invalid provider chunk length".into()))?;
    if len > MAX_CHUNK_BYTES {
        return Err(HistoryError::Invalid(
            "Provider chunk length exceeds protocol limit".into(),
        ));
    }
    Ok(len)
}

fn read_chunk<R: BufRead>(
    input: &mut R,
    buf: &mut Vec<u8>,
    len: usize,
) -> Result<(), HistoryError> {
    buf.resize(len, 0);
    input.read_exact(buf)?;
    let mut newline = [0u8; 1];
    input.read_exact(&mut newline)?;
    if newline[0] != b'\n' {
        return Err(HistoryError::Invalid(
            "Missing newline terminator after provider chunk payload".into(),
        ));
    }
    Ok(())
}

fn write_response<W: Write>(
    output: &mut W,
    response: &ProviderResponse,
) -> Result<(), HistoryError> {
    serde_json::to_writer(&mut *output, response)?;
    output.write_all(b"\n")?;
    output.flush()?;
    Ok(())
}
