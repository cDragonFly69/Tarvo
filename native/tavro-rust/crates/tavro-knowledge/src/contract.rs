use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};

use crate::{KNOWLEDGE_MAX_MARKDOWN_BYTES, KNOWLEDGE_MAX_QUERY_LENGTH, Result, invalid};

pub(crate) const MAX_JS_INTEGER: u64 = 9_007_199_254_740_991;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum CardType {
    Concept,
    Qa,
    Problem,
    Project,
    Video,
    Skill,
    Insight,
    Delivery,
    Review,
    Note,
    Memory,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct KnowledgeCard {
    pub id: String,
    #[serde(rename = "type")]
    pub card_type: CardType,
    pub title: String,
    pub body: String,
    #[serde(default)]
    pub tags: Vec<String>,
    #[serde(default)]
    pub sources: Vec<String>,
    #[serde(default)]
    pub links: Vec<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub project: Option<String>,
    pub importance: f64,
    pub created_by: String,
    #[serde(deserialize_with = "deserialize_integer")]
    pub revision: u64,
    pub created_at: String,
    pub updated_at: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub personal_memory: Option<Map<String, Value>>,
    #[serde(default)]
    pub extra: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SearchInput {
    pub query: String,
    #[serde(
        rename = "type",
        default,
        deserialize_with = "optional_non_null",
        skip_serializing_if = "Option::is_none"
    )]
    pub card_type: Option<CardType>,
}

