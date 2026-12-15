// Zero-copy Rust port of Antigravity protobuf wire decoding and usage candidate extraction.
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

enum WireValue<'a> {
    Varint(u64),
    Bytes(&'a [u8]),
    Fixed,
}

#[derive(Default)]
enum FirstField<T> {
    #[default]
    Unset,
    Set(T),
    WrongWire,
}

impl<T> FirstField<T> {
    #[inline]
    fn set_if_unset(&mut self, value: T) {
        if matches!(self, Self::Unset) {
            *self = Self::Set(value);
        }
    }

    #[inline]
    fn mark_wrong_if_unset(&mut self) {
        if matches!(self, Self::Unset) {
            *self = Self::WrongWire;
        }
    }

    #[inline]
    fn into_option(self) -> Option<T> {
        match self {
            Self::Set(v) => Some(v),
            Self::Unset | Self::WrongWire => None,
        }
    }
}

#[derive(Debug, Clone)]
pub struct DecodedUsage {
    pub model_id: u64,
    pub uncached_input_tokens: u64,
    pub f3: u64,
    pub cache_creation_tokens: u64,
    pub cached_input_tokens: u64,
    pub f9: u64,
    pub f10: u64,
    pub key11: Option<Result<String, ()>>,
    pub key12: Option<Result<String, ()>>,
    pub key7: Option<Result<String, ()>>,
}

#[derive(Debug, Clone)]
pub struct AntigravityMetadata {
    pub model: String,
    pub model_id: u64,
    pub timestamp_ms: Option<f64>,
    pub usages: Vec<DecodedUsage>,
}

#[inline]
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

#[inline]
fn scan_protobuf_fields<'a, F>(bytes: &'a [u8], mut on_field: F) -> Result<(), UsageError>
where
    F: FnMut(u64, WireValue<'a>) -> Result<(), UsageError>,
{
    let mut offset = 0usize;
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
        match wire {
            0 => {
                let v = read_varint(bytes, &mut offset)?;
                on_field(number, WireValue::Varint(v))?;
            }
            1 | 5 => {
                let length = if wire == 1 { 8usize } else { 4usize };
                if length > bytes.len() - offset {
                    return Err(UsageError::InvalidEvent("Truncated protobuf field".into()));
                }
                offset += length;
                on_field(number, WireValue::Fixed)?;
            }
            2 => {
                let length_u64 = read_varint(bytes, &mut offset)?;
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
                let slice = &bytes[offset..offset + length];
                offset += length;
                on_field(number, WireValue::Bytes(slice))?;
            }
            _ => {
                return Err(UsageError::InvalidEvent(
                    "Unsupported protobuf wire type".into(),
                ));
            }
        }
    }
    Ok(())
}

#[inline]
fn record_varint(slot: &mut FirstField<u64>, value: WireValue<'_>) {
    match value {
        WireValue::Varint(v) if v <= MAX_SAFE_INTEGER => slot.set_if_unset(v),
        _ => slot.mark_wrong_if_unset(),
    }
}

#[inline]
fn record_bytes<'a>(slot: &mut FirstField<&'a [u8]>, value: WireValue<'a>) {
    match value {
        WireValue::Bytes(b) => slot.set_if_unset(b),
        _ => slot.mark_wrong_if_unset(),
    }
}

#[inline]
fn trim_utf8(bytes: Option<&[u8]>) -> Result<String, UsageError> {
    match bytes {
        None => Ok(String::new()),
        Some(raw) => {
            let text = std::str::from_utf8(raw)
                .map_err(|_| UsageError::InvalidEvent("Invalid UTF-8 in Antigravity protobuf".into()))?;
            Ok(text.trim().to_string())
        }
    }
}

#[inline]
fn trim_utf8_deferred(bytes: Option<&[u8]>) -> Option<Result<String, ()>> {
    bytes.map(|raw| match std::str::from_utf8(raw) {
        Ok(text) => Ok(text.trim().to_string()),
        Err(_) => Err(()),
    })
}

fn decode_timestamp(bytes: &[u8]) -> Result<Option<f64>, UsageError> {
    let mut seconds = FirstField::Unset;
    let mut nanos = FirstField::Unset;
    scan_protobuf_fields(bytes, |number, value| {
        match number {
            1 => record_varint(&mut seconds, value),
            2 => record_varint(&mut nanos, value),
            _ => {}
        }
        Ok(())
    })?;
    let sec = seconds.into_option().unwrap_or(0);
    if sec > 0 {
        let nan = nanos.into_option().unwrap_or(0);
        Ok(Some((sec as f64) * 1000.0 + ((nan / 1_000_000) as f64)))
    } else {
        Ok(None)
    }
}

