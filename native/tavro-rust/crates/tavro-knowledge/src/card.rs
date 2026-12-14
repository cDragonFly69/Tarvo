use std::sync::LazyLock;

use chrono::{DateTime, SecondsFormat, Utc};
use regex::Regex;
use serde_json::Value;
use sha2::{Digest, Sha256};

use crate::contract::{MAX_JS_INTEGER, js_whitespace, validate_id, validate_string_length};
use crate::yaml_header::{normalize_yaml_header, yaml_id_requires_quotes};
use crate::{KNOWLEDGE_MAX_MARKDOWN_BYTES, KnowledgeCard, Result, invalid};

const KNOWN_FIELDS: &[&str] = &[
    "id",
    "type",
    "title",
    "body",
    "tags",
    "sources",
    "links",
    "project",
    "importance",
    "createdBy",
    "revision",
    "createdAt",
    "updatedAt",
    "personalMemory",
    "extra",
];

static HEADER: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(?s)^---\n(.*?)\n[ \t]*---[ \t]*\n(.*)$").expect("constant header regex")
});
static KEY: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"^([^\s:#][^:]*):").expect("constant key regex"));
static DATETIME: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"^[0-9]{4}-[0-9]{2}-[0-9]{2}T(?:[01][0-9]|2[0-3]):[0-5][0-9]:[0-5][0-9](?:\.[0-9]+)?(?:Z|[+-](?:[01][0-9]|2[0-3]):[0-5][0-9])$").expect("constant datetime regex")
});

pub fn content_sha256(value: impl AsRef<[u8]>) -> String {
    format!("{:x}", Sha256::digest(value.as_ref()))
}

pub fn parse_knowledge_card(markdown: &str) -> Result<KnowledgeCard> {
    let text = markdown
        .strip_prefix('\u{feff}')
        .unwrap_or(markdown)
        .replace("\r\n", "\n");
    let matched = HEADER
        .captures(&text)
        .ok_or_else(|| invalid("知识卡片缺少完整的 YAML 头。"))?;
    let header = &matched[1];
    let yaml: serde_yaml::Value = serde_yaml::from_str(&normalize_yaml_header(header)?)?;
    let Value::Object(mut values) = serde_json::to_value(yaml)? else {
        return Err(invalid("知识卡片 YAML 头必须是字符串键的对象。"));
    };
    let body = matched[2].strip_prefix('\n').unwrap_or(&matched[2]);
    let body = body.strip_suffix('\n').unwrap_or(body);
    let mut extra = Vec::new();
    let mut preserve = false;
    for line in header.split('\n') {
        if let Some(key) = KEY.captures(line) {
            preserve = !KNOWN_FIELDS.contains(&key[1].trim_matches(js_whitespace));
        }
        if preserve {
            extra.push(line.to_owned());
        }
    }
    values.insert("body".into(), Value::String(body.into()));
    values.insert("extra".into(), serde_json::to_value(extra)?);
    if let Some(Value::String(memory)) = values.get("personalMemory") {
        let memory = serde_json::from_str(memory)?;
        values.insert("personalMemory".into(), memory);
    }
    if let Some(memory) = values.get_mut("personalMemory") {
        normalize_json_numbers(memory);
    }
    card_from_value(Value::Object(values))
}

pub(crate) fn card_from_value(value: Value) -> Result<KnowledgeCard> {
    if let Value::Object(ref values) = value {
        for key in ["project", "personalMemory"] {
            if values.get(key).is_some_and(Value::is_null) {
                return Err(invalid(format!("知识卡片字段 {key} 不能为 null。")));
            }
        }
    }
    let card: KnowledgeCard = serde_json::from_value(value)?;
    validate_card(&card)?;
    Ok(card)
}

pub(crate) fn validate_card(card: &KnowledgeCard) -> Result<()> {
    validate_id(&card.id)?;
    validate_string_length(&card.title, 1, 1000, "知识标题")?;
    validate_string_length(&card.body, 0, KNOWLEDGE_MAX_MARKDOWN_BYTES, "知识正文")?;
    if !card.importance.is_finite() || !(0.0..=1.0).contains(&card.importance) {
        return Err(invalid("知识 importance 必须在 0–1 之间。"));
    }
    if card.revision == 0 || card.revision > MAX_JS_INTEGER {
        return Err(invalid("知识修订必须是正安全整数。"));
    }
    parse_datetime(&card.created_at)?;
    parse_datetime(&card.updated_at)?;
    Ok(())
}