impl SearchInput {
    pub(crate) fn validated(&self) -> Result<Self> {
        let query = self.query.trim_matches(js_whitespace).to_owned();
        if query.encode_utf16().count() > KNOWLEDGE_MAX_QUERY_LENGTH {
            return Err(invalid("知识查询超过 8000 字符上限。"));
        }
        if self.card_type == Some(CardType::Memory) {
            return Err(invalid("知识搜索不包含 memory 类型。"));
        }
        Ok(Self {
            query,
            card_type: self.card_type,
        })
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SaveInput {
    pub id: String,
    #[serde(deserialize_with = "deserialize_integer")]
    pub expected_revision: u64,
    pub title: String,
    pub body: String,
}

impl SaveInput {
    pub(crate) fn validated(&self) -> Result<Self> {
        validate_id(&self.id)?;
        if self.expected_revision > MAX_JS_INTEGER {
            return Err(invalid("知识修订必须是非负安全整数。"));
        }
        let title = self.title.trim_matches(js_whitespace).to_owned();
        let body = self.body.trim_matches(js_whitespace).to_owned();
        validate_string_length(&title, 1, 1000, "知识标题")?;
        validate_string_length(&body, 1, KNOWLEDGE_MAX_MARKDOWN_BYTES, "知识正文")?;
        Ok(Self {
            id: self.id.clone(),
            expected_revision: self.expected_revision,
            title,
            body,
        })
    }
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CardSummary {
    pub id: String,
    pub revision: u64,
    #[serde(rename = "type")]
    pub card_type: CardType,
    pub title: String,
    pub tags: Vec<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub project: Option<String>,
    pub updated_at: String,
    pub snippet: Utf16Snippet,
}

/// JavaScript slices can split a surrogate pair; JSON must retain those code units.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Utf16Snippet(pub(crate) Vec<u16>);

impl Utf16Snippet {
    pub fn code_units(&self) -> &[u16] {
        &self.0
    }

    pub fn to_string(&self) -> std::result::Result<String, std::string::FromUtf16Error> {
        String::from_utf16(&self.0)
    }
}

impl Serialize for Utf16Snippet {
    fn serialize<S: serde::Serializer>(
        &self,
        serializer: S,
    ) -> std::result::Result<S::Ok, S::Error> {
        if let Ok(text) = String::from_utf16(&self.0) {
            return serializer.serialize_str(&text);
        }
        // Only snippets split inside a surrogate pair need raw code-unit escapes.
        use std::fmt::Write;
        let mut json = String::from("\"");
        for unit in &self.0 {
            write!(json, "\\u{unit:04x}").expect("string formatting cannot fail");
        }
        json.push('"');
        let raw =
            serde_json::value::RawValue::from_string(json).map_err(serde::ser::Error::custom)?;
        raw.serialize(serializer)
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SourceSummary {
    pub id: String,
    pub kind: String,
    pub origin: String,
    pub author: String,
    pub captured_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RevisionSummary {
    pub id: String,
    pub revision: u64,
    pub action: String,
    pub created_at: String,
    pub actor: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CardDetails {
    #[serde(flatten)]
    pub summary: CardSummary,
    pub body: String,
    pub sources: Vec<SourceSummary>,
    pub history: Vec<RevisionSummary>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchResult {
    pub total: u64,
    pub cards: Vec<CardSummary>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportResult {
    pub imported: u64,
    pub already_present: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RevisionText {
    pub before: Option<String>,
    pub after: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct KnowledgeRecord {
    pub card: KnowledgeCard,
    pub markdown: String,
    pub sha256: String,
}

pub(crate) struct KnowledgeSource {
    pub metadata: SourceSummary,
    pub content: Vec<u8>,
    pub sha256: String,
}

pub(crate) struct KnowledgeRevision {
    pub summary: RevisionSummary,
    pub card_id: String,
    pub text: RevisionText,
}

pub(crate) fn validate_id(id: &str) -> Result<()> {
    if id.is_empty()
        || id.len() > 160
        || !id
            .bytes()
            .all(|c| c.is_ascii_alphanumeric() || b"_.-".contains(&c))
    {
        return Err(invalid(
            "知识卡片 ID 必须是 1–160 个字母、数字、下划线、点或连字符。",
        ));
    }
    Ok(())
}

pub(crate) fn validate_string_length(
    value: &str,
    min: usize,
    max: usize,
    field: &str,
) -> Result<()> {
    let count = value.encode_utf16().count();
    if count < min || count > max {
        return Err(invalid(format!("{field}长度必须在 {min}–{max} 之间。")));
    }
    Ok(())
}

pub(crate) fn js_whitespace(c: char) -> bool {
    matches!(c, '\u{0009}'..='\u{000d}' | '\u{0020}' | '\u{00a0}' | '\u{1680}' | '\u{2000}'..='\u{200a}' | '\u{2028}' | '\u{2029}' | '\u{202f}' | '\u{205f}' | '\u{3000}' | '\u{feff}')
}

pub(crate) fn optional_non_null<'de, D: serde::Deserializer<'de>, T: Deserialize<'de>>(
    deserializer: D,
) -> std::result::Result<Option<T>, D::Error> {
    T::deserialize(deserializer).map(Some)
}

pub(crate) fn deserialize_integer<'de, D: serde::Deserializer<'de>>(
    deserializer: D,
) -> std::result::Result<u64, D::Error> {
    struct Integer;
    impl serde::de::Visitor<'_> for Integer {
        type Value = u64;

        fn expecting(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
            formatter.write_str("a nonnegative safe integer")
        }

        fn visit_u64<E: serde::de::Error>(self, value: u64) -> std::result::Result<u64, E> {
            if value > MAX_JS_INTEGER {
                return Err(E::custom("integer exceeds JavaScript safe range"));
            }
            Ok(value)
        }

        fn visit_i64<E: serde::de::Error>(self, value: i64) -> std::result::Result<u64, E> {
            if value < 0 {
                return Err(E::custom("integer must be nonnegative"));
            }
            self.visit_u64(value as u64)
        }

        fn visit_f64<E: serde::de::Error>(self, value: f64) -> std::result::Result<u64, E> {
            if !value.is_finite()
                || value.fract() != 0.0
                || !(0.0..=MAX_JS_INTEGER as f64).contains(&value)
            {
                return Err(E::custom("number must be a nonnegative safe integer"));
            }
            Ok(value as u64)
        }
    }
    deserializer.deserialize_any(Integer)
}
