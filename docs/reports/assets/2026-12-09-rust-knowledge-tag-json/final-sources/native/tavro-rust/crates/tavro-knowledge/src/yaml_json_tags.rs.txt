use std::{collections::BTreeMap, sync::LazyLock};

use chrono::{Datelike, Duration, NaiveDate};
use regex::Regex;
use serde_json::{Value, json};
use serde_yaml::Value as YamlValue;

use crate::{Result, invalid};

// Adapted from yaml 2.9.1's ISC-licensed timestamp resolver; see SOURCE_PROVENANCE.md.
static TIMESTAMP: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"\A([0-9]{4})-([0-9]{1,2})-([0-9]{1,2})(?:(?:t|T|[ \t]+)([0-9]{1,2}):([0-9]{1,2}):([0-9]{1,2})(\.[0-9]+)?(?:[ \t]*(Z|[-+][012]?[0-9](?::[0-9]{2})?))?)?\z")
        .expect("constant YAML timestamp regex")
});
const MILLIS_PER_MINUTE: i64 = 60_000;
const MILLIS_PER_HOUR: i64 = 60 * MILLIS_PER_MINUTE;
const MILLIS_PER_DAY: i64 = 24 * MILLIS_PER_HOUR;

pub(crate) fn json_tag_value(kind: &str, scalar: &str) -> Result<Value> {
    match kind {
        "timestamp" => timestamp_json(scalar),
        "binary" => Ok(binary_json(scalar)),
        _ => Err(invalid("未知 YAML JSON 标量标签。")),
    }
}

fn timestamp_json(scalar: &str) -> Result<Value> {
    let matched = TIMESTAMP
        .captures(scalar)
        .ok_or_else(|| invalid("!!timestamp 需要 yyyy-mm-dd 开头的日期。"))?;
    let part = |index| {
        matched
            .get(index)
            .map(|value| {
                value
                    .as_str()
                    .parse::<i64>()
                    .expect("validated timestamp digits")
            })
            .unwrap_or(0)
    };
    let mut year = part(1);
    if year < 100 {
        year += 1900;
    }
    let month = part(2) - 1;
    let start = NaiveDate::from_ymd_opt(
        (year + month.div_euclid(12)) as i32,
        (month.rem_euclid(12) + 1) as u32,
        1,
    )
    .and_then(|date| date.and_hms_opt(0, 0, 0))
    .ok_or_else(|| invalid("YAML 日期超出可表示范围。"))?;
    let millis = matched.get(7).map_or(0, |fraction| {
        fraction.as_str()[1..]
            .bytes()
            .chain(std::iter::repeat(b'0'))
            .take(3)
            .fold(0_i64, |value, digit| value * 10 + i64::from(digit - b'0'))
    });
    let offset = matched.get(8).map_or(0, |zone| {
        let zone = zone.as_str();
        if zone == "Z" {
            return 0;
        }
        let mut minutes = zone[1..].split(':').fold(0_i64, |value, part| {
            value * 60 + part.parse::<i64>().expect("validated timestamp zone")
        });
        // The legacy resolver applies this rule even to a colon zone such as +00:01.
        if minutes < 30 {
            minutes *= 60;
        }
        minutes * if zone.starts_with('-') { -1 } else { 1 }
    });
    let seconds = format!(
        "{}{}",
        matched.get(6).map_or("0", |m| m.as_str()),
        matched.get(7).map_or("", |m| m.as_str())
    )
    .parse::<f64>()
    .expect("validated timestamp seconds") as i64;
    let elapsed = (part(3) - 1) * MILLIS_PER_DAY
        + part(4) * MILLIS_PER_HOUR
        + (part(5) - offset) * MILLIS_PER_MINUTE
        + seconds * 1000
        + millis;
    let date = start
        .checked_add_signed(Duration::milliseconds(elapsed))
        .ok_or_else(|| invalid("YAML 日期超出可表示范围。"))?;
    let year = if (0..=9999).contains(&date.year()) {
        format!("{:04}", date.year())
    } else {
        format!("{:+07}", date.year())
    };
    Ok(Value::String(format!(
        "{year}{}",
        date.format("-%m-%dT%H:%M:%S%.3fZ")
    )))
}

