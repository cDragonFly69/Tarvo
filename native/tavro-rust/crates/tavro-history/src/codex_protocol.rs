use crate::{
    HistoryError,
    codex_history::{
        CodexHistoryEvent, HeaderInspector, HeaderResult, LONE_SURROGATE_SENTINEL, SegmentConfig,
        SegmentProcessor,
    },
};
use serde::Serialize;
use std::io::{BufRead, Read, Write};

const MAX_COMMAND_BYTES: usize = 64 * 1024;
const MAX_CHUNK_BYTES: usize = 1024 * 1024;

#[derive(Serialize)]
#[serde(tag = "kind")]
enum CodexResponse {
    #[serde(rename = "codexHeaderNeedMore")]
    HeaderNeedMore,
    #[serde(rename = "codexHeader")]
    Header {
        #[serde(flatten)]
        header: HeaderResult,
    },
    #[serde(rename = "codexBatch")]
    Batch {
        events: Vec<CodexHistoryEvent>,
        more: bool,
        #[serde(rename = "segmentBytes", skip_serializing_if = "Option::is_none")]
        segment_bytes: Option<u64>,
    },
    #[serde(rename = "codexError")]
    Error {
        message: String,
    },
    #[serde(rename = "codexHistoryDone")]
    HistoryDone {
        #[serde(rename = "totalBytes")]
        total_bytes: u64,
    },
}

pub fn serve_codex_history<R: BufRead, W: Write>(
    mut input: R,
    mut output: W,
) -> Result<(), HistoryError> {
    let mut header_buf = Vec::new();
    let mut chunk_buf = Vec::new();
    let mut active_header: Option<HeaderInspector> = None;
    let mut active_segment: Option<SegmentProcessor> = None;
    let mut visit_index = 0u64;
    let mut total_bytes = 0u64;

    loop {
        header_buf.clear();
        let count = input
            .by_ref()
            .take((MAX_COMMAND_BYTES + 1) as u64)
            .read_until(b'\n', &mut header_buf)?;
        if count == 0 {
            if active_header.is_some() || active_segment.is_some() {
                return Err(HistoryError::Invalid(
                    "Codex history input ended with an incomplete segment or header".into(),
                ));
            }
            write_response(&mut output, &CodexResponse::HistoryDone { total_bytes })?;
            return Ok(());
        }
        if count > MAX_COMMAND_BYTES || !header_buf.ends_with(b"\n") {
            return Err(HistoryError::Invalid(
                "Invalid Codex history command header".into(),
            ));
        }
        let command = std::str::from_utf8(&header_buf)
            .map_err(|_| HistoryError::Invalid("Invalid Codex history command encoding".into()))?
            .trim_end_matches('\n');

        if let Some(rest) = command.strip_prefix("@header_start ") {
            if active_header.is_some() || active_segment.is_some() {
                return Err(HistoryError::Invalid(
                    "Unexpected @header_start while another operation is active".into(),
                ));
            }
            let has_end = match rest {
                "0" => false,
                "1" => true,
                _ => {
                    return Err(HistoryError::Invalid(
                        "Invalid @header_start flag".into(),
                    ));
                }
            };
            active_header = Some(HeaderInspector::new(has_end));
            continue;
        }

        if let Some(rest) = command.strip_prefix("@header_chunk ") {
            let len = parse_chunk_len(rest)?;
            read_chunk(&mut input, &mut chunk_buf, len)?;
            let Some(inspector) = active_header.as_mut() else {
                return Err(HistoryError::Invalid(
                    "Unexpected @header_chunk without active header".into(),
                ));
            };
            match inspector.push_chunk(&chunk_buf) {
                Ok(Some(header)) => {
                    active_header = None;
                    write_response(&mut output, &CodexResponse::Header { header })?;
                }
                Ok(None) => {
                    write_response(&mut output, &CodexResponse::HeaderNeedMore)?;
                }
                Err(message) => {
                    active_header = None;
                    write_response(&mut output, &CodexResponse::Error { message })?;
                }
            }
            continue;
        }

        if command == "@header_eof" {
            let Some(mut inspector) = active_header.take() else {
                return Err(HistoryError::Invalid(
                    "Unexpected @header_eof without active header".into(),
                ));
            };
            match inspector.finish() {
                Ok(header) => {
                    write_response(&mut output, &CodexResponse::Header { header })?;
                }
                Err(message) => {
                    write_response(&mut output, &CodexResponse::Error { message })?;
                }
            }
            continue;
        }

        if let Some(rest) = command.strip_prefix("@segment_start ") {
            if active_header.is_some() || active_segment.is_some() {
                return Err(HistoryError::Invalid(
                    "Unexpected @segment_start while another operation is active".into(),
                ));
            }
            let config: SegmentConfig = serde_json::from_str(rest)?;
            active_segment = Some(SegmentProcessor::new(config, visit_index));
            continue;
        }

        if let Some(rest) = command.strip_prefix("@segment_chunk ") {
            let len = parse_chunk_len(rest)?;
            read_chunk(&mut input, &mut chunk_buf, len)?;
            let Some(processor) = active_segment.as_mut() else {
                return Err(HistoryError::Invalid(
                    "Unexpected @segment_chunk without active segment".into(),
                ));
            };
            match processor.push_chunk(&chunk_buf) {
                Ok(()) => {
                    let (events, more) = processor.drain_page();
                    write_response(
                        &mut output,
                        &CodexResponse::Batch {
                            events,
                            more,
                            segment_bytes: None,
                        },
                    )?;
                }
                Err(message) => {
                    active_segment = None;
                    write_response(&mut output, &CodexResponse::Error { message })?;
                }
            }
            continue;
        }

        if command == "@segment_next" {
            let Some(processor) = active_segment.as_mut() else {
                return Err(HistoryError::Invalid(
                    "Unexpected @segment_next without active segment".into(),
                ));
            };
            let (events, more) = processor.drain_page();
            write_response(
                &mut output,
                &CodexResponse::Batch {
                    events,
                    more,
                    segment_bytes: None,
                },
            )?;
            continue;
        }

        if command == "@segment_end" {
            let Some(processor) = active_segment.as_mut() else {
                return Err(HistoryError::Invalid(
                    "Unexpected @segment_end without active segment".into(),
                ));
            };
            match processor.finish() {
                Ok(segment_bytes) => {
                    total_bytes = total_bytes.saturating_add(segment_bytes);
                    visit_index = processor.next_visit_index();
                    let (events, more) = processor.drain_page();
                    if !more {
                        active_segment = None;
                    }
                    write_response(
                        &mut output,
                        &CodexResponse::Batch {
                            events,
                            more,
                            segment_bytes: Some(segment_bytes),
                        },
                    )?;
                }
                Err(message) => {
                    active_segment = None;
                    write_response(&mut output, &CodexResponse::Error { message })?;
                }
            }
            continue;
        }

        if command == "@segment_drain_done" {
            let Some(processor) = active_segment.as_mut() else {
                return Err(HistoryError::Invalid(
                    "Unexpected @segment_drain_done without active segment".into(),
                ));
            };
            let (events, more) = processor.drain_page();
            if !more {
                active_segment = None;
            }
            write_response(
                &mut output,
                &CodexResponse::Batch {
                    events,
                    more,
                    segment_bytes: None,
                },
            )?;
            continue;
        }

        return Err(HistoryError::Invalid(
            "Unknown Codex history command".into(),
        ));
    }
}