pub fn decode_trajectory_timestamp(bytes: &[u8]) -> Result<Option<f64>, UsageError> {
    let mut ts_bytes = FirstField::Unset;
    scan_protobuf_fields(bytes, |number, value| {
        if number == 2 {
            record_bytes(&mut ts_bytes, value);
        }
        Ok(())
    })?;
    match ts_bytes.into_option() {
        None => Ok(None),
        Some(raw) => decode_timestamp(raw),
    }
}

fn decode_usage(bytes: &[u8]) -> Result<DecodedUsage, UsageError> {
    let mut f1 = FirstField::Unset;
    let mut f2 = FirstField::Unset;
    let mut f3 = FirstField::Unset;
    let mut f4 = FirstField::Unset;
    let mut f5 = FirstField::Unset;
    let mut f7 = FirstField::Unset;
    let mut f9 = FirstField::Unset;
    let mut f10 = FirstField::Unset;
    let mut f11 = FirstField::Unset;
    let mut f12 = FirstField::Unset;

    scan_protobuf_fields(bytes, |number, value| {
        match number {
            1 => record_varint(&mut f1, value),
            2 => record_varint(&mut f2, value),
            3 => record_varint(&mut f3, value),
            4 => record_varint(&mut f4, value),
            5 => record_varint(&mut f5, value),
            7 => record_bytes(&mut f7, value),
            9 => record_varint(&mut f9, value),
            10 => record_varint(&mut f10, value),
            11 => record_bytes(&mut f11, value),
            12 => record_bytes(&mut f12, value),
            _ => {}
        }
        Ok(())
    })?;

    Ok(DecodedUsage {
        model_id: f1.into_option().unwrap_or(0),
        uncached_input_tokens: f2.into_option().unwrap_or(0),
        f3: f3.into_option().unwrap_or(0),
        cache_creation_tokens: f4.into_option().unwrap_or(0),
        cached_input_tokens: f5.into_option().unwrap_or(0),
        f9: f9.into_option().unwrap_or(0),
        f10: f10.into_option().unwrap_or(0),
        key11: trim_utf8_deferred(f11.into_option()),
        key12: trim_utf8_deferred(f12.into_option()),
        key7: trim_utf8_deferred(f7.into_option()),
    })
}

pub fn decode_antigravity_metadata(
    bytes: &[u8],
    step: bool,
) -> Result<AntigravityMetadata, UsageError> {
    let mut ts1_bytes = FirstField::Unset;
    let mut ts8_bytes = FirstField::Unset;
    let mut primary_usage_bytes = FirstField::Unset;
    let mut step_model_bytes = FirstField::Unset;
    let mut gen_root_bytes = FirstField::Unset;
    let mut gen_time_wrapper_bytes = FirstField::Unset;
    let mut gen_model_id = FirstField::Unset;
    let mut gen_name1_bytes = FirstField::Unset;
    let mut gen_name2_bytes = FirstField::Unset;
    let mut retry_slices: Vec<&[u8]> = Vec::new();

    if step {
        scan_protobuf_fields(bytes, |number, value| {
            match number {
                1 => record_bytes(&mut ts1_bytes, value),
                8 => record_bytes(&mut ts8_bytes, value),
                9 => record_bytes(&mut primary_usage_bytes, value),
                24 => record_bytes(&mut step_model_bytes, value),
                28 => match value {
                    WireValue::Bytes(b) => retry_slices.push(b),
                    _ => {
                        return Err(UsageError::InvalidEvent("Invalid retry metadata".into()));
                    }
                },
                _ => {}
            }
            Ok(())
        })?;
    } else {
        scan_protobuf_fields(bytes, |number, value| {
            if number == 1 {
                record_bytes(&mut gen_root_bytes, value);
            }
            Ok(())
        })?;
        let Some(gen_bytes) = gen_root_bytes.into_option() else {
            return Err(UsageError::InvalidEvent(
                "Missing Antigravity generation metadata".into(),
            ));
        };
        scan_protobuf_fields(gen_bytes, |number, value| {
            match number {
                3 => record_varint(&mut gen_model_id, value),
                4 => record_bytes(&mut primary_usage_bytes, value),
                9 => record_bytes(&mut gen_time_wrapper_bytes, value),
                17 => match value {
                    WireValue::Bytes(b) => retry_slices.push(b),
                    _ => {
                        return Err(UsageError::InvalidEvent("Invalid retry metadata".into()));
                    }
                },
                19 => record_bytes(&mut gen_name1_bytes, value),
                21 => record_bytes(&mut gen_name2_bytes, value),
                _ => {}
            }
            Ok(())
        })?;
    }

    let (direct_model_id, raw_name1, raw_name2) = if step {
        if let Some(m_bytes) = step_model_bytes.into_option() {
            let mut sm_id = FirstField::Unset;
            let mut sm_n1 = FirstField::Unset;
            let mut sm_n2 = FirstField::Unset;
            scan_protobuf_fields(m_bytes, |number, value| {
                match number {
                    1 => record_varint(&mut sm_id, value),
                    8 => record_bytes(&mut sm_n2, value),
                    12 => record_bytes(&mut sm_n1, value),
                    _ => {}
                }
                Ok(())
            })?;
            (
                sm_id.into_option().unwrap_or(0),
                trim_utf8(sm_n1.into_option())?,
                trim_utf8(sm_n2.into_option())?,
            )
        } else {
            (0, String::new(), String::new())
        }
    } else {
        (
            gen_model_id.into_option().unwrap_or(0),
            trim_utf8(gen_name1_bytes.into_option())?,
            trim_utf8(gen_name2_bytes.into_option())?,
        )
    };

    let primary_usage = match primary_usage_bytes.into_option() {
        None => None,
        Some(raw) => Some(decode_usage(raw)?),
    };
    let primary_model_id = primary_usage.as_ref().map_or(0, |u| u.model_id);
    let mut usages = Vec::with_capacity(usize::from(primary_usage.is_some()) + retry_slices.len());
    if let Some(primary) = primary_usage {
        usages.push(primary);
    }
    for retry_bytes in retry_slices {
        let mut retry_usage = FirstField::Unset;
        scan_protobuf_fields(retry_bytes, |number, value| {
            if number == 2 {
                record_bytes(&mut retry_usage, value);
            }
            Ok(())
        })?;
        if let Some(raw) = retry_usage.into_option() {
            usages.push(decode_usage(raw)?);
        }
    }

    let name1 = normalize_model_name(&raw_name1);
    let name2 = normalize_model_name(&raw_name2);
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

    let model_id = if direct_model_id != 0 {
        direct_model_id
    } else {
        primary_model_id
    };

    let timestamp_ms = if step {
        let ts8 = match ts8_bytes.into_option() {
            None => None,
            Some(raw) => decode_timestamp(raw)?,
        };
        if ts8.is_some() {
            ts8
        } else {
            match ts1_bytes.into_option() {
                None => None,
                Some(raw) => decode_timestamp(raw)?,
            }
        }
    } else {
        match gen_time_wrapper_bytes.into_option() {
            None => None,
            Some(wrapper_bytes) => {
                let mut inner_ts = FirstField::Unset;
                scan_protobuf_fields(wrapper_bytes, |number, value| {
                    if number == 4 {
                        record_bytes(&mut inner_ts, value);
                    }
                    Ok(())
                })?;
                match inner_ts.into_option() {
                    None => None,
                    Some(raw) => decode_timestamp(raw)?,
                }
            }
        }
    };

    Ok(AntigravityMetadata {
        model: chosen_model,
        model_id,
        timestamp_ms,
        usages,
    })
}

