// Rust port of Antigravity protobuf wire decoding and usage candidate extraction.
// Preserves semantics ported from pingdotgg/t3code@734ca3feeb356a3525439d52c8890bd5cee7f3b7 (MIT).

use crate::{
    UsageError,
    antigravity_models::{
        AntigravityTokenTotals, AntigravityUsageRecord, UsageCandidate,
        is_concrete_antigravity_model, normalize_model_name,
    },
};
use std::collections::HashMap;

const MAX_SAFE_INTEGER: u64 = 9_007_199_254_740_991;

pub const ROOT_FIELDS: &[u64] = &[1];
pub const GEN_FIELDS: &[u64] = &[3, 4, 9, 17, 19, 21];
pub const STEP_FIELDS: &[u64] = &[1, 8, 9, 24, 28];
pub const STEP_MODEL_FIELDS: &[u64] = &[1, 8, 12];
pub const USAGE_FIELDS: &[u64] = &[1, 2, 3, 4, 5, 7, 9, 10, 11, 12];
pub const RETRY_FIELDS: &[u64] = &[2];
pub const TIME_WRAPPER_FIELDS: &[u64] = &[4];
pub const TIMESTAMP_FIELDS: &[u64] = &[1, 2];
pub const TRAJECTORY_FIELDS: &[u64] = &[2];

#[derive(Debug, Clone)]
pub enum FieldValue {
    Varint(u64),
    Bytes(Vec<u8>),
}

pub type Fields = HashMap<u64, Vec<FieldValue>>;

#[derive(Debug, Clone)]
pub struct AntigravityMetadata {
    pub model: String,
    pub model_id: u64,
    pub timestamp_ms: Option<f64>,
    pub usages: Vec<Fields>,
}

fn read_varint(bytes: &[u8], offset: &mut usize) -> Result<u64, UsageError> {
    let first = *bytes
        .get(*offset)
        .ok_or_else(|| UsageError::InvalidEvent("Invalid Antigravity protobuf varint".into()))?;
    *offset += 1;
    if first < 128 {
        return Ok(u64::from(first));
    }
    let mut value = u64::from(first & 127);
    let mut shift = 7u32;
    while shift < 70 {
        let byte = *bytes
            .get(*offset)
            .ok_or_else(|| UsageError::InvalidEvent("Invalid Antigravity protobuf varint".into()))?;
        *offset += 1;
        if shift == 63 && byte > 1 {
            return Err(UsageError::InvalidEvent(
                "Invalid Antigravity protobuf varint".into(),
            ));
        }
        value |= u64::from(byte & 127) << shift;
        if byte < 128 {
            return Ok(value);
        }
        shift += 7;
    }
    Err(UsageError::InvalidEvent(
        "Invalid Antigravity protobuf varint".into(),
    ))
}

pub fn decode_protobuf_fields(bytes: &[u8], wanted: Option<&[u64]>) -> Result<Fields, UsageError> {
    let mut offset = 0usize;
    let mut result: Fields = HashMap::new();
    while offset < bytes.len() {
        let tag = read_varint(bytes, &mut offset)?;
        if tag > MAX_SAFE_INTEGER {
            return Err(UsageError::InvalidEvent("Invalid protobuf field".into()));
        }
        let number = tag / 8;
        let wire = tag % 8;
        if number == 0 {
            return Err(UsageError::InvalidEvent("Invalid protobuf field".into()));
        }
        let value = match wire {
            0 => FieldValue::Varint(read_varint(bytes, &mut offset)?),
            1 | 5 | 2 => {
                let length_u64 = match wire {
                    2 => read_varint(bytes, &mut offset)?,
                    1 => 8,
                    _ => 4,
                };
                if length_u64 > MAX_SAFE_INTEGER {
                    return Err(UsageError::InvalidEvent(
                        "Invalid protobuf field length".into(),
                    ));
                }
                let length = usize::try_from(length_u64)
                    .map_err(|_| UsageError::InvalidEvent("Truncated protobuf field".into()))?;
                if length > bytes.len() - offset {
                    return Err(UsageError::InvalidEvent("Truncated protobuf field".into()));
                }
                let is_wanted = wanted.is_none_or(|set| set.contains(&number));
                if wire != 2 || !is_wanted {
                    offset += length;
                    continue;
                }
                let slice = bytes[offset..offset + length].to_vec();
                offset += length;
                FieldValue::Bytes(slice)
            }
            _ => {
                return Err(UsageError::InvalidEvent(
                    "Unsupported protobuf wire type".into(),
                ));
            }
        };
        if wanted.is_some_and(|set| !set.contains(&number)) {
            continue;
        }
        result.entry(number).or_default().push(value);
    }
    Ok(result)
}