fn parse_chunk_len(value: &str) -> Result<usize, HistoryError> {
    value
        .parse::<usize>()
        .ok()
        .filter(|length| *length <= MAX_CHUNK_BYTES)
        .ok_or_else(|| HistoryError::Invalid("Invalid Codex history chunk length".into()))
}

fn read_chunk<R: Read>(
    input: &mut R,
    buf: &mut Vec<u8>,
    len: usize,
) -> Result<(), HistoryError> {
    buf.resize(len, 0);
    input.read_exact(buf)?;
    Ok(())
}

fn write_json_string_with_surrogates<W: Write>(
    output: &mut W,
    value: &str,
) -> Result<(), HistoryError> {
    output.write_all(b"\"")?;
    let mut chars = value.chars();
    while let Some(ch) = chars.next() {
        if ch == LONE_SURROGATE_SENTINEL {
            match chars.next() {
                Some(LONE_SURROGATE_SENTINEL) => output.write_all(b"\\ue000")?,
                Some(h0) => {
                    let rest: [Option<char>; 3] = [chars.next(), chars.next(), chars.next()];
                    if let [Some(h1), Some(h2), Some(h3)] = rest {
                        write!(output, "\\u{h0}{h1}{h2}{h3}")?;
                    }
                }
                None => {}
            }
            continue;
        }
        match ch {
            '"' => output.write_all(b"\\\"")?,
            '\\' => output.write_all(b"\\\\")?,
            '\x08' => output.write_all(b"\\b")?,
            '\x0c' => output.write_all(b"\\f")?,
            '\n' => output.write_all(b"\\n")?,
            '\r' => output.write_all(b"\\r")?,
            '\t' => output.write_all(b"\\t")?,
            c if (c as u32) < 0x20 => write!(output, "\\u{:04x}", c as u32)?,
            c => {
                let mut buf = [0u8; 4];
                output.write_all(c.encode_utf8(&mut buf).as_bytes())?;
            }
        }
    }
    output.write_all(b"\"")?;
    Ok(())
}

fn write_event_with_surrogates<W: Write>(
    output: &mut W,
    event: &CodexHistoryEvent,
) -> Result<(), HistoryError> {
    if !event.has_encoded_surrogates {
        serde_json::to_writer(&mut *output, event)?;
        return Ok(());
    }
    output.write_all(b"{\"line\":")?;
    serde_json::to_writer(&mut *output, &event.line)?;
    write!(
        output,
        ",\"offset\":{},\"ordinal\":{},\"recordId\":",
        event.offset, event.ordinal
    )?;
    write_json_string_with_surrogates(output, &event.record_id)?;
    write!(
        output,
        ",\"emitRecord\":{},\"emitVisit\":{},\"visitIndex\":",
        event.emit_record, event.emit_visit
    )?;
    serde_json::to_writer(&mut *output, &event.visit_index)?;
    output.write_all(b"}")?;
    Ok(())
}

fn write_response<W: Write>(output: &mut W, response: &CodexResponse) -> Result<(), HistoryError> {
    if let CodexResponse::Batch {
        events,
        more,
        segment_bytes,
    } = response
        && events.iter().any(|event| event.has_encoded_surrogates)
    {
        output.write_all(b"{\"kind\":\"codexBatch\",\"events\":[")?;
        for (idx, event) in events.iter().enumerate() {
            if idx > 0 {
                output.write_all(b",")?;
            }
            write_event_with_surrogates(output, event)?;
        }
        write!(output, "],\"more\":{more}")?;
        if let Some(bytes) = segment_bytes {
            write!(output, ",\"segmentBytes\":{bytes}")?;
        }
        output.write_all(b"}\n")?;
        output.flush()?;
        return Ok(());
    }
    serde_json::to_writer(&mut *output, response)?;
    output.write_all(b"\n")?;
    output.flush()?;
    Ok(())
}
