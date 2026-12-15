use crate::{
    Aggregation, Event, Projection, Provider, UsageError, aggregate,
    aggregation::Accumulator,
    codex_record::{CodexContext, parse_codex_record},
    jsonl::MAX_EVENT_BYTES,
    jsonl::read_records,
    muse_record::{MuseContext, parse_muse_record},
    provider_record::{Attribution, MAX_PARSED_EVENT_BYTES, ParsedUsageEvent},
};
use serde::{Deserialize, Serialize};
use std::{
    collections::HashMap,
    io::{BufRead, Write},
};

const MAX_BATCH_LINES: usize = 2048;
const MAX_BATCH_BYTES: usize = 8 * 1024 * 1024;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Header {
    context: serde_json::Value,
    count: usize,
    partial_tail: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ParsedRow {
    index: usize,
    #[serde(skip_serializing_if = "Option::is_none")]
    line_index: Option<usize>,
    event_key: String,
    timestamp: String,
    cwd: Option<String>,
}

#[derive(Clone, Serialize)]
#[serde(untagged)]
enum Context {
    Codex(CodexContext),
    Muse(MuseContext),
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Batch {
    kind: &'static str,
    context: Context,
    tail_context: Option<Context>,
    events: Vec<ParsedRow>,
    #[serde(skip)]
    header_count: usize,
    #[serde(skip)]
    partial_tail: bool,
    #[serde(skip)]
    count: usize,
    #[serde(skip)]
    input_bytes: usize,
    #[serde(skip)]
    result_bytes: usize,
}

struct Decoder<W> {
    output: W,
    batch: Option<Batch>,
    parsed: Vec<Option<ParsedUsageEvent>>,
    provider: Provider,
    occurrences: HashMap<String, usize>,
}

impl<W: Write> Decoder<W> {
    fn parse(&mut self, line: usize, bytes: &[u8]) -> Result<Option<Event>, UsageError> {
        let invalid = |message: String| UsageError::InvalidLine { line, message };
        if let Some(batch) = &mut self.batch {
            if !bytes.ends_with(b"\n") {
                return Err(invalid("truncated provider batch frame".into()));
            }
            batch.input_bytes += bytes.len();
            if batch.input_bytes > MAX_BATCH_BYTES {
                return Err(invalid("provider batch exceeds 8 MiB".into()));
            }
            if batch.partial_tail && batch.count + 1 == batch.header_count {
                batch.tail_context = Some(batch.context.clone());
            }
            let is_muse = matches!(self.provider, Provider::Muse);
            let events = match &mut batch.context {
                Context::Codex(context) => parse_codex_record(bytes, context).into_iter().collect(),
                Context::Muse(context) => parse_muse_record(bytes, context)?,
            };
            if events.is_empty() && !is_muse {
                self.parsed.push(None);
            }
            for mut event in events {
                if is_muse {
                    let occurrence = self.occurrences.entry(event.event_key.clone()).or_default();
                    event.event_key = format!("{}#{occurrence}", event.event_key);
                    *occurrence += 1;
                }
                batch.result_bytes += event.retained_size();
                if batch.result_bytes > MAX_PARSED_EVENT_BYTES {
                    return Err(invalid("provider batch result exceeds 16 MiB".into()));
                }
                batch.events.push(ParsedRow {
                    index: self.parsed.len(),
                    line_index: is_muse.then_some(batch.count),
                    event_key: event.event_key.clone(),
                    timestamp: event.timestamp.clone(),
                    cwd: event.cwd.clone(),
                });
                self.parsed.push(Some(event));
            }
            batch.count += 1;
            if batch.count == batch.header_count {
                serde_json::to_writer(&mut self.output, batch)
                    .map_err(|e| invalid(e.to_string()))?;
                writeln!(self.output)?;
                self.output.flush()?;
                self.batch = None;
            }
            return Ok(None);
        }
        let prefix = match self.provider {
            Provider::Codex => b"@codex ".as_slice(),
            Provider::Muse => b"@muse ".as_slice(),
            _ => return Err(invalid("provider has no raw parser".into())),
        };
        if let Some(header) = bytes.strip_prefix(prefix) {
            let header: Header =
                serde_json::from_slice(header).map_err(|e| invalid(e.to_string()))?;
            if header.count == 0 || header.count > MAX_BATCH_LINES {
                return Err(invalid("provider batch requires 1..2048 rows".into()));
            }
            let context = match self.provider {
                Provider::Codex => Context::Codex(
                    serde_json::from_value(header.context).map_err(|e| invalid(e.to_string()))?,
                ),
                Provider::Muse => Context::Muse(
                    serde_json::from_value(header.context).map_err(|e| invalid(e.to_string()))?,
                ),
                _ => unreachable!(),
            };
            self.parsed.clear();
            self.batch = Some(Batch {
                kind: if matches!(self.provider, Provider::Muse) {
                    "museBatch"
                } else {
                    "codexBatch"
                },
                context,
                tail_context: None,
                events: Vec::new(),
                header_count: header.count,
                partial_tail: header.partial_tail,
                count: 0,
                input_bytes: 0,
                result_bytes: 0,
            });
            return Ok(None);
        }
        if let Some(raw) = bytes.strip_prefix(b"@attribute ") {
            let attribution: Attribution =
                serde_json::from_slice(raw).map_err(|e| invalid(e.to_string()))?;
            let event = self
                .parsed
                .get_mut(attribution.index)
                .and_then(Option::take)
                .ok_or_else(|| invalid("unknown or already attributed provider record".into()))?;
            return Ok(Some(event.attribute(attribution)));
        }
        let event: Event = serde_json::from_slice(bytes).map_err(|e| invalid(e.to_string()))?;
        event.validate()?;
        Ok(Some(event))
    }
}

/// Long-lived aggregation session for multiplexed hosts; lines may arrive across frames.
pub struct RawUsageSession {
    decoder: Decoder<Vec<u8>>,
    accumulator: Accumulator,
    raw_records: bool,
    line: usize,
    partial: Vec<u8>,
}

impl RawUsageSession {
    pub fn new(
        provider: Provider,
        projection: Projection,
        now_ms: i64,
        locale: &str,
        raw_records: bool,
    ) -> Result<Self, UsageError> {
        if raw_records && !matches!(provider, Provider::Codex | Provider::Muse) {
            return Err(UsageError::InvalidEvent(
                "provider has no raw parser".into(),
            ));
        }
        let accumulator = Accumulator::new(provider, projection, now_ms, locale)?;
        Ok(Self {
            decoder: Decoder {
                output: Vec::new(),
                batch: None,
                parsed: Vec::new(),
                provider,
                occurrences: HashMap::new(),
            },
            accumulator,
            raw_records,
            line: 0,
            partial: Vec::new(),
        })
    }

    fn process_line(&mut self, line: usize, bytes: &[u8]) -> Result<(), UsageError> {
        if self.raw_records {
            let event = self
                .decoder
                .parse(line, bytes)
                .map_err(|error| line_error(line, error))?;
            if let Some(event) = event {
                self.accumulator.add::<false>(event)?;
            }
            return Ok(());
        }
        let event: Event =
            serde_json::from_slice(bytes).map_err(|error| UsageError::InvalidLine {
                line,
                message: error.to_string(),
            })?;
        event.validate()?;
        self.accumulator.add::<false>(event)?;
        Ok(())
    }

    /// Consumes newline-terminated frames and returns any batch response emitted.
    pub fn feed(&mut self, mut bytes: &[u8]) -> Result<Vec<u8>, UsageError> {
        while !bytes.is_empty() {
            if let Some(position) = memchr::memchr(b'\n', bytes) {
                let take = position + 1;
                if self.partial.len() + take > MAX_EVENT_BYTES {
                    return Err(UsageError::InvalidLine {
                        line: self.line + 1,
                        message: "record exceeds the 8 MiB limit".into(),
                    });
                }
                let line = self.line + 1;
                if self.partial.is_empty() {
                    self.process_line(line, &bytes[..take])?;
                } else {
                    self.partial.extend_from_slice(&bytes[..take]);
                    let buffered = std::mem::take(&mut self.partial);
                    self.process_line(line, &buffered)?;
                }
                self.line = line;
                bytes = &bytes[take..];
            } else {
                if self.partial.len() + bytes.len() > MAX_EVENT_BYTES {
                    return Err(UsageError::InvalidLine {
                        line: self.line + 1,
                        message: "record exceeds the 8 MiB limit".into(),
                    });
                }
                self.partial.extend_from_slice(bytes);
                break;
            }
        }
        Ok(std::mem::take(&mut self.decoder.output))
    }

    pub fn finish(mut self) -> Result<(Aggregation, Vec<u8>), UsageError> {
        if !self.partial.is_empty() {
            let line = self.line + 1;
            let buffered = std::mem::take(&mut self.partial);
            self.process_line(line, &buffered)?;
            self.line = line;
        }
        if self.raw_records && self.decoder.batch.is_some() {
            return Err(UsageError::InvalidEvent(
                "provider input ended inside a batch".into(),
            ));
        }
        let output = std::mem::take(&mut self.decoder.output);
        if !output.is_empty() {
            return Err(UsageError::InvalidEvent(
                "unexpected usage output before finalization".into(),
            ));
        }
        Ok((self.accumulator.finish(), output))
    }
}

fn line_error(line: usize, error: UsageError) -> UsageError {
    match error {
        UsageError::InvalidLine { message, .. } => UsageError::InvalidLine { line, message },
        other => other,
    }
}

/// Raw batches and attributed events share the same process and aggregation state.
pub fn aggregate_raw_records<R: BufRead, W: Write>(
    reader: R,
    output: W,
    provider: Provider,
    projection: Projection,
    now_ms: i64,
    locale: &str,
) -> Result<Aggregation, UsageError> {
    let mut decoder = Decoder {
        output,
        batch: None,
        parsed: Vec::new(),
        provider,
        occurrences: HashMap::new(),
    };
    let events = read_records(reader, |line, bytes| decoder.parse(line, bytes))
        .filter_map(Result::transpose);
    let result = aggregate(events, provider, projection, now_ms, locale)?;
    if decoder.batch.is_some() {
        return Err(UsageError::InvalidEvent(
            "provider input ended inside a batch".into(),
        ));
    }
    Ok(result)
}