fn number_at(fields: &Fields, key: u64) -> u64 {
    match fields.get(&key).and_then(|entries| entries.first()) {
        Some(FieldValue::Varint(v)) if *v <= MAX_SAFE_INTEGER => *v,
        _ => 0,
    }
}

fn bytes_at(fields: &Fields, key: u64) -> Option<&[u8]> {
    match fields.get(&key).and_then(|entries| entries.first()) {
        Some(FieldValue::Bytes(b)) => Some(b.as_slice()),
        _ => None,
    }
}

pub fn nested_protobuf(
    fields: &Fields,
    key: u64,
    wanted: Option<&[u64]>,
) -> Result<Fields, UsageError> {
    match bytes_at(fields, key) {
        None => Ok(HashMap::new()),
        Some(raw) => decode_protobuf_fields(raw, wanted),
    }
}

fn text_at(fields: &Fields, key: u64) -> Result<String, UsageError> {
    match bytes_at(fields, key) {
        None => Ok(String::new()),
        Some(raw) => {
            let text = std::str::from_utf8(raw)
                .map_err(|_| UsageError::InvalidEvent("Invalid UTF-8 in Antigravity protobuf".into()))?;
            Ok(text.trim().to_string())
        }
    }
}

pub fn protobuf_timestamp(fields: &Fields) -> Option<f64> {
    let seconds = number_at(fields, 1);
    if seconds > 0 {
        let nanos = number_at(fields, 2);
        Some((seconds as f64) * 1000.0 + ((nanos / 1_000_000) as f64))
    } else {
        None
    }
}

pub fn decode_antigravity_metadata(
    bytes: &[u8],
    step: bool,
) -> Result<AntigravityMetadata, UsageError> {
    let root = decode_protobuf_fields(bytes, Some(if step { STEP_FIELDS } else { ROOT_FIELDS }))?;
    if !step && bytes_at(&root, 1).is_none() {
        return Err(UsageError::InvalidEvent(
            "Missing Antigravity generation metadata".into(),
        ));
    }
    let data = if step {
        root
    } else {
        nested_protobuf(&root, 1, Some(GEN_FIELDS))?
    };
    let model = if step {
        nested_protobuf(&data, 24, Some(STEP_MODEL_FIELDS))?
    } else {
        data.clone()
    };
    let primary_usage = match bytes_at(&data, if step { 9 } else { 4 }) {
        None => None,
        Some(raw) => Some(decode_protobuf_fields(raw, Some(USAGE_FIELDS))?),
    };
    let mut usages = Vec::new();
    if let Some(ref primary) = primary_usage {
        usages.push(primary.clone());
    }
    if let Some(retries) = data.get(if step { &28 } else { &17 }) {
        for retry in retries {
            let FieldValue::Bytes(retry_bytes) = retry else {
                return Err(UsageError::InvalidEvent("Invalid retry metadata".into()));
            };
            let decoded_retry = decode_protobuf_fields(retry_bytes, Some(RETRY_FIELDS))?;
            if let Some(retry_usage) = bytes_at(&decoded_retry, 2) {
                usages.push(decode_protobuf_fields(retry_usage, Some(USAGE_FIELDS))?);
            }
        }
    }
    let name1 = normalize_model_name(&text_at(&model, if step { 12 } else { 19 })?);
    let name2 = normalize_model_name(&text_at(&model, if step { 8 } else { 21 })?);
    let names = [name1, name2];
    let chosen_model = names
        .iter()
        .find(|n| is_concrete_antigravity_model(n))
        .or_else(|| {
            names
                .iter()
                .find(|n| !n.is_empty() && !n.starts_with("model_") && !n.starts_with("model-"))
        })
        .cloned()
        .unwrap_or_default();
    let direct_model_id = number_at(&model, if step { 1 } else { 3 });
    let model_id = if direct_model_id != 0 {
        direct_model_id
    } else {
        primary_usage.as_ref().map_or(0, |u| number_at(u, 1))
    };
    let timestamp_ms = if step {
        let ts8 = protobuf_timestamp(&nested_protobuf(&data, 8, Some(TIMESTAMP_FIELDS))?);
        if ts8.is_some() {
            ts8
        } else {
            protobuf_timestamp(&nested_protobuf(&data, 1, Some(TIMESTAMP_FIELDS))?)
        }
    } else {
        let wrapper = nested_protobuf(&data, 9, Some(TIME_WRAPPER_FIELDS))?;
        let ts = nested_protobuf(&wrapper, 4, Some(TIMESTAMP_FIELDS))?;
        protobuf_timestamp(&ts)
    };
    Ok(AntigravityMetadata {
        model: chosen_model,
        model_id,
        timestamp_ms,
        usages,
    })
}

