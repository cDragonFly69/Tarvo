use crate::{
    UsageError,
    antigravity_models::{
        AntigravityDatabaseData, AntigravityUsageFile, AntigravityUsageRecord, UsageCandidate,
        serialize_js_number,
    },
};
use serde::{Deserialize, Serialize, Serializer, ser::SerializeSeq};
use std::io::{self, Write};

const MAX_OUTPUT_BYTES: usize = 256 * 1024 * 1024;

pub(super) struct ResponseBuffer {
    bytes: Vec<u8>,
    limit: usize,
}

impl ResponseBuffer {
    pub(super) fn new() -> Self {
        Self {
            bytes: Vec::new(),
            limit: MAX_OUTPUT_BYTES,
        }
    }

    pub(super) fn as_slice(&self) -> &[u8] {
        &self.bytes
    }
}

impl Write for ResponseBuffer {
    fn write(&mut self, bytes: &[u8]) -> io::Result<usize> {
        if bytes.len() > self.limit - self.bytes.len() {
            return Err(io::Error::other(
                "Rust Antigravity cache output exceeded 256 MiB.",
            ));
        }
        let end = self.bytes.len() + bytes.len();
        if end > self.bytes.capacity() {
            let capacity = (self.bytes.capacity().max(4096) * 2)
                .max(end)
                .min(self.limit);
            self.bytes.reserve_exact(capacity - self.bytes.len());
        }
        self.bytes.extend_from_slice(bytes);
        Ok(bytes.len())
    }

    fn flush(&mut self) -> io::Result<()> {
        Ok(())
    }
}

#[derive(Deserialize)]
pub(super) enum Encoding {
    #[serde(rename = "compact-v1")]
    CompactV1,
}

#[derive(Serialize)]
#[serde(transparent)]
struct Timestamp(#[serde(serialize_with = "serialize_js_number")] f64);

struct Record<'a>(&'a AntigravityUsageRecord);

impl Serialize for Record<'_> {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        let r = self.0;
        (
            &r.provider,
            &r.session_id,
            Timestamp(r.timestamp_ms),
            &r.model,
            &r.rate_model,
            r.totals.uncached_input_tokens,
            r.totals.cached_input_tokens,
            r.totals.cache_creation_tokens,
            r.totals.output_tokens,
            r.totals.reasoning_tokens,
            r.reported_cost_usd,
            &r.speed,
            &r.dedupe_key,
        )
            .serialize(serializer)
    }
}

struct Candidate<'a>(&'a UsageCandidate);

impl Serialize for Candidate<'_> {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        let c = self.0;
        (
            Record(&c.record),
            c.model_id,
            c.model_quality,
            &c.keys,
            c.timestamp_quality,
        )
            .serialize(serializer)
    }
}

fn candidates<S: Serializer>(values: &&[UsageCandidate], serializer: S) -> Result<S::Ok, S::Error> {
    let mut seq = serializer.serialize_seq(Some(values.len()))?;
    for value in *values {
        seq.serialize_element(&Candidate(value))?;
    }
    seq.end()
}

#[derive(Serialize)]
struct Database<'a> {
    #[serde(serialize_with = "candidates")]
    candidates: &'a [UsageCandidate],
    models: &'a [(u64, Option<String>)],
}

#[derive(Serialize)]
struct Outcome<'a> {
    index: usize,
    ok: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    data: Option<Option<Database<'a>>>,
}

pub(super) fn write_outcome<W: Write>(
    writer: &mut W,
    count: &mut usize,
    index: usize,
    ok: bool,
    data: Option<Option<&AntigravityDatabaseData>>,
) -> Result<(), UsageError> {
    if *count > 0 {
        writer.write_all(b",")?;
    }
    let outcome = Outcome {
        index,
        ok,
        data: data.map(|data| {
            data.map(|data| Database {
                candidates: &data.candidates,
                models: &data.models,
            })
        }),
    };
    serde_json::to_writer(writer, &outcome)
        .map_err(|error| UsageError::InvalidEvent(error.to_string()))?;
    *count += 1;
    Ok(())
}

fn records<S: Serializer>(
    values: &&[AntigravityUsageRecord],
    serializer: S,
) -> Result<S::Ok, S::Error> {
    let mut seq = serializer.serialize_seq(Some(values.len()))?;
    for value in *values {
        seq.serialize_element(&Record(value))?;
    }
    seq.end()
}

#[derive(Serialize)]
struct File<'a> {
    root: &'a str,
    path: &'a str,
    #[serde(serialize_with = "records")]
    records: &'a [AntigravityUsageRecord],
}

pub(super) struct Files<'a>(pub &'a [AntigravityUsageFile]);

impl Serialize for Files<'_> {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        let mut seq = serializer.serialize_seq(Some(self.0.len()))?;
        for file in self.0 {
            seq.serialize_element(&File {
                root: &file.root,
                path: &file.path,
                records: &file.records,
            })?;
        }
        seq.end()
    }
}

#[cfg(test)]
mod tests {
    use super::ResponseBuffer;

    #[test]
    fn rejects_escaped_json_at_the_byte_limit_before_allocating_past_it() {
        let mut output = ResponseBuffer {
            bytes: Vec::new(),
            limit: 16,
        };
        assert!(serde_json::to_writer(&mut output, &["\n"; 8]).is_err());
        assert!(output.as_slice().len() <= 16);
        assert!(output.bytes.capacity() <= 16);
    }
}
