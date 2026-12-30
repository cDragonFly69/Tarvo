use crate::{
    Aggregation, Projection, Provider, UsageError,
    aggregation::Accumulator,
    jsonl::read_records,
    opencode_record::parse_row,
    opencode_schema::Schema,
    provider_record::{Attribution, MAX_PARSED_EVENT_BYTES, ParsedUsageEvent},
};
use rusqlite::{Connection, OpenFlags};
use serde::Serialize;
use std::{
    collections::HashSet,
    io::{BufRead, Write},
    path::Path,
    time::Duration,
};

const TARGET_BATCH_BYTES: usize = 128 * 1024;
const MAX_BATCH_EVENTS: usize = 2048;

enum Control {
    Next,
    Attribute(Attribution),
}

fn control(line: usize, raw: &[u8]) -> Result<Control, UsageError> {
    let invalid = |message: &str| UsageError::InvalidLine {
        line,
        message: message.into(),
    };
    if !raw.ends_with(b"\n") {
        return Err(invalid("truncated OpenCode control frame"));
    }
    if raw == b"@next\n" {
        return Ok(Control::Next);
    }
    if let Some(raw) = raw.strip_prefix(b"@attribute ") {
        return serde_json::from_slice(raw)
            .map(Control::Attribute)
            .map_err(|error| invalid(&error.to_string()));
    }
    Err(invalid("expected OpenCode @next or @attribute frame"))
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Identity<'a> {
    index: usize,
    session_id: &'a str,
    timestamp: &'a str,
    cwd: Option<&'a str>,
}

#[derive(Serialize)]
struct Batch<'a> {
    kind: &'static str,
    done: bool,
    events: Vec<Identity<'a>>,
}

struct Scan<I, W> {
    input: I,
    output: W,
    accumulator: Accumulator,
    pending: Vec<Option<ParsedUsageEvent>>,
    bytes: usize,
    messages: bool,
}

impl<I: Iterator<Item = Result<Control, UsageError>>, W: Write> Scan<I, W> {
    fn push(&mut self, event: ParsedUsageEvent) -> Result<(), UsageError> {
        let bytes = event.retained_size();
        if bytes > MAX_PARSED_EVENT_BYTES {
            return Err(UsageError::InvalidEvent(
                "OpenCode event exceeds 16 MiB".into(),
            ));
        }
        if self.pending.len() == MAX_BATCH_EVENTS || self.bytes + bytes > TARGET_BATCH_BYTES {
            self.flush()?;
        }
        self.pending.push(Some(event));
        self.bytes += bytes;
        Ok(())
    }

    fn flush(&mut self) -> Result<(), UsageError> {
        if self.pending.is_empty() {
            return Ok(());
        }
        let events = self
            .pending
            .iter()
            .enumerate()
            .filter_map(|(index, event)| {
                event.as_ref().map(|event| Identity {
                    index,
                    session_id: &event.session_id,
                    timestamp: &event.timestamp,
                    cwd: event.cwd.as_deref(),
                })
            })
            .collect();
        serde_json::to_writer(
            &mut self.output,
            &Batch {
                kind: "opencodeBatch",
                done: false,
                events,
            },
        )
        .map_err(|error| UsageError::InvalidEvent(error.to_string()))?;
        writeln!(self.output)?;
        self.output.flush()?;
        loop {
            match self.input.next().transpose()? {
                Some(Control::Next) => break,
                Some(Control::Attribute(attribution)) => {
                    let event = self
                        .pending
                        .get_mut(attribution.index)
                        .and_then(Option::take)
                        .ok_or_else(|| {
                            UsageError::InvalidEvent(
                                "unknown or already attributed OpenCode record".into(),
                            )
                        })?;
                    let event = event.attribute(attribution);
                    if self.messages {
                        self.accumulator.add::<true>(event)?;
                    } else {
                        self.accumulator.add::<false>(event)?;
                    }
                }
                None => {
                    return Err(UsageError::InvalidEvent(
                        "OpenCode input ended before batch acknowledgement".into(),
                    ));
                }
            }
        }
        self.pending.clear();
        self.bytes = 0;
        Ok(())
    }
}

/// All schema probes and both generations are read from one read-only SQLite snapshot.
pub fn aggregate_opencode_database<R: BufRead, W: Write>(
    path: &Path,
    reader: R,
    mut output: W,
    now_ms: i64,
    locale: &str,
) -> Result<Aggregation, UsageError> {
    let mut input = read_records(reader, control);
    if !matches!(input.next().transpose()?, Some(Control::Next)) {
        return Err(UsageError::InvalidEvent(
            "OpenCode scan requires an initial @next frame".into(),
        ));
    }
    let mut connection = Connection::open_with_flags(
        path,
        OpenFlags::SQLITE_OPEN_READ_ONLY | OpenFlags::SQLITE_OPEN_NO_MUTEX,
    )?;
    connection.busy_timeout(Duration::from_secs(5))?;
    connection.pragma_update(None, "query_only", true)?;
    let snapshot = connection.transaction()?;
    let schema = Schema::read(&snapshot)?;
    let mut scan = Scan {
        input,
        output: &mut output,
        accumulator: Accumulator::new(Provider::Opencode, Projection::Retained, now_ms, locale)?,
        pending: Vec::new(),
        bytes: 0,
        messages: false,
    };
    if !schema.is_empty() {
        let totals = schema.totals_query(&snapshot)?;
        if let Some(query) = &totals {
            let mut statement = snapshot.prepare(query)?;
            let mut rows = statement.query([])?;
            while let Some(row) = rows.next()? {
                if let Some(event) = parse_row(row, true)? {
                    scan.push(event)?;
                }
            }
            scan.flush()?;
        }
        // Preserve the host's decision: unclaimed/invalid totals never trigger a second pass.
        if totals.is_none() || scan.accumulator.has_sessions() {
            scan.messages = totals.is_some();
            if scan.messages {
                scan.accumulator.reconcile_hourly_messages();
            }
            let mut modern_sessions = HashSet::<String>::new();
            for (modern, query) in schema.message_queries(&snapshot)? {
                let mut statement = snapshot.prepare(&query)?;
                let mut rows = statement.query([])?;
                while let Some(row) = rows.next()? {
                    let session: String = row.get("session_id")?;
                    if modern {
                        modern_sessions.insert(session);
                    } else if modern_sessions.contains(&session) {
                        continue;
                    }
                    if let Some(event) = parse_row(row, false)? {
                        scan.push(event)?;
                    }
                }
            }
            scan.flush()?;
        }
    }
    snapshot.commit()?;
    serde_json::to_writer(
        &mut scan.output,
        &Batch {
            kind: "opencodeBatch",
            done: true,
            events: Vec::new(),
        },
    )
    .map_err(|error| UsageError::InvalidEvent(error.to_string()))?;
    writeln!(scan.output)?;
    scan.output.flush()?;
    if scan.input.next().transpose()?.is_some() {
        return Err(UsageError::InvalidEvent(
            "unexpected input after OpenCode scan completed".into(),
        ));
    }
    Ok(scan.accumulator.finish())
}