fn push_antigravity_key(keys: &mut Vec<String>, key: u64, value: &Option<Result<String, ()>>) -> Result<(), UsageError> {
    let Some(res) = value else {
        return Ok(());
    };
    let Ok(id) = res else {
        return Err(UsageError::InvalidEvent(
            "Invalid UTF-8 in Antigravity protobuf".into(),
        ));
    };
    if !id.is_empty() {
        let prefix = match key {
            11 => "antigravity:11:",
            12 => "antigravity:12:",
            _ => "antigravity:7:",
        };
        let mut s = String::with_capacity(prefix.len() + id.len());
        s.push_str(prefix);
        s.push_str(id);
        keys.push(s);
    }
    Ok(())
}

pub fn extract_antigravity_usage_candidates(
    session_id: &str,
    generations: &[(i64, AntigravityMetadata)],
    steps: &[(i64, AntigravityMetadata)],
    trajectory_timestamp: Option<f64>,
    fallback_timestamp: f64,
) -> Result<Vec<UsageCandidate>, UsageError> {
    let mut records = Vec::with_capacity(steps.len() + generations.len());
    let mut generation_models: HashMap<i64, &AntigravityMetadata> =
        HashMap::with_capacity(generations.len());
    for (idx, entry) in generations {
        generation_models.insert(*idx, entry);
    }

    for (source, entries) in [("step", steps), ("generation", generations)] {
        for (index, (idx, entry)) in entries.iter().enumerate() {
            for (usage_index, usage) in entry.usages.iter().enumerate() {
                let model_id = if usage.model_id != 0 {
                    usage.model_id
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
                let output_tokens = usage.f3.max(usage.f9.saturating_add(usage.f10));
                let totals = AntigravityTokenTotals {
                    uncached_input_tokens: usage.uncached_input_tokens,
                    cached_input_tokens: usage.cached_input_tokens,
                    cache_creation_tokens: usage.cache_creation_tokens,
                    output_tokens,
                    reasoning_tokens: output_tokens.min(usage.f9),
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
                let mut keys = Vec::with_capacity(1);
                push_antigravity_key(&mut keys, 11, &usage.key11)?;
                push_antigravity_key(&mut keys, 12, &usage.key12)?;
                push_antigravity_key(&mut keys, 7, &usage.key7)?;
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
