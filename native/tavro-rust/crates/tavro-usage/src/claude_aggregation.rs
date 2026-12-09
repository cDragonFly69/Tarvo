//! Claude cross-file totals and report windows reuse the file projection's rollups.
use crate::{
    Projection, UsageError,
    claude_merge_input::IndexedMergeRollups,
    claude_projection_rows::{AttributedTurn, invalid},
    claude_rollup_frames::{DailyFrame, Frame, SessionFrame},
    claude_rollups::Rollups,
    jsonl::read_records,
};
use serde::{Serialize, Serializer};
use std::{
    collections::HashMap,
    io::{BufRead, Write},
};

const MAX_INPUT_BYTES: usize = 256 * 1024 * 1024;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct StandardAggregation<T = String> {
    sessions: Vec<SessionFrame<T>>,
    daily_aggregates: Vec<DailyFrame<T>>,
    hourly_aggregates: Vec<DailyFrame<T>>,
}

pub struct ClaudeAggregation(ClaudeAggregationInner);

enum ClaudeAggregationInner {
    Standard {
        sessions: Vec<SessionFrame<String>>,
        daily_aggregates: Vec<DailyFrame<String>>,
        hourly_aggregates: Vec<DailyFrame<String>>,
    },
    Merged(IndexedMergeRollups),
}

impl Serialize for ClaudeAggregation {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        match &self.0 {
            ClaudeAggregationInner::Standard {
                sessions,
                daily_aggregates,
                hourly_aggregates,
            } => {
                #[derive(Serialize)]
                #[serde(rename_all = "camelCase")]
                struct Ref<'a> {
                    sessions: &'a [SessionFrame<String>],
                    daily_aggregates: &'a [DailyFrame<String>],
                    hourly_aggregates: &'a [DailyFrame<String>],
                }
                Ref {
                    sessions,
                    daily_aggregates,
                    hourly_aggregates,
                }
                .serialize(serializer)
            }
            ClaudeAggregationInner::Merged(merged) => {
                let (sessions, daily_aggregates) = merged.to_frames();
                StandardAggregation {
                    sessions,
                    daily_aggregates,
                    hourly_aggregates: Vec::new(),
                }
                .serialize(serializer)
            }
        }
    }
}

#[derive(Serialize)]
struct IndexedRows {
    texts: Vec<String>,
    #[serde(flatten)]
    rows: StandardAggregation<usize>,
}

impl ClaudeAggregation {
    pub fn write(self, output: &mut impl Write) -> Result<(), UsageError> {
        match self.0 {
            ClaudeAggregationInner::Merged(merged) => merged.write_tco(output),
            ClaudeAggregationInner::Standard {
                sessions,
                daily_aggregates,
                hourly_aggregates,
            } => {
                let value = indexed(StandardAggregation {
                    sessions,
                    daily_aggregates,
                    hourly_aggregates,
                });
                let texts = serde_json::to_vec(&value.texts)
                    .map_err(|error| invalid(&error.to_string()))?;
                output.write_all(b"TCO\x01")?;
                output.write_all(&(texts.len() as u32).to_le_bytes())?;
                output.write_all(&texts)?;
                output.write_all(&(value.rows.sessions.len() as u32).to_le_bytes())?;
                for row in &value.rows.sessions {
                    row.write(output)?;
                }
                for rows in [&value.rows.daily_aggregates, &value.rows.hourly_aggregates] {
                    output.write_all(&(rows.len() as u32).to_le_bytes())?;
                    for row in rows {
                        row.write(output)?;
                    }
                }
                Ok(())
            }
        }
    }
}

fn indexed(rows: StandardAggregation) -> IndexedRows {
    let mut texts = Vec::new();
    let mut indexes = HashMap::new();
    let mut text = |value: String| {
        if let Some(&index) = indexes.get(&value) {
            return index;
        }
        let index = texts.len();
        texts.push(value.clone());
        indexes.insert(value, index);
        index
    };
    let rows = StandardAggregation {
        sessions: rows
            .sessions
            .into_iter()
            .map(|row| row.map_text(&mut text))
            .collect(),
        daily_aggregates: rows
            .daily_aggregates
            .into_iter()
            .map(|row| row.map_text(&mut text))
            .collect(),
        hourly_aggregates: rows
            .hourly_aggregates
            .into_iter()
            .map(|row| row.map_text(&mut text))
            .collect(),
    };
    IndexedRows { texts, rows }
}

pub fn aggregate_claude_input(
    reader: impl BufRead,
    projection: Projection,
    merge: bool,
    locale: &str,
) -> Result<ClaudeAggregation, UsageError> {
    if merge {
        let mut totals = crate::claude_merge_input::merge_input(reader)?;
        totals.sort(locale)?;
        return Ok(ClaudeAggregation(ClaudeAggregationInner::Merged(totals)));
    }
    let mut totals = Rollups::default();
    let mut hourly = Rollups::default();
    let mut input_bytes = 0usize;
    for frame in read_records(reader, |line, bytes| {
        input_bytes = input_bytes.saturating_add(bytes.len());
        if input_bytes > MAX_INPUT_BYTES {
            return Err(invalid("rollup input exceeds 256 MiB"));
        }
        if !bytes.ends_with(b"\n") {
            return Err(invalid("truncated rollup frame"));
        }
        serde_json::from_slice::<Frame>(bytes).map_err(|error| UsageError::InvalidLine {
            line,
            message: error.to_string(),
        })
    }) {
        match frame? {
            Frame::Turn(event, threshold, day, hour) => {
                let mut event: AttributedTurn = event.into();
                if threshold.is_some_and(|v| !v.is_finite() || v < 0.0) {
                    return Err(invalid("invalid model threshold"));
                }
                if let Some(hour) = hour {
                    let day = std::mem::replace(&mut event.day, hour);
                    hourly.add_daily(&event, threshold)?;
                    event.day = day;
                }
                if let Some(day) = day {
                    event.day = day;
                }
                if projection == Projection::Daily {
                    totals.add_daily(&event, threshold)?;
                } else {
                    totals.add(event, false, threshold)?;
                }
            }
        }
    }
    totals.sort(locale)?;
    hourly.sort(locale)?;
    Ok(ClaudeAggregation(ClaudeAggregationInner::Standard {
        sessions: totals.sessions.into_iter().map(Into::into).collect(),
        daily_aggregates: totals.daily.into_iter().map(Into::into).collect(),
        hourly_aggregates: hourly.daily.into_iter().map(Into::into).collect(),
    }))
}