pub fn render_knowledge_card(card: &KnowledgeCard) -> Result<String> {
    validate_card(card)?;
    let kind = serde_json::to_string(&card.card_type)?;
    // Keep ordinary IDs byte-for-byte compatible with the old writer at the file size limit.
    let id = if yaml_id_requires_quotes(&card.id) {
        serde_json::to_string(&card.id)?
    } else {
        card.id.clone()
    };
    let mut lines = vec![
        "---".into(),
        format!("id: {id}"),
        format!("type: {}", kind.trim_matches('"')),
        format!("title: {}", serde_json::to_string(&card.title)?),
        format!("tags: {}", serde_json::to_string(&card.tags)?),
    ];
    if let Some(project) = card.project.as_ref().filter(|value| !value.is_empty()) {
        lines.push(format!("project: {}", serde_json::to_string(project)?));
    }
    lines.extend([
        format!("sources: {}", serde_json::to_string(&card.sources)?),
        format!("links: {}", serde_json::to_string(&card.links)?),
        format!("importance: {}", render_importance(card.importance)),
        format!("createdBy: {}", serde_json::to_string(&card.created_by)?),
        format!("revision: {}", card.revision),
        format!("createdAt: {}", serde_json::to_string(&card.created_at)?),
        format!("updatedAt: {}", serde_json::to_string(&card.updated_at)?),
    ]);
    if let Some(memory) = &card.personal_memory {
        let mut normalized = Value::Object(memory.clone());
        normalize_json_numbers(&mut normalized);
        lines.push(format!(
            "personalMemory: {}",
            serde_json::to_string(&serde_json::to_string(&normalized)?)?
        ));
    }
    lines.extend(card.extra.iter().cloned());
    lines.push("---".into());
    lines.push(if card.body.ends_with('\n') {
        card.body.clone()
    } else {
        format!("{}\n", card.body)
    });
    Ok(lines.join("\n"))
}

fn normalize_json_numbers(value: &mut Value) {
    match value {
        Value::Number(number) => {
            if let Some(float) = number.as_f64() {
                if float == 0.0 {
                    *value = Value::Number(0.into());
                } else if float.is_finite()
                    && float.fract() == 0.0
                    && float.abs() <= (MAX_JS_INTEGER + 1) as f64
                {
                    *value = Value::Number((float as i64).into());
                }
            }
        }
        Value::Array(items) => {
            for item in items {
                normalize_json_numbers(item);
            }
        }
        Value::Object(map) => {
            for entry in map.values_mut() {
                normalize_json_numbers(entry);
            }
        }
        _ => {}
    }
}

fn render_importance(number: f64) -> String {
    if number == 0.0 {
        return "0".into();
    }
    if number >= 0.000001 {
        return number.to_string();
    }
    format!("{number:e}")
}

pub(crate) fn parse_datetime(value: &str) -> Result<DateTime<Utc>> {
    if !DATETIME.is_match(value) {
        return Err(invalid("知识时间必须是带时区的 ISO 日期时间。"));
    }
    let parsed =
        DateTime::parse_from_rfc3339(value).map_err(|_| invalid("知识时间不是有效日期。"))?;
    Ok(parsed.with_timezone(&Utc))
}

pub(crate) fn iso_utc(value: &str) -> Result<String> {
    Ok(parse_datetime(value)?.to_rfc3339_opts(SecondsFormat::Millis, true))
}

pub(crate) fn epoch_seconds(value: f64) -> Result<String> {
    if !value.is_finite() {
        return Err(invalid("旧知识时间必须是有限秒数。"));
    }
    let milliseconds = (value * 1000.0).trunc();
    if milliseconds.abs() > 8_640_000_000_000_000.0 {
        return Err(invalid("旧知识时间超出有效日期范围。"));
    }
    let date = DateTime::<Utc>::from_timestamp_millis(milliseconds as i64)
        .ok_or_else(|| invalid("旧知识时间超出有效日期范围。"))?;
    Ok(date.to_rfc3339_opts(SecondsFormat::Millis, true))
}