pub fn extract_antigravity_usage_candidates(
    session_id: &str,
    generations: &[(i64, AntigravityMetadata)],
    steps: &[(i64, AntigravityMetadata)],
    trajectory_timestamp: Option<f64>,
    fallback_timestamp: f64,
) -> Result<Vec<UsageCandidate>, UsageError> {
    let mut records = Vec::new();
    let mut generation_models: HashMap<i64, &AntigravityMetadata> =
        HashMap::with_capacity(generations.len());
    for (idx, entry) in generations {
        generation_models.insert(*idx, entry);
    }

    for (source, entries) in [("step", steps), ("generation", generations)] {
        for (index, (idx, entry)) in entries.iter().enumerate() {
            for (usage_index, usage) in entry.usages.iter().enumerate() {
                let usage_model_id = number_at(usage, 1);
                let model_id = if usage_model_id != 0 {
                    usage_model_id
                } else {
                    entry.model_id
                };
                let generation = if source == "step" {
                    generation_models.get(idx).copied()
                } else {
                    None
                };
                let matches = |meta: &AntigravityMetadata| model_id == 0 || meta.model_id == model_id;
                let model = if matches(entry) && !entry.model.is_empty() {
                    entry.model.clone()
                } else if let Some(gen_meta) = generation {
                    if matches(gen_meta) {
                        gen_meta.model.clone()
                    } else {
                        String::new()
                    }
                } else {
                    String::new()
                };
                let f3 = number_at(usage, 3);
                let f9 = number_at(usage, 9);
                let f10 = number_at(usage, 10);
                let output_tokens = f3.max(f9.saturating_add(f10));
                let totals = AntigravityTokenTotals {
                    uncached_input_tokens: number_at(usage, 2),
                    cached_input_tokens: number_at(usage, 5),
                    cache_creation_tokens: number_at(usage, 4),
                    output_tokens,
                    reasoning_tokens: output_tokens.min(f9),
                };
                if totals
                    .uncached_input_tokens
                    .saturating_add(totals.cached_input_tokens)
                    .saturating_add(totals.cache_creation_tokens)
                    .saturating_add(output_tokens)
                    == 0
                {
                    continue;
                }
                let mut keys = Vec::new();
                for key in [11u64, 12, 7] {
                    let id = text_at(usage, key)?;
                    if !id.is_empty() {
                        keys.push(format!("antigravity:{key}:{id}"));
                    }
                }
                let dedupe_key = keys
                    .first()
                    .cloned()
                    .unwrap_or_else(|| format!("antigravity:{session_id}:{source}:{index}:{usage_index}"));
                let model_quality = if is_concrete_antigravity_model(&model) {
                    4
                } else if !model.is_empty() {
                    1
                } else {
                    0
                };
                let timestamp_quality = if entry.timestamp_ms.is_some() {
                    2
                } else if trajectory_timestamp.is_some() {
                    1
                } else {
                    0
                };
                let record = AntigravityUsageRecord {
                    provider: "antigravity".to_string(),
                    session_id: session_id.to_string(),
                    timestamp_ms: entry
                        .timestamp_ms
                        .or(trajectory_timestamp)
                        .unwrap_or(fallback_timestamp),
                    model,
                    rate_model: None,
                    totals,
                    reported_cost_usd: None,
                    speed: "standard".to_string(),
                    dedupe_key: Some(dedupe_key),
                };
                records.push(UsageCandidate {
                    record,
                    model_id,
                    model_quality,
                    keys,
                    timestamp_quality,
                });
            }
        }
    }
    Ok(records)
}