fn binary_json(scalar: &str) -> Value {
    let mut data = Vec::<u8>::new();
    let mut accumulator = 0_u16;
    let mut bits = 0;
    // Buffer.from(base64) consumes low UTF-16 bytes, skips non-alphabet bytes and stops at '='.
    for byte in scalar.encode_utf16().map(|unit| unit as u8) {
        let sextet = match byte {
            b'A'..=b'Z' => byte - b'A',
            b'a'..=b'z' => byte - b'a' + 26,
            b'0'..=b'9' => byte - b'0' + 52,
            b'+' | b'-' => 62,
            b'/' | b'_' => 63,
            b'=' => break,
            _ => continue,
        };
        accumulator = (accumulator << 6) | u16::from(sextet);
        bits += 6;
        if bits >= 8 {
            bits -= 8;
            data.push((accumulator >> bits) as u8);
            accumulator &= (1 << bits) - 1;
        }
    }
    json!({"type": "Buffer", "data": data})
}

pub(crate) fn header_json(
    header: YamlValue,
    json_scalars: &BTreeMap<String, Value>,
    known_fields: &[&str],
) -> Result<Value> {
    if json_scalars.is_empty() {
        return Ok(serde_json::to_value(header)?);
    }
    let header = if let YamlValue::Mapping(fields) = header {
        let fields = fields
            .into_iter()
            .map(|(key, value)| {
                reject_tagged_key(&key, json_scalars)?;
                let field = key.as_str();
                let memory = field == Some("personalMemory");
                if memory && json_scalar(&value, json_scalars).is_some() {
                    return Err(invalid(
                        "personalMemory 必须是对象，不能是日期或二进制标量。",
                    ));
                }
                let allowed = memory || field.is_some_and(|key| !known_fields.contains(&key));
                Ok((key, resolve_json_tags(value, json_scalars, allowed)?))
            })
            .collect::<Result<_>>()?;
        YamlValue::Mapping(fields)
    } else {
        resolve_json_tags(header, json_scalars, false)?
    };
    Ok(serde_json::to_value(header)?)
}

fn json_scalar<'a>(
    value: &YamlValue,
    json_scalars: &'a BTreeMap<String, Value>,
) -> Option<&'a Value> {
    let YamlValue::Tagged(tagged) = value else {
        return None;
    };
    json_scalars.get(&tagged.tag.to_string())
}

fn reject_tagged_key(key: &YamlValue, json_scalars: &BTreeMap<String, Value>) -> Result<()> {
    if json_scalar(key, json_scalars).is_some() {
        return Err(invalid("日期或二进制标签不能用作知识 YAML 对象键。"));
    }
    Ok(())
}

fn resolve_json_tags(
    value: YamlValue,
    json_scalars: &BTreeMap<String, Value>,
    allowed: bool,
) -> Result<YamlValue> {
    if let Some(json) = json_scalar(&value, json_scalars) {
        if !allowed {
            return Err(invalid("知识卡片的该字段不接受日期或二进制标量。"));
        }
        return Ok(serde_yaml::to_value(json)?);
    }
    Ok(match value {
        YamlValue::Mapping(fields) => {
            let fields = fields
                .into_iter()
                .map(|(key, value)| {
                    reject_tagged_key(&key, json_scalars)?;
                    Ok((key, resolve_json_tags(value, json_scalars, allowed)?))
                })
                .collect::<Result<_>>()?;
            YamlValue::Mapping(fields)
        }
        YamlValue::Sequence(items) => YamlValue::Sequence(
            items
                .into_iter()
                .map(|item| resolve_json_tags(item, json_scalars, allowed))
                .collect::<Result<_>>()?,
        ),
        YamlValue::Tagged(tagged) => YamlValue::Tagged(Box::new(serde_yaml::value::TaggedValue {
            tag: tagged.tag,
            value: resolve_json_tags(tagged.value, json_scalars, allowed)?,
        })),
        other => other,
    })
}
